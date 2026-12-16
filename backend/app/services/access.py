"""Clinic-scoped, permission-based access to patient information.

Rules
-----
* Only staff accounts (role "doctor" or "staff") act inside clinics.
  Platform administrators manage clinics but get no record access from
  their role.
* A staff member acts through clinic memberships. Each membership has its
  own title, permissions and status; only ACTIVE memberships of active
  clinics count.
* A patient is reachable through a membership only while the patient has
  an ACTIVE link to that clinic. Specialists additionally see only patients
  with a referral in their specialty.
* A link with access_scope REFERRAL exposes only screenings shared with the
  referral and records created after the link began.
* Clinic context: if a request carries an `X-Clinic-Id` header, only that
  clinic's membership is used ("switching clinics"). Without it, all of the
  user's active memberships apply.
* Anything outside the caller's reach is reported as "not found", so the API
  does not reveal whether a record exists.
"""

from __future__ import annotations

from contextvars import ContextVar
from dataclasses import dataclass, field
from datetime import datetime
from typing import Iterable, Optional

from fastapi import HTTPException
from sqlalchemy import and_, false, func, or_, select, union
from sqlalchemy.orm import Session

from app.models import (
    Clinic,
    ClinicMembership,
    ClinicReferral,
    PatientClinicLink,
    Person,
    Referral,
    Screening,
    User,
)
from app.services import permissions as P

STAFF_ACCOUNT_ROLES = ("doctor", "staff")

# Kept for older imports.
CLINICIAN = P.DOCTOR
CLINIC_ADMIN = P.CLINIC_ADMIN
MEMBERSHIP_ROLES = P.TITLE_CHOICES

# --------------------------------------------------------------------------
# Clinic context (set per request by ClinicContextMiddleware)
# --------------------------------------------------------------------------

_clinic_context: ContextVar[Optional[int]] = ContextVar("clinic_context", default=None)


def current_clinic_context() -> Optional[int]:
    return _clinic_context.get()


class ClinicContextMiddleware:
    """Reads `X-Clinic-Id` into a context variable for the request."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        value = None
        for key, raw in scope.get("headers", []):
            if key == b"x-clinic-id":
                try:
                    value = int(raw.decode())
                except ValueError:
                    value = -1  # matches no clinic
                break
        token = _clinic_context.set(value)
        try:
            await self.app(scope, receive, send)
        finally:
            _clinic_context.reset(token)


# --------------------------------------------------------------------------
# Accounts and memberships
# --------------------------------------------------------------------------


def is_staff_account(user: User) -> bool:
    return user.role in STAFF_ACCOUNT_ROLES


def require_staff(user: User) -> User:
    if not is_staff_account(user):
        raise HTTPException(
            status_code=403,
            detail="A clinic staff account is required.",
        )
    return user


# Older name.
require_professional = require_staff


def membership_status(m: ClinicMembership) -> str:
    if m.status:
        return m.status
    return "ACTIVE" if m.is_active else "REMOVED"


def membership_permissions(m: ClinicMembership) -> set[str]:
    if membership_status(m) != "ACTIVE":
        return set()
    return P.effective_permissions(m.role, m.permissions)


def all_memberships(db: Session, user: User) -> list[tuple[ClinicMembership, Clinic]]:
    """Every membership of the user, whatever its status (for display)."""
    return (
        db.query(ClinicMembership, Clinic)
        .join(Clinic, Clinic.id == ClinicMembership.clinic_id)
        .filter(ClinicMembership.user_id == user.id)
        .order_by(Clinic.name.asc())
        .all()
    )


def active_memberships(
    db: Session, user: User, *, ignore_context: bool = False
) -> list[ClinicMembership]:
    if not is_staff_account(user):
        return []
    query = (
        db.query(ClinicMembership)
        .join(Clinic, Clinic.id == ClinicMembership.clinic_id)
        .filter(
            ClinicMembership.user_id == user.id,
            ClinicMembership.is_active.is_(True),
            or_(ClinicMembership.status.is_(None), ClinicMembership.status == "ACTIVE"),
            Clinic.is_active.is_(True),
        )
    )
    context = None if ignore_context else current_clinic_context()
    if context is not None:
        query = query.filter(ClinicMembership.clinic_id == context)
    return query.all()


def memberships_with(db: Session, user: User, permission: str) -> list[ClinicMembership]:
    return [m for m in active_memberships(db, user) if permission in membership_permissions(m)]


def clinic_ids_for(db: Session, user: User, permission: Optional[str] = None) -> list[int]:
    memberships = (
        memberships_with(db, user, permission) if permission else active_memberships(db, user)
    )
    return [m.clinic_id for m in memberships]


def membership_for(db: Session, user: User, clinic_id: int) -> Optional[ClinicMembership]:
    for membership in active_memberships(db, user, ignore_context=True):
        if membership.clinic_id == clinic_id:
            context = current_clinic_context()
            if context is not None and context != clinic_id:
                return None
            return membership
    return None


def require_membership(
    db: Session,
    user: User,
    clinic_id: int,
    *,
    permission: Optional[str] = None,
    manage: bool = False,
) -> ClinicMembership:
    membership = membership_for(db, user, clinic_id)
    if membership is None:
        raise HTTPException(status_code=404, detail="Clinic not found.")
    needed = P.MEMBERS_MANAGE if manage else permission
    if needed and needed not in membership_permissions(membership):
        raise HTTPException(
            status_code=403,
            detail="Your role in this clinic does not allow this action.",
        )
    return membership


def has_clinic_permission(db: Session, user: User, clinic_id: int, permission: str) -> bool:
    membership = membership_for(db, user, clinic_id)
    return bool(membership and permission in membership_permissions(membership))


# --------------------------------------------------------------------------
# Patients reachable through memberships
# --------------------------------------------------------------------------


def _specialty_person_ids(clinic_id: int, specialty: str):
    needle = specialty.strip().lower()
    by_referral = select(Referral.person_id).where(func.lower(Referral.specialty) == needle)
    by_clinic_referral = select(ClinicReferral.person_id).where(
        ClinicReferral.to_clinic_id == clinic_id,
        ClinicReferral.status == "ACCEPTED",
        func.lower(ClinicReferral.specialty) == needle,
    )
    return union(by_referral, by_clinic_referral).subquery()


def _link_conditions(memberships: Iterable[ClinicMembership]):
    """SQL conditions on PatientClinicLink for these memberships."""
    conditions = []
    general = []
    for m in memberships:
        if P.normalise_title(m.role) == P.SPECIALIST:
            if not m.specialty:
                continue  # a specialist without a specialty sees no records
            ids = _specialty_person_ids(m.clinic_id, m.specialty)
            conditions.append(
                and_(
                    PatientClinicLink.clinic_id == m.clinic_id,
                    PatientClinicLink.person_id.in_(select(ids.c.person_id)),
                )
            )
        else:
            general.append(m.clinic_id)
    if general:
        conditions.append(PatientClinicLink.clinic_id.in_(general))
    return conditions


def accessible_person_ids(db: Session, user: User, permission: str = P.RECORDS_VIEW):
    """Sub-query of person ids the user may reach with `permission`."""
    conditions = _link_conditions(memberships_with(db, user, permission))
    query = db.query(PatientClinicLink.person_id).filter(PatientClinicLink.status == "ACTIVE")
    if not conditions:
        return query.filter(false())
    return query.filter(or_(*conditions)).distinct()


def _reaching_links(
    db: Session, user: User, person_id: int, permission: str
) -> list[PatientClinicLink]:
    conditions = _link_conditions(memberships_with(db, user, permission))
    if not conditions:
        return []
    return (
        db.query(PatientClinicLink)
        .filter(
            PatientClinicLink.person_id == person_id,
            PatientClinicLink.status == "ACTIVE",
            or_(*conditions),
        )
        .all()
    )


def can_access_person(
    db: Session, user: User, person_id: int, permission: str = P.RECORDS_VIEW
) -> bool:
    return bool(_reaching_links(db, user, person_id, permission))


def require_person_access(
    db: Session, user: User, person_id: int, permission: str = P.RECORDS_VIEW
) -> int:
    """Raise unless the user may act on the person with `permission`.

    Returns the clinic id through which access was granted (for the audit
    trail). A FULL link is preferred over a REFERRAL link.
    """
    require_staff(user)
    links = _reaching_links(db, user, person_id, permission)
    if not links:
        if permission != P.RECORDS_VIEW and can_access_person(db, user, person_id):
            raise HTTPException(
                status_code=403,
                detail="Your role in this clinic does not allow this action.",
            )
        raise HTTPException(status_code=404, detail="Patient record not found.")
    links.sort(key=lambda link: 0 if (link.access_scope or "FULL") == "FULL" else 1)
    return links[0].clinic_id


def reaching_link_in_clinic(
    db: Session, user: User, person_id: int, clinic_id: int, permission: str
) -> Optional[PatientClinicLink]:
    """The person's active link to `clinic_id`, if the user reaches the
    person there with `permission` (specialty limits included)."""
    for link in _reaching_links(db, user, person_id, permission):
        if link.clinic_id == clinic_id:
            return link
    return None


def person_link_active(db: Session, person_id: int, clinic_id: int) -> bool:
    return (
        db.query(PatientClinicLink.id)
        .filter(
            PatientClinicLink.person_id == person_id,
            PatientClinicLink.clinic_id == clinic_id,
            PatientClinicLink.status == "ACTIVE",
        )
        .first()
        is not None
    )


# --------------------------------------------------------------------------
# Referral-scoped visibility
# --------------------------------------------------------------------------


@dataclass
class RecordScope:
    full: bool
    since: Optional[datetime] = None
    shared_screening_ids: set[int] = field(default_factory=set)

    def allows(self, created_at: Optional[datetime], screening_id: Optional[int] = None) -> bool:
        if self.full:
            return True
        if screening_id is not None and screening_id in self.shared_screening_ids:
            return True
        return bool(created_at and self.since and _naive(created_at) >= _naive(self.since))


def _naive(value: datetime) -> datetime:
    return value.replace(tzinfo=None) if value.tzinfo else value


def _shared_ids(db: Session, person_id: int, clinic_id: int) -> set[int]:
    ids: set[int] = set()
    for (shared,) in db.query(ClinicReferral.shared_screening_ids).filter(
        ClinicReferral.person_id == person_id,
        ClinicReferral.to_clinic_id == clinic_id,
        ClinicReferral.status == "ACCEPTED",
    ):
        ids.update(int(x) for x in (shared or []))
    return ids


def link_scope(db: Session, link: PatientClinicLink) -> RecordScope:
    """What one clinic's link exposes of the person's record."""
    if (link.access_scope or "FULL") == "FULL":
        return RecordScope(full=True)
    return RecordScope(
        full=False,
        since=link.created_at,
        shared_screening_ids=_shared_ids(db, link.person_id, link.clinic_id),
    )


def record_scope(db: Session, user: User, person_id: int) -> Optional[RecordScope]:
    """How much of a person's record the user may see (None: nothing)."""
    links = _reaching_links(db, user, person_id, P.RECORDS_VIEW)
    if not links:
        return None
    if any((link.access_scope or "FULL") == "FULL" for link in links):
        return RecordScope(full=True)
    scope = RecordScope(full=False)
    for link in links:
        if scope.since is None or _naive(link.created_at) < _naive(scope.since):
            scope.since = link.created_at
        scope.shared_screening_ids |= _shared_ids(db, person_id, link.clinic_id)
    return scope


def visible_screenings_clause(db: Session, user: User):
    """SQL condition selecting the screenings the user may see."""
    memberships = memberships_with(db, user, P.RECORDS_VIEW)
    conditions = _link_conditions(memberships)
    if not conditions:
        return false()
    links = (
        db.query(PatientClinicLink)
        .filter(PatientClinicLink.status == "ACTIVE", or_(*conditions))
        .all()
    )
    full_ids = {l.person_id for l in links if (l.access_scope or "FULL") == "FULL"}
    clauses = [Screening.person_id.in_(full_ids or {-1})]
    for link in links:
        if (link.access_scope or "FULL") == "FULL" or link.person_id in full_ids:
            continue
        shared = _shared_ids(db, link.person_id, link.clinic_id)
        clauses.append(
            and_(
                Screening.person_id == link.person_id,
                or_(Screening.created_at >= link.created_at, Screening.id.in_(shared or {-1})),
            )
        )
    return or_(*clauses)
