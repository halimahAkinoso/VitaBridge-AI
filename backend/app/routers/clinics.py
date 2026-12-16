"""Multi-clinic relationships between patients, guardians and clinics.

How a patient becomes linked to a clinic (one patient may link to many):

1. Clinic registration / 2. Clinician registration
   A clinic member registers a new patient after obtaining consent. The
   profile is held by a placeholder (inactive) account until the patient or
   guardian redeems the one-time claim code the clinic gives them.
3. Patient invitation
   The clinic issues a connection code, optionally addressed to an existing
   account. The patient or guardian accepts it for one of their own profiles.
4. Referral
   A clinician refers a linked patient to another clinic. The receiving
   clinic gets access only after one of its members accepts.

Every link records how it was created and the basis for consent. Patients
and guardians can end a link at any time, which removes that clinic's access.
"""

from __future__ import annotations

import hashlib
import re
import secrets
import time
from collections import defaultdict, deque
from datetime import date, datetime, timedelta, timezone
from typing import Literal, Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dates import age_in_months, age_in_years, parse_dob
from app.core.security import hash_password
from app.models import (
    Clinic,
    ClinicalAuditLog,
    ClinicInvitation,
    ClinicMembership,
    ClinicReferral,
    GuardianVerification,
    PatientClinicLink,
    Person,
    Screening,
    User,
)
from app.routers.users import get_current_user, guardian_verification, serialize_person
from app.services import permissions as P
from app.services.access import (
    active_memberships,
    all_memberships,
    has_clinic_permission,
    is_staff_account,
    link_scope,
    membership_for,
    membership_permissions,
    membership_status,
    person_link_active,
    reaching_link_in_clinic,
    record_scope,
    require_membership,
    require_professional,
)
from app.services.clinical_audit import record_clinical_action, serialize_audit
from app.services.invitation_delivery import (
    CHANNELS,
    DeliveryNotConfigured,
    available_channels,
    deliver,
)

router = APIRouter()

CLAIM_CODE_DAYS = 30
CONNECT_CODE_DAYS = 14
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
UNCLAIMED_EMAIL_DOMAIN = "unclaimed.vitabridge.invalid"


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(value: Optional[datetime]) -> Optional[datetime]:
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _iso(value: Optional[datetime]) -> Optional[str]:
    value = _aware(value)
    return value.isoformat() if value else None


# ---------------------------------------------------------------------------
# One-time codes
# ---------------------------------------------------------------------------


def _new_code() -> str:
    raw = "".join(secrets.choice(CODE_ALPHABET) for _ in range(10))
    return f"{raw[:5]}-{raw[5:]}"


def _normalise_code(code: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", code.upper())


def _hash_code(code: str) -> str:
    return hashlib.sha256(_normalise_code(code).encode()).hexdigest()


# Failed redemptions per account: 10 per 15 minutes (single instance, in memory).
_REDEEM_FAILURES: dict[object, deque] = defaultdict(deque)
_REDEEM_WINDOW = 15 * 60
_REDEEM_LIMIT = 10


def _check_redeem_throttle(user_id: object) -> None:
    window = _REDEEM_FAILURES[user_id]
    cutoff = time.monotonic() - _REDEEM_WINDOW
    while window and window[0] < cutoff:
        window.popleft()
    if len(window) >= _REDEEM_LIMIT:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many incorrect codes. Try again in 15 minutes.",
        )


def _record_redeem_failure(user_id: object) -> None:
    _REDEEM_FAILURES[user_id].append(time.monotonic())


# ---------------------------------------------------------------------------
# Serialisers and helpers
# ---------------------------------------------------------------------------


def _age_label(person: Person) -> Optional[str]:
    dob = parse_dob(person.dob or "")
    if dob is None:
        return None
    if person.type == "child":
        return f"{age_in_months(dob)} months"
    return f"{age_in_years(dob)} years"


def _is_claimed(db: Session, person: Person) -> bool:
    owner = db.query(User).filter(User.id == person.owner_id).first()
    return bool(owner and owner.is_active and not _is_placeholder(owner))


def _is_placeholder(user: User) -> bool:
    return (user.email or "").endswith("@" + UNCLAIMED_EMAIL_DOMAIN)


def _serialize_clinic(
    clinic: Clinic, role: Optional[str] = None, membership: Optional[ClinicMembership] = None
) -> dict:
    data = {
        "id": clinic.id,
        "name": clinic.name,
        "location": clinic.location,
        "is_active": clinic.is_active,
    }
    if membership is not None:
        title = P.normalise_title(membership.role)
        data.update(
            {
                "my_role": title,  # kept for older clients; same as my_title
                "my_title": title,
                "my_title_label": P.TITLES[title]["label"],
                "my_permissions": sorted(membership_permissions(membership)),
                "my_status": membership_status(membership),
                "my_specialty": membership.specialty,
            }
        )
    elif role:
        data["my_role"] = role
    return data


def _user_names(db: Session, ids) -> dict[int, str]:
    ids = {i for i in ids if i}
    if not ids:
        return {}
    return dict(db.query(User.id, User.name).filter(User.id.in_(ids)))


def _get_clinic(db: Session, clinic_id: int) -> Clinic:
    clinic = db.query(Clinic).filter(Clinic.id == clinic_id).first()
    if not clinic:
        raise HTTPException(status_code=404, detail="Clinic not found.")
    return clinic


def _require_admin(user: User) -> None:
    if user.role != "admin":
        raise HTTPException(
            status_code=403, detail="Only platform administrators can do this."
        )


def _require_clinic_manager(db: Session, user: User, clinic_id: int) -> None:
    """Platform administrators or the clinic's own clinic administrators."""
    if user.role == "admin":
        _get_clinic(db, clinic_id)
        return
    require_professional(user)
    require_membership(db, user, clinic_id, manage=True)


def _upsert_link(
    db: Session,
    *,
    person_id: int,
    clinic_id: int,
    source: str,
    consent_basis: str,
    consent_by: Optional[int],
    created_by: Optional[int],
    access_scope: str = "FULL",
) -> PatientClinicLink:
    link = (
        db.query(PatientClinicLink)
        .filter(
            PatientClinicLink.person_id == person_id,
            PatientClinicLink.clinic_id == clinic_id,
        )
        .first()
    )
    now = _now()
    if link is None:
        link = PatientClinicLink(person_id=person_id, clinic_id=clinic_id)
        db.add(link)
    link.status = "ACTIVE"
    link.source = source
    link.consent_basis = consent_basis
    link.consent_recorded_at = now
    link.consent_recorded_by = consent_by
    link.created_by = created_by
    link.created_at = now
    link.ended_at = None
    link.ended_by = None
    link.access_scope = access_scope
    link.scope_changed_at = now
    link.scope_changed_by = created_by
    db.flush()
    return link


def _commit(db: Session, message: str) -> None:
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=500, detail=message)


# ---------------------------------------------------------------------------
# Clinics and memberships
# ---------------------------------------------------------------------------


class ClinicCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    location: Optional[str] = Field(default=None, max_length=150)


class ClinicUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    location: Optional[str] = Field(default=None, max_length=150)
    is_active: Optional[bool] = None


TitleField = Literal[
    "CLINIC_ADMIN", "DOCTOR", "NURSE", "SPECIALIST", "RECEPTIONIST",
    "SCREENING_ASSISTANT", "CLINICIAN",
]
MembershipStatus = Literal["ACTIVE", "SUSPENDED", "REMOVED"]


class MemberRequest(BaseModel):
    email: EmailStr
    # The member's title in this clinic. CLINICIAN is accepted as DOCTOR.
    role: TitleField = "DOCTOR"
    # Omit to use the title's default permissions.
    permissions: Optional[list[str]] = None
    specialty: Optional[str] = Field(default=None, max_length=100)
    # For clinical titles: the person adding them confirms they checked the
    # member's professional registration. Not needed for accounts created
    # by a platform administrator as healthcare professionals.
    credentials_confirmed: bool = False


class MemberUpdateRequest(BaseModel):
    role: Optional[TitleField] = None
    permissions: Optional[list[str]] = None
    specialty: Optional[str] = Field(default=None, max_length=100)
    status: Optional[MembershipStatus] = None
    is_active: Optional[bool] = None  # older clients; maps to status
    credentials_confirmed: bool = False


class ApproveRequest(BaseModel):
    credentials_confirmed: bool = False


def _checked_permissions(title: str, permissions: Optional[list[str]]) -> Optional[list[str]]:
    if permissions is None:
        return None
    try:
        return P.validate_permissions(title, permissions)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


def _require_specialty(title: str, specialty: Optional[str]) -> None:
    if title == P.SPECIALIST and not (specialty or "").strip():
        raise HTTPException(
            status_code=422,
            detail="Enter the specialty. Specialists see only cases referred in their specialty.",
        )


def _require_credentials(title: str, target: User, confirmed: bool) -> None:
    if P.title_is_clinical(title) and target.role != "doctor" and not confirmed:
        raise HTTPException(
            status_code=422,
            detail=(
                "Confirm that you checked this person's professional registration "
                "before giving them a clinical role."
            ),
        )


def _managers_left(db: Session, clinic_id: int, excluding_user_id: int) -> int:
    count = 0
    for m in db.query(ClinicMembership).filter(
        ClinicMembership.clinic_id == clinic_id,
        ClinicMembership.user_id != excluding_user_id,
    ):
        if P.MEMBERS_MANAGE in membership_permissions(m):
            count += 1
    return count


def _serialize_member(m: ClinicMembership, user: User, names: dict[int, str]) -> dict:
    title = P.normalise_title(m.role)
    status_value = membership_status(m)
    return {
        "user_id": user.id,
        "name": user.name,
        "email": user.email,
        "role": title,
        "title": title,
        "title_label": P.TITLES[title]["label"],
        "clinical": P.title_is_clinical(title),
        "permissions": sorted(P.effective_permissions(title, m.permissions)),
        "custom_permissions": m.permissions is not None,
        "specialty": m.specialty,
        "status": status_value,
        "is_active": status_value == "ACTIVE" and user.is_active,
        "approved_by_name": names.get(m.approved_by),
        "approved_at": _iso(m.approved_at),
        "joined_by_invitation": m.invitation_id is not None,
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def create_clinic(
    payload: ClinicCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_admin(current_user)
    clinic = Clinic(
        name=payload.name.strip(),
        location=(payload.location or "").strip() or None,
        created_by=current_user.id,
    )
    db.add(clinic)
    db.flush()
    record_clinical_action(
        db, current_user, "clinic.created", "clinic", clinic.id,
        details={"clinic_id": clinic.id},
    )
    _commit(db, "Unable to create the clinic.")
    return _serialize_clinic(clinic)


@router.get("/permissions")
def permission_catalogue(current_user: User = Depends(get_current_user)):
    """Titles, permissions, defaults and ceilings (for staff and admin screens)."""
    if current_user.role != "admin" and not is_staff_account(current_user):
        raise HTTPException(status_code=403, detail="Staff access required.")
    return {**P.catalogue(), "delivery_channels": list(CHANNELS), "available_channels": available_channels()}


@router.get("")
def list_clinics(
    include_inactive: bool = False,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Admins: every clinic. Staff: the clinics they belong to, with their
    title, permissions and status in each. Active memberships only unless
    include_inactive is set (pending, suspended and removed are then listed
    too). The clinic context header does not narrow this list, so the app
    can offer every clinic to switch to."""
    if current_user.role == "admin":
        clinics = db.query(Clinic).order_by(Clinic.name.asc()).all()
        counts = {}
        for clinic_id, in db.query(ClinicMembership.clinic_id).filter(
            ClinicMembership.is_active.is_(True)
        ):
            counts[clinic_id] = counts.get(clinic_id, 0) + 1
        return {
            "clinics": [
                {**_serialize_clinic(c), "member_count": counts.get(c.id, 0)}
                for c in clinics
            ]
        }
    require_professional(current_user)
    if include_inactive:
        rows = all_memberships(db, current_user)
    else:
        rows = [
            (m, c)
            for m in active_memberships(db, current_user, ignore_context=True)
            for c in [db.query(Clinic).filter(Clinic.id == m.clinic_id).first()]
            if c is not None
        ]
    return {"clinics": [_serialize_clinic(c, membership=m) for m, c in rows]}


@router.get("/directory")
def clinic_directory(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Active clinics a professional can refer to. Names and locations only."""
    require_professional(current_user)
    clinics = (
        db.query(Clinic)
        .filter(Clinic.is_active.is_(True))
        .order_by(Clinic.name.asc())
        .all()
    )
    return {"clinics": [_serialize_clinic(c) for c in clinics]}


@router.patch("/{clinic_id}")
def update_clinic(
    clinic_id: int,
    payload: ClinicUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_admin(current_user)
    clinic = _get_clinic(db, clinic_id)
    if payload.name is not None:
        clinic.name = payload.name.strip()
    if payload.location is not None:
        clinic.location = payload.location.strip() or None
    if payload.is_active is not None and payload.is_active != clinic.is_active:
        clinic.is_active = payload.is_active
        record_clinical_action(
            db, current_user,
            "clinic.activated" if payload.is_active else "clinic.deactivated",
            "clinic", clinic.id, details={"clinic_id": clinic.id},
        )
    _commit(db, "Unable to update the clinic.")
    return _serialize_clinic(clinic)


@router.get("/{clinic_id}/members")
def list_members(
    clinic_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role != "admin":
        require_professional(current_user)
        require_membership(db, current_user, clinic_id)
    _get_clinic(db, clinic_id)
    rows = (
        db.query(ClinicMembership, User)
        .join(User, User.id == ClinicMembership.user_id)
        .filter(ClinicMembership.clinic_id == clinic_id)
        .order_by(User.name.asc())
        .all()
    )
    names = _user_names(db, [m.approved_by for m, _ in rows])
    return {"members": [_serialize_member(m, u, names) for m, u in rows]}


@router.post("/{clinic_id}/members", status_code=status.HTTP_201_CREATED)
def add_member(
    clinic_id: int,
    payload: MemberRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_clinic_manager(db, current_user, clinic_id)
    title = P.normalise_title(payload.role)
    permissions = _checked_permissions(title, payload.permissions)
    _require_specialty(title, payload.specialty)
    user = (
        db.query(User)
        .filter(User.email == payload.email.strip().lower())
        .first()
    )
    if not user or not is_staff_account(user) or not user.is_active:
        raise HTTPException(
            status_code=422,
            detail=(
                "No active clinic staff account uses this email. Create a staff "
                "invitation code instead, so they can join with their own account."
            ),
        )
    _require_credentials(title, user, payload.credentials_confirmed)
    membership = (
        db.query(ClinicMembership)
        .filter(
            ClinicMembership.clinic_id == clinic_id,
            ClinicMembership.user_id == user.id,
        )
        .first()
    )
    if membership is None:
        membership = ClinicMembership(
            clinic_id=clinic_id, user_id=user.id, created_by=current_user.id
        )
        db.add(membership)
    membership.role = title
    membership.permissions = permissions
    membership.specialty = (payload.specialty or "").strip() or None
    membership.is_active = True
    membership.status = "ACTIVE"
    membership.approved_by = current_user.id
    membership.approved_at = _now()
    membership.updated_at = _now()
    db.flush()
    record_clinical_action(
        db, current_user, "clinic.member_added", "clinic_membership", membership.id,
        details={"clinic_id": clinic_id, "membership_role": title, "title": title},
    )
    _commit(db, "Unable to add the member.")
    return {"user_id": user.id, "name": user.name, "role": title, "title": title, "status": "ACTIVE"}


@router.patch("/{clinic_id}/members/{user_id}")
def update_member(
    clinic_id: int,
    user_id: int,
    payload: MemberUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_clinic_manager(db, current_user, clinic_id)
    membership, target = _member_row(db, clinic_id, user_id)
    old_title = P.normalise_title(membership.role)
    old_permissions = P.effective_permissions(old_title, membership.permissions)
    old_status = membership_status(membership)

    new_title = P.normalise_title(payload.role) if payload.role else old_title
    if payload.permissions is not None:
        new_stored = _checked_permissions(new_title, payload.permissions)
    elif new_title != old_title:
        new_stored = None  # new title: start from its defaults
    else:
        new_stored = membership.permissions
    new_specialty = (
        (payload.specialty or "").strip() or None
        if payload.specialty is not None
        else membership.specialty
    )
    _require_specialty(new_title, new_specialty)
    if new_title != old_title and P.title_is_clinical(new_title) and not P.title_is_clinical(old_title):
        _require_credentials(new_title, target, payload.credentials_confirmed)

    new_status = payload.status or (
        None if payload.is_active is None else ("ACTIVE" if payload.is_active else "REMOVED")
    ) or old_status
    if old_status == "PENDING_APPROVAL" and new_status == "ACTIVE" and payload.status:
        raise HTTPException(status_code=409, detail="Use approve for a pending member.")
    new_permissions = (
        P.effective_permissions(new_title, new_stored) if new_status == "ACTIVE" else set()
    )
    if (
        P.MEMBERS_MANAGE in old_permissions
        and P.MEMBERS_MANAGE not in new_permissions
        and _managers_left(db, clinic_id, user_id) == 0
        and current_user.role != "admin"
    ):
        raise HTTPException(
            status_code=409,
            detail="A clinic needs at least one active member who can manage staff.",
        )

    membership.role = new_title
    membership.permissions = new_stored
    membership.specialty = new_specialty
    if new_status in ("ACTIVE", "SUSPENDED", "REMOVED"):
        membership.status = new_status
    membership.is_active = membership.status == "ACTIVE"
    membership.updated_at = _now()

    added = sorted(new_permissions - old_permissions)
    removed = sorted(old_permissions - new_permissions)
    action = {
        "REMOVED": "clinic.member_removed",
        "SUSPENDED": "clinic.member_suspended",
    }.get(membership.status, "clinic.member_updated")
    record_clinical_action(
        db, current_user, action, "clinic_membership", membership.id,
        details={
            "clinic_id": clinic_id,
            "membership_role": new_title,
            "title": new_title,
            "membership_status": membership.status,
            "permissions_added": added or None,
            "permissions_removed": removed or None,
        },
    )
    _commit(db, "Unable to update the member.")
    names = _user_names(db, [membership.approved_by])
    return _serialize_member(membership, target, names)


def _member_row(db: Session, clinic_id: int, user_id: int) -> tuple[ClinicMembership, User]:
    row = (
        db.query(ClinicMembership, User)
        .join(User, User.id == ClinicMembership.user_id)
        .filter(
            ClinicMembership.clinic_id == clinic_id,
            ClinicMembership.user_id == user_id,
        )
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Member not found.")
    return row


@router.post("/{clinic_id}/members/{user_id}/approve")
def approve_member(
    clinic_id: int,
    user_id: int,
    payload: ApproveRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Approve a staff member who joined with an invitation code."""
    _require_clinic_manager(db, current_user, clinic_id)
    membership, target = _member_row(db, clinic_id, user_id)
    if membership_status(membership) != "PENDING_APPROVAL":
        raise HTTPException(status_code=409, detail="This member is not waiting for approval.")
    title = P.normalise_title(membership.role)
    _require_credentials(title, target, payload.credentials_confirmed)
    now = _now()
    membership.status = "ACTIVE"
    membership.is_active = True
    membership.approved_by = current_user.id
    membership.approved_at = now
    membership.updated_at = now
    if membership.invitation_id:
        invitation = db.query(ClinicInvitation).filter(ClinicInvitation.id == membership.invitation_id).first()
        if invitation is not None:
            invitation.status = "APPROVED"
            invitation.approved_by = current_user.id
            invitation.approved_at = now
    record_clinical_action(
        db, current_user, "clinic.member_approved", "clinic_membership", membership.id,
        details={
            "clinic_id": clinic_id,
            "title": title,
            "invitation_id": membership.invitation_id,
        },
    )
    _commit(db, "Unable to approve the member.")
    return _serialize_member(membership, target, _user_names(db, [current_user.id]))


@router.post("/{clinic_id}/members/{user_id}/reject")
def reject_member(
    clinic_id: int,
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_clinic_manager(db, current_user, clinic_id)
    membership, target = _member_row(db, clinic_id, user_id)
    if membership_status(membership) != "PENDING_APPROVAL":
        raise HTTPException(status_code=409, detail="This member is not waiting for approval.")
    now = _now()
    membership.status = "REJECTED"
    membership.is_active = False
    membership.updated_at = now
    if membership.invitation_id:
        invitation = db.query(ClinicInvitation).filter(ClinicInvitation.id == membership.invitation_id).first()
        if invitation is not None:
            invitation.status = "REJECTED"
            invitation.approved_by = current_user.id
            invitation.approved_at = now
    record_clinical_action(
        db, current_user, "clinic.member_rejected", "clinic_membership", membership.id,
        details={"clinic_id": clinic_id, "invitation_id": membership.invitation_id},
    )
    _commit(db, "Unable to reject the member.")
    return _serialize_member(membership, target, {})


# ---------------------------------------------------------------------------
# Clinic patients
# ---------------------------------------------------------------------------


class RegisterPatientRequest(BaseModel):
    profile_type: Literal["adult", "child"]
    name: str = Field(min_length=2, max_length=150)
    date_of_birth: str = Field(min_length=8, max_length=20)
    sex: Literal["Male", "Female"]
    guardian_name: Optional[str] = Field(default=None, max_length=150)
    relationship: Optional[str] = Field(default=None, max_length=60)
    # Staff confirm that the patient, or for a child the parent or legal
    # guardian, consented to registration with this clinic.
    consent_attested: bool
    delivery_channel: Literal["IN_PERSON", "EMAIL", "SMS"] = "IN_PERSON"


@router.get("/{clinic_id}/patients")
def clinic_patients(
    clinic_id: int,
    q: Optional[str] = Query(default=None, max_length=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """The clinic's patient directory. Administrative details only (name,
    age, how and when linked): no screening results or clinical notes, so
    non-clinical staff with patients.view_directory may use it."""
    require_professional(current_user)
    require_membership(db, current_user, clinic_id, permission=P.PATIENTS_DIRECTORY)
    rows = (
        db.query(PatientClinicLink, Person)
        .join(Person, Person.id == PatientClinicLink.person_id)
        .filter(
            PatientClinicLink.clinic_id == clinic_id,
            PatientClinicLink.status == "ACTIVE",
        )
        .order_by(Person.name.asc())
        .all()
    )
    needle = (q or "").strip().lower()
    patients = []
    for link, person in rows:
        if needle and needle not in person.name.lower() and needle != str(person.id):
            continue
        patients.append(
            {
                "person_id": person.id,
                "name": person.name,
                "profile_type": person.type,
                "age": _age_label(person),
                "linked_since": _iso(link.created_at),
                "source": link.source,
                "consent_basis": link.consent_basis,
                "access_scope": link.access_scope or "FULL",
                "claimed": _is_claimed(db, person),
                "guardian_verification": guardian_verification(db, person),
            }
        )
    return {"count": len(patients), "patients": patients}


def _issue(
    db: Session,
    invitation: ClinicInvitation,
    code: str,
    channel: str,
    actor: User,
) -> Optional[str]:
    try:
        return deliver(invitation, code, channel, actor)
    except DeliveryNotConfigured as exc:
        db.rollback()
        raise HTTPException(status_code=422, detail=str(exc)) from exc


def _create_claim_invitation(
    db: Session,
    clinic_id: int,
    person: Person,
    actor: User,
    channel: str = "IN_PERSON",
    regenerated_from: Optional[int] = None,
) -> tuple[ClinicInvitation, Optional[str]]:
    for old in db.query(ClinicInvitation).filter(
        ClinicInvitation.person_id == person.id,
        ClinicInvitation.kind == "CLAIM_PROFILE",
        ClinicInvitation.status == "PENDING",
    ):
        old.status = "REVOKED"
    code = _new_code()
    invitation = ClinicInvitation(
        code_hash=_hash_code(code),
        kind="CLAIM_PROFILE",
        clinic_id=clinic_id,
        person_id=person.id,
        profile_type=person.type,
        created_by=actor.id,
        expires_at=_now() + timedelta(days=CLAIM_CODE_DAYS),
        regenerated_from_id=regenerated_from,
    )
    db.add(invitation)
    db.flush()
    shown = _issue(db, invitation, code, channel, actor)
    return invitation, shown


@router.post("/{clinic_id}/patients", status_code=status.HTTP_201_CREATED)
def register_patient(
    clinic_id: int,
    payload: RegisterPatientRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Register a new patient (or a child, for their guardian) at this clinic.

    Returns a one-time claim code. Give it to the patient or guardian; it is
    shown only once.
    """
    require_professional(current_user)
    membership = require_membership(db, current_user, clinic_id, permission=P.PATIENTS_REGISTER)
    if not payload.consent_attested:
        raise HTTPException(
            status_code=400,
            detail="Record that consent was obtained before registering a patient.",
        )
    if payload.profile_type == "child" and not (
        (payload.guardian_name or "").strip() and (payload.relationship or "").strip()
    ):
        raise HTTPException(
            status_code=400,
            detail="Guardian name and relationship are required for a child.",
        )
    dob = parse_dob(payload.date_of_birth)
    if dob is None:
        raise HTTPException(
            status_code=422,
            detail="Enter the date of birth as YYYY-MM-DD or DD/MM/YYYY.",
        )
    if dob > date.today():
        raise HTTPException(status_code=422, detail="Date of birth cannot be in the future.")
    if payload.profile_type == "child" and age_in_months(dob) > 72:
        raise HTTPException(
            status_code=422,
            detail="The child development pathway is for children up to 6 years (72 months).",
        )

    placeholder = User(
        email=f"unclaimed-{uuid4().hex}@{UNCLAIMED_EMAIL_DOMAIN}",
        name="Unclaimed clinic registration",
        role="adult" if payload.profile_type == "adult" else "parent",
        password_hash=hash_password(secrets.token_urlsafe(32)),
        language="en",
        is_active=False,
    )
    db.add(placeholder)
    db.flush()

    now_iso = _now().isoformat()
    baseline = {"registered_by_clinic_id": clinic_id, "consent_recorded_at": now_iso}
    if payload.profile_type == "child":
        baseline["guardian_name"] = payload.guardian_name.strip()
        baseline["relationship"] = payload.relationship.strip()

    person = Person(
        owner_id=placeholder.id,
        name=payload.name.strip(),
        dob=dob.isoformat(),
        sex=payload.sex,
        type=payload.profile_type,
        language="en",
        baseline=baseline,
    )
    db.add(person)
    db.flush()

    # Front-desk and administrative staff register on behalf of the clinic;
    # clinical staff register as clinicians.
    source = (
        "CLINICIAN_REGISTRATION"
        if P.title_is_clinical(membership.role)
        else "CLINIC_REGISTRATION"
    )
    _upsert_link(
        db,
        person_id=person.id,
        clinic_id=clinic_id,
        source=source,
        consent_basis="STAFF_ATTESTED",
        consent_by=current_user.id,
        created_by=current_user.id,
    )
    invitation, code = _create_claim_invitation(
        db, clinic_id, person, current_user, payload.delivery_channel
    )
    record_clinical_action(
        db, current_user, "patient.registered", "person", person.id,
        person_id=person.id,
        details={
            "clinic_id": clinic_id,
            "source": source,
            "consent_basis": "STAFF_ATTESTED",
            "profile_type": person.type,
            "invitation_id": invitation.id,
            "delivery_channel": payload.delivery_channel,
        },
    )
    _commit(db, "Unable to register the patient.")
    return {
        "person_id": person.id,
        "name": person.name,
        "profile_type": person.type,
        "claim_code": code,
        "claim_code_expires_at": _iso(invitation.expires_at),
        "invitation_id": invitation.id,
        "message": (
            "Patient registered. Give the claim code to the "
            + ("guardian" if person.type == "child" else "patient")
            + ". It is shown only once."
        ),
    }


@router.post("/{clinic_id}/patients/{person_id}/claim-code")
def reissue_claim_code(
    clinic_id: int,
    person_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_professional(current_user)
    require_membership(db, current_user, clinic_id, permission=P.PATIENTS_REGISTER)
    if not person_link_active(db, person_id, clinic_id):
        raise HTTPException(status_code=404, detail="Patient record not found.")
    person = db.query(Person).filter(Person.id == person_id).first()
    if _is_claimed(db, person):
        raise HTTPException(
            status_code=409,
            detail="This profile already belongs to a patient or guardian account.",
        )
    invitation, code = _create_claim_invitation(db, clinic_id, person, current_user)
    record_clinical_action(
        db, current_user, "invitation.created", "clinic_invitation", invitation.id,
        person_id=person.id,
        details={"clinic_id": clinic_id, "invitation_kind": "CLAIM_PROFILE"},
    )
    _commit(db, "Unable to create a new code.")
    return {
        "claim_code": code,
        "claim_code_expires_at": _iso(invitation.expires_at),
        "invitation_id": invitation.id,
    }


@router.post("/{clinic_id}/patients/{person_id}/end")
def clinic_end_link(
    clinic_id: int,
    person_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Discharge a patient from the clinic (patients.discharge)."""
    require_professional(current_user)
    require_membership(db, current_user, clinic_id, permission=P.PATIENTS_DISCHARGE)
    link = (
        db.query(PatientClinicLink)
        .filter(
            PatientClinicLink.person_id == person_id,
            PatientClinicLink.clinic_id == clinic_id,
            PatientClinicLink.status == "ACTIVE",
        )
        .first()
    )
    if not link:
        raise HTTPException(status_code=404, detail="Patient record not found.")
    link.status = "ENDED"
    link.ended_at = _now()
    link.ended_by = current_user.id
    record_clinical_action(
        db, current_user, "clinic_link.ended", "patient_clinic_link", link.id,
        person_id=person_id, details={"clinic_id": clinic_id},
    )
    _commit(db, "Unable to end the clinic relationship.")
    return {"status": "ENDED"}


# ---------------------------------------------------------------------------
# Guardian verification (manual, in person)
# ---------------------------------------------------------------------------


class GuardianVerificationRequest(BaseModel):
    # What staff checked in person. Defaults to the guardian's self-declared
    # name and relationship when omitted (older clients).
    guardian_name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    relationship: Optional[str] = Field(default=None, min_length=2, max_length=60)
    method: Literal["IN_PERSON_ID_CHECK", "DOCUMENT_REVIEW"]
    notes: Optional[str] = Field(default=None, max_length=500)
    # Staff confirm they checked the guardian's identity and their
    # relationship to the child.
    confirmed: bool


class RevokeVerificationRequest(BaseModel):
    reason: Optional[str] = Field(default=None, max_length=300)


def _serialize_verification(
    row: GuardianVerification, names: dict[int, str], clinics: dict[int, str], include_notes: bool
) -> dict:
    return {
        "id": row.id,
        "status": row.status or "VERIFIED",
        "guardian_name": row.guardian_name,
        "relationship": row.relationship,
        "method": row.method,
        "clinic_id": row.clinic_id,
        "clinic_name": clinics.get(row.clinic_id),
        "verified_by_id": row.verified_by,
        "verified_by_name": names.get(row.verified_by),
        "verified_at": _iso(row.verified_at),
        "revoked_by_name": names.get(row.revoked_by),
        "revoked_at": _iso(row.revoked_at),
        "notes": row.notes if include_notes else None,
    }


def _linked_child(db: Session, clinic_id: int, person_id: int) -> Person:
    if not person_link_active(db, person_id, clinic_id):
        raise HTTPException(status_code=404, detail="Patient record not found.")
    person = db.query(Person).filter(Person.id == person_id).first()
    if person.type != "child":
        raise HTTPException(status_code=422, detail="Guardian verification applies to child profiles.")
    return person


@router.post("/{clinic_id}/patients/{person_id}/guardian-verification")
def verify_guardian(
    clinic_id: int,
    person_id: int,
    payload: GuardianVerificationRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Record that clinic staff checked the guardian in person.

    VitaBridge does not inspect identity documents; this records the staff
    member's own check, with their name, the time and the clinic.
    """
    require_professional(current_user)
    require_membership(db, current_user, clinic_id, permission=P.GUARDIANS_VERIFY)
    if not payload.confirmed:
        raise HTTPException(
            status_code=400,
            detail="Confirm that you checked the guardian's identity and relationship.",
        )
    person = _linked_child(db, clinic_id, person_id)
    if not _is_claimed(db, person):
        raise HTTPException(
            status_code=409,
            detail="The guardian must claim the child's profile before it can be verified.",
        )
    declared = person.baseline or {}
    guardian_name = (payload.guardian_name or declared.get("guardian_name") or "").strip()
    relationship = (payload.relationship or declared.get("relationship") or "").strip()
    if not guardian_name or not relationship:
        raise HTTPException(
            status_code=422,
            detail="Enter the guardian's name and their relationship to the child.",
        )
    verification = GuardianVerification(
        child_person_id=person.id,
        guardian_user_id=person.owner_id,
        clinic_id=clinic_id,
        method=payload.method,
        verified_by=current_user.id,
        guardian_name=guardian_name,
        relationship=relationship,
        status="VERIFIED",
        notes=(payload.notes or "").strip() or None,
    )
    db.add(verification)
    db.flush()
    record_clinical_action(
        db, current_user, "guardian.verified", "guardian_verification", verification.id,
        person_id=person.id,
        details={"clinic_id": clinic_id, "verification_method": payload.method},
    )
    _commit(db, "Unable to record the verification.")
    return guardian_verification(db, person)


@router.get("/{clinic_id}/patients/{person_id}/guardian-verifications")
def list_guardian_verifications(
    clinic_id: int,
    person_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Every verification record for the child, newest first. Staff notes
    are shown only for records made by this clinic."""
    require_professional(current_user)
    require_membership(db, current_user, clinic_id, permission=P.GUARDIANS_VERIFY)
    person = _linked_child(db, clinic_id, person_id)
    rows = (
        db.query(GuardianVerification)
        .filter(GuardianVerification.child_person_id == person.id)
        .order_by(GuardianVerification.verified_at.desc())
        .all()
    )
    names = _user_names(db, [r.verified_by for r in rows] + [r.revoked_by for r in rows])
    clinics = dict(db.query(Clinic.id, Clinic.name).filter(Clinic.id.in_({r.clinic_id for r in rows} or {-1})))
    return {
        "current": guardian_verification(db, person),
        "records": [
            {
                **_serialize_verification(r, names, clinics, include_notes=r.clinic_id == clinic_id),
                "applies_to_current_guardian": r.guardian_user_id == person.owner_id,
            }
            for r in rows
        ],
    }


@router.post("/{clinic_id}/patients/{person_id}/guardian-verifications/{verification_id}/revoke")
def revoke_guardian_verification(
    clinic_id: int,
    person_id: int,
    verification_id: int,
    payload: RevokeVerificationRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Withdraw a verification this clinic recorded (for example, if it was
    recorded in error). The record is kept and marked REVOKED."""
    require_professional(current_user)
    require_membership(db, current_user, clinic_id, permission=P.GUARDIANS_VERIFY)
    person = _linked_child(db, clinic_id, person_id)
    row = (
        db.query(GuardianVerification)
        .filter(
            GuardianVerification.id == verification_id,
            GuardianVerification.child_person_id == person.id,
            GuardianVerification.clinic_id == clinic_id,
        )
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Verification record not found.")
    if (row.status or "VERIFIED") != "VERIFIED":
        raise HTTPException(status_code=409, detail="This verification is already revoked.")
    row.status = "REVOKED"
    row.revoked_by = current_user.id
    row.revoked_at = _now()
    if payload.reason:
        row.notes = ((row.notes or "") + f"\nRevoked: {payload.reason.strip()}").strip()
    record_clinical_action(
        db, current_user, "guardian.verification_revoked", "guardian_verification", row.id,
        person_id=person.id, details={"clinic_id": clinic_id},
    )
    _commit(db, "Unable to revoke the verification.")
    return guardian_verification(db, person)


# ---------------------------------------------------------------------------
# Invitation codes (clinic side): patient connection codes and staff codes
# ---------------------------------------------------------------------------

STAFF_CODE_DAYS = 7
DeliveryChannel = Literal["IN_PERSON", "EMAIL", "SMS"]


class InvitationRequest(BaseModel):
    profile_type: Literal["adult", "child"]
    # Optional: also show the request in this account's app.
    email: Optional[EmailStr] = None
    delivery_channel: DeliveryChannel = "IN_PERSON"


class StaffInvitationRequest(BaseModel):
    """A code a new or existing staff member uses to join this clinic. The
    title and permissions are fixed when the code is created; the member
    becomes active only after someone who manages staff approves them."""

    title: TitleField = "DOCTOR"
    permissions: Optional[list[str]] = None
    specialty: Optional[str] = Field(default=None, max_length=100)
    # Optional: only this email can use the code.
    invitee_email: Optional[EmailStr] = None
    # Kept for SMS delivery once a provider is approved.
    invitee_phone: Optional[str] = Field(default=None, max_length=30)
    delivery_channel: DeliveryChannel = "IN_PERSON"
    valid_days: int = Field(default=STAFF_CODE_DAYS, ge=1, le=30)


class RegenerateRequest(BaseModel):
    delivery_channel: DeliveryChannel = "IN_PERSON"


def _invitation_status(invitation: ClinicInvitation) -> str:
    if invitation.status == "PENDING" and _aware(invitation.expires_at) < _now():
        return "EXPIRED"
    return invitation.status


def _can_manage_staff(db: Session, user: User, clinic_id: int) -> bool:
    if user.role == "admin":
        return True
    return has_clinic_permission(db, user, clinic_id, P.MEMBERS_MANAGE)


def _require_invitation_rights(db: Session, user: User, clinic_id: int, kind: str) -> None:
    """Staff codes need members.manage (or a platform administrator);
    patient codes need patients.register."""
    if kind == "STAFF_JOIN":
        _require_clinic_manager(db, user, clinic_id)
        return
    require_professional(user)
    require_membership(db, user, clinic_id, permission=P.PATIENTS_REGISTER)


def _serialize_invitation(
    inv: ClinicInvitation, persons: dict[int, str], users: dict[int, str]
) -> dict:
    data = {
        "id": inv.id,
        "kind": inv.kind,
        "profile_type": inv.profile_type,
        "person_name": persons.get(inv.person_id),
        "addressed": inv.invitee_user_id is not None or bool(inv.invitee_email),
        "status": _invitation_status(inv),
        "delivery_channel": inv.delivery_channel,
        "created_at": _iso(inv.created_at),
        "expires_at": _iso(inv.expires_at),
        "created_by_name": users.get(inv.created_by),
        "issued_by_name": users.get(inv.issued_by),
        "issued_at": _iso(inv.issued_at),
        "used_by_name": users.get(inv.responded_by),
        "used_at": _iso(inv.responded_at),
        "approved_by_name": users.get(inv.approved_by),
        "approved_at": _iso(inv.approved_at),
        "regenerated_from_id": inv.regenerated_from_id,
    }
    if inv.kind == "STAFF_JOIN":
        title = P.normalise_title(inv.title)
        data.update(
            {
                "title": title,
                "title_label": P.TITLES[title]["label"],
                "permissions": sorted(P.effective_permissions(title, inv.permissions)),
                "specialty": inv.specialty,
                "invitee_email": inv.invitee_email,
            }
        )
    return data


def _invitation_names(db: Session, rows: list[ClinicInvitation]) -> tuple[dict, dict]:
    persons = dict(
        db.query(Person.id, Person.name).filter(
            Person.id.in_({r.person_id for r in rows if r.person_id} or {-1})
        )
    )
    users = _user_names(
        db,
        [
            uid
            for r in rows
            for uid in (r.created_by, r.issued_by, r.responded_by, r.approved_by)
        ],
    )
    return persons, users


def _new_connect_invitation(
    db: Session,
    clinic_id: int,
    actor: User,
    profile_type: str,
    invitee_id: Optional[int],
    channel: str,
    regenerated_from: Optional[int] = None,
) -> tuple[ClinicInvitation, Optional[str]]:
    code = _new_code()
    invitation = ClinicInvitation(
        code_hash=_hash_code(code),
        kind="CONNECT",
        clinic_id=clinic_id,
        profile_type=profile_type,
        invitee_user_id=invitee_id,
        created_by=actor.id,
        expires_at=_now() + timedelta(days=CONNECT_CODE_DAYS),
        regenerated_from_id=regenerated_from,
    )
    db.add(invitation)
    db.flush()
    return invitation, _issue(db, invitation, code, channel, actor)


def _new_staff_invitation(
    db: Session,
    clinic_id: int,
    actor: User,
    *,
    title: str,
    permissions: Optional[list[str]],
    specialty: Optional[str],
    invitee_email: Optional[str],
    invitee_phone: Optional[str],
    channel: str,
    valid_days: int = STAFF_CODE_DAYS,
    regenerated_from: Optional[int] = None,
) -> tuple[ClinicInvitation, Optional[str]]:
    code = _new_code()
    invitation = ClinicInvitation(
        code_hash=_hash_code(code),
        kind="STAFF_JOIN",
        clinic_id=clinic_id,
        title=title,
        permissions=permissions,
        specialty=specialty,
        invitee_email=invitee_email,
        invitee_phone=invitee_phone,
        created_by=actor.id,
        expires_at=_now() + timedelta(days=valid_days),
        regenerated_from_id=regenerated_from,
    )
    db.add(invitation)
    db.flush()
    return invitation, _issue(db, invitation, code, channel, actor)


@router.post("/{clinic_id}/invitations", status_code=status.HTTP_201_CREATED)
def create_invitation(
    clinic_id: int,
    payload: InvitationRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Invite an existing patient or guardian to connect a profile.

    The response is the same whether or not the email belongs to an account,
    so the clinic cannot use it to discover who is registered.
    """
    _require_invitation_rights(db, current_user, clinic_id, "CONNECT")
    invitee_id = None
    if payload.email:
        expected_role = "adult" if payload.profile_type == "adult" else "parent"
        invitee = (
            db.query(User)
            .filter(User.email == payload.email.strip().lower())
            .first()
        )
        if invitee and invitee.is_active and invitee.role == expected_role:
            invitee_id = invitee.id
    invitation, code = _new_connect_invitation(
        db, clinic_id, current_user, payload.profile_type, invitee_id, payload.delivery_channel
    )
    record_clinical_action(
        db, current_user, "invitation.created", "clinic_invitation", invitation.id,
        details={
            "clinic_id": clinic_id,
            "invitation_kind": "CONNECT",
            "profile_type": payload.profile_type,
            "delivery_channel": payload.delivery_channel,
        },
    )
    _commit(db, "Unable to create the invitation.")
    return {
        "id": invitation.id,
        "code": code,
        "expires_at": _iso(invitation.expires_at),
        "message": (
            "Invitation created. Give the code to the patient or guardian. "
            "If the email belongs to a matching account, the request also "
            "appears in their app."
            if payload.email
            else "Invitation created. Give the code to the patient or guardian."
        ),
    }


@router.post("/{clinic_id}/staff-invitations", status_code=status.HTTP_201_CREATED)
def create_staff_invitation(
    clinic_id: int,
    payload: StaffInvitationRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Create a one-time code for a staff member to join this clinic.

    The code is shown once. The member is not active until approved.
    """
    _require_invitation_rights(db, current_user, clinic_id, "STAFF_JOIN")
    clinic = _get_clinic(db, clinic_id)
    if not clinic.is_active:
        raise HTTPException(status_code=409, detail="This clinic is not currently active.")
    title = P.normalise_title(payload.title)
    permissions = _checked_permissions(title, payload.permissions)
    _require_specialty(title, payload.specialty)
    invitation, code = _new_staff_invitation(
        db, clinic_id, current_user,
        title=title,
        permissions=permissions,
        specialty=(payload.specialty or "").strip() or None,
        invitee_email=payload.invitee_email.strip().lower() if payload.invitee_email else None,
        invitee_phone=(payload.invitee_phone or "").strip() or None,
        channel=payload.delivery_channel,
        valid_days=payload.valid_days,
    )
    record_clinical_action(
        db, current_user, "invitation.created", "clinic_invitation", invitation.id,
        details={
            "clinic_id": clinic_id,
            "invitation_kind": "STAFF_JOIN",
            "title": title,
            "delivery_channel": payload.delivery_channel,
        },
    )
    _commit(db, "Unable to create the staff invitation.")
    persons, users = _invitation_names(db, [invitation])
    return {
        **_serialize_invitation(invitation, persons, users),
        "code": code,
        "message": (
            "Staff invitation created. Give the code to the staff member in person. "
            "It is shown only once. They join as pending until approved."
        ),
    }


@router.get("/{clinic_id}/invitations")
def list_invitations(
    clinic_id: int,
    kind: Optional[Literal["CLAIM_PROFILE", "CONNECT", "STAFF_JOIN"]] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Codes this clinic created, with who generated, issued, used and
    approved each one. Staff codes are listed only for members who manage
    staff; patient codes only for members who register patients."""
    _get_clinic(db, clinic_id)
    see_staff = _can_manage_staff(db, current_user, clinic_id)
    see_patients = current_user.role != "admin" and has_clinic_permission(
        db, current_user, clinic_id, P.PATIENTS_REGISTER
    )
    if not see_staff and not see_patients:
        if current_user.role != "admin" and membership_for(db, current_user, clinic_id) is None:
            raise HTTPException(status_code=404, detail="Clinic not found.")
        raise HTTPException(
            status_code=403, detail="Your role in this clinic does not allow this action."
        )
    kinds = set()
    if see_staff:
        kinds.add("STAFF_JOIN")
    if see_patients:
        kinds.update({"CLAIM_PROFILE", "CONNECT"})
    if kind:
        kinds &= {kind}
    rows = (
        db.query(ClinicInvitation)
        .filter(
            ClinicInvitation.clinic_id == clinic_id,
            ClinicInvitation.kind.in_(kinds or {"-"}),
        )
        .order_by(ClinicInvitation.created_at.desc(), ClinicInvitation.id.desc())
        .limit(200)
        .all()
    )
    persons, users = _invitation_names(db, rows)
    return {"invitations": [_serialize_invitation(inv, persons, users) for inv in rows]}


def _clinic_invitation(db: Session, clinic_id: int, invitation_id: int) -> ClinicInvitation:
    invitation = (
        db.query(ClinicInvitation)
        .filter(
            ClinicInvitation.id == invitation_id,
            ClinicInvitation.clinic_id == clinic_id,
        )
        .first()
    )
    if not invitation:
        raise HTTPException(status_code=404, detail="Invitation not found.")
    return invitation


@router.post("/{clinic_id}/invitations/{invitation_id}/revoke")
def revoke_invitation(
    clinic_id: int,
    invitation_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    invitation = _clinic_invitation(db, clinic_id, invitation_id)
    _require_invitation_rights(db, current_user, clinic_id, invitation.kind)
    if invitation.status != "PENDING":
        raise HTTPException(status_code=409, detail="This invitation is no longer pending.")
    invitation.status = "REVOKED"
    record_clinical_action(
        db, current_user, "invitation.revoked", "clinic_invitation", invitation.id,
        person_id=invitation.person_id,
        details={"clinic_id": clinic_id, "invitation_kind": invitation.kind},
    )
    _commit(db, "Unable to revoke the invitation.")
    return {"status": "REVOKED"}


@router.post("/{clinic_id}/invitations/{invitation_id}/regenerate", status_code=status.HTTP_201_CREATED)
def regenerate_invitation(
    clinic_id: int,
    invitation_id: int,
    payload: RegenerateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Replace a pending, expired or revoked code with a new one carrying the
    same details. The old code stops working. Used codes cannot be
    regenerated."""
    old = _clinic_invitation(db, clinic_id, invitation_id)
    _require_invitation_rights(db, current_user, clinic_id, old.kind)
    if _invitation_status(old) not in ("PENDING", "EXPIRED", "REVOKED"):
        raise HTTPException(
            status_code=409, detail="This code has already been used and cannot be regenerated."
        )
    if old.status == "PENDING":
        old.status = "REVOKED"
    channel = payload.delivery_channel
    if old.kind == "CLAIM_PROFILE":
        person = db.query(Person).filter(Person.id == old.person_id).first()
        if person is None or not person_link_active(db, person.id, clinic_id):
            raise HTTPException(status_code=404, detail="Patient record not found.")
        if _is_claimed(db, person):
            raise HTTPException(
                status_code=409,
                detail="This profile already belongs to a patient or guardian account.",
            )
        invitation, code = _create_claim_invitation(
            db, clinic_id, person, current_user, channel, regenerated_from=old.id
        )
    elif old.kind == "CONNECT":
        invitation, code = _new_connect_invitation(
            db, clinic_id, current_user, old.profile_type, old.invitee_user_id, channel,
            regenerated_from=old.id,
        )
    else:
        invitation, code = _new_staff_invitation(
            db, clinic_id, current_user,
            title=P.normalise_title(old.title),
            permissions=old.permissions,
            specialty=old.specialty,
            invitee_email=old.invitee_email,
            invitee_phone=old.invitee_phone,
            channel=channel,
            regenerated_from=old.id,
        )
    record_clinical_action(
        db, current_user, "invitation.regenerated", "clinic_invitation", invitation.id,
        person_id=invitation.person_id,
        details={
            "clinic_id": clinic_id,
            "invitation_kind": invitation.kind,
            "invitation_id": old.id,
            "delivery_channel": channel,
        },
    )
    _commit(db, "Unable to regenerate the code.")
    persons, users = _invitation_names(db, [invitation])
    return {
        **_serialize_invitation(invitation, persons, users),
        "code": code,
        "message": "New code created. The previous code no longer works. It is shown only once.",
    }


# ---------------------------------------------------------------------------
# Staff joining a clinic with a code
# ---------------------------------------------------------------------------


class StaffRedeemRequest(BaseModel):
    code: str = Field(min_length=6, max_length=20)


def find_staff_invitation(db: Session, code: str, email: str) -> Optional[ClinicInvitation]:
    """A usable staff code for this email, or None. Used before an account
    exists (staff sign-up) and when an existing account joins a clinic."""
    invitation = (
        db.query(ClinicInvitation)
        .filter(
            ClinicInvitation.code_hash == _hash_code(code),
            ClinicInvitation.kind == "STAFF_JOIN",
        )
        .first()
    )
    if invitation is None or _invitation_status(invitation) != "PENDING":
        return None
    if invitation.invitee_email and invitation.invitee_email != (email or "").strip().lower():
        return None
    clinic = db.query(Clinic).filter(Clinic.id == invitation.clinic_id).first()
    if clinic is None or not clinic.is_active:
        return None
    return invitation


def join_clinic_with_invitation(db: Session, user: User, invitation: ClinicInvitation) -> ClinicMembership:
    """Create (or reopen) the user's membership from a staff code, waiting
    for approval. Does not commit."""
    membership = (
        db.query(ClinicMembership)
        .filter(
            ClinicMembership.clinic_id == invitation.clinic_id,
            ClinicMembership.user_id == user.id,
        )
        .first()
    )
    if membership is not None:
        current = membership_status(membership)
        if current == "ACTIVE":
            raise HTTPException(status_code=409, detail="You are already a member of this clinic.")
        if current == "PENDING_APPROVAL":
            raise HTTPException(
                status_code=409, detail="Your request to join this clinic is already waiting for approval."
            )
        if current == "SUSPENDED":
            raise HTTPException(
                status_code=409,
                detail="Your membership of this clinic is suspended. Contact the clinic administrator.",
            )
    else:
        membership = ClinicMembership(
            clinic_id=invitation.clinic_id, user_id=user.id, created_by=invitation.created_by
        )
        db.add(membership)
    now = _now()
    membership.role = P.normalise_title(invitation.title)
    membership.permissions = invitation.permissions
    membership.specialty = invitation.specialty
    membership.status = "PENDING_APPROVAL"
    membership.is_active = False
    membership.invitation_id = invitation.id
    membership.approved_by = None
    membership.approved_at = None
    membership.updated_at = now
    invitation.status = "REDEEMED"
    invitation.responded_by = user.id
    invitation.responded_at = now
    db.flush()
    record_clinical_action(
        db, user, "clinic.member_joined", "clinic_membership", membership.id,
        clinic_id=invitation.clinic_id,
        details={
            "clinic_id": invitation.clinic_id,
            "title": membership.role,
            "invitation_id": invitation.id,
            "membership_status": "PENDING_APPROVAL",
        },
    )
    return membership


@router.post("/staff-invitations/redeem")
def redeem_staff_code(
    payload: StaffRedeemRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """An existing staff account joins another clinic with a staff code.
    The same account is used in every clinic; each membership has its own
    title and permissions."""
    require_professional(current_user)
    throttle_key = ("staff", current_user.id)
    _check_redeem_throttle(throttle_key)
    invitation = find_staff_invitation(db, payload.code, current_user.email)
    if invitation is None:
        _record_redeem_failure(throttle_key)
        raise HTTPException(
            status_code=404,
            detail="This code is not valid or has expired. Check it with the clinic.",
        )
    membership = join_clinic_with_invitation(db, current_user, invitation)
    _commit(db, "Unable to join the clinic.")
    clinic = _get_clinic(db, invitation.clinic_id)
    return {
        "status": "PENDING_APPROVAL",
        "clinic": _serialize_clinic(clinic, membership=membership),
        "message": f"Request sent. {clinic.name} must approve you before you can use it.",
    }


# ---------------------------------------------------------------------------
# Referrals between clinics
# ---------------------------------------------------------------------------


class ClinicReferralRequest(BaseModel):
    person_id: int = Field(ge=1)
    to_clinic_id: int = Field(ge=1)
    reason: str = Field(min_length=3, max_length=2000)
    specialty: Optional[str] = Field(default=None, max_length=100)
    # The referring clinician confirms the patient or guardian agreed to the
    # referral and to the receiving clinic seeing the shared information.
    consent_attested: bool
    # Screenings the receiving clinic may see. Omitted: the latest screening
    # the referrer can see. An empty list shares none. The receiving clinic
    # never gets the full history unless the patient or guardian allows it.
    share_screening_ids: Optional[list[int]] = Field(default=None, max_length=20)


def _serialize_clinic_referral(
    db: Session, ref: ClinicReferral, include_reason: bool = True
) -> dict:
    clinics = dict(
        db.query(Clinic.id, Clinic.name).filter(
            Clinic.id.in_((ref.from_clinic_id, ref.to_clinic_id))
        )
    )
    person = db.query(Person).filter(Person.id == ref.person_id).first()
    return {
        "id": ref.id,
        "person_id": ref.person_id,
        "person_name": person.name if person else None,
        "profile_type": person.type if person else None,
        "age": _age_label(person) if person else None,
        "from_clinic_id": ref.from_clinic_id,
        "from_clinic_name": clinics.get(ref.from_clinic_id),
        "to_clinic_id": ref.to_clinic_id,
        "to_clinic_name": clinics.get(ref.to_clinic_id),
        # The reason is clinical: shown only to staff with records.view in
        # either clinic (and to the patient or guardian, who see their own).
        "reason": ref.reason if include_reason else None,
        "specialty": ref.specialty,
        "status": ref.status,
        "shared_screening_count": len(ref.shared_screening_ids or []),
        "created_at": _iso(ref.created_at),
        "decided_at": _iso(ref.decided_at),
    }


def _can_read_referral_reason(db: Session, user: User, ref: ClinicReferral) -> bool:
    return any(
        has_clinic_permission(db, user, clinic_id, P.RECORDS_VIEW)
        for clinic_id in (ref.from_clinic_id, ref.to_clinic_id)
    )


@router.post("/{clinic_id}/referrals", status_code=status.HTTP_201_CREATED)
def create_clinic_referral(
    clinic_id: int,
    payload: ClinicReferralRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_professional(current_user)
    require_membership(db, current_user, clinic_id, permission=P.REFERRALS_CREATE)
    if not payload.consent_attested:
        raise HTTPException(
            status_code=400,
            detail="Confirm that the patient or guardian agreed to this referral.",
        )
    link = reaching_link_in_clinic(
        db, current_user, payload.person_id, clinic_id, P.REFERRALS_CREATE
    )
    if link is None:
        raise HTTPException(status_code=404, detail="Patient record not found.")
    if payload.to_clinic_id == clinic_id:
        raise HTTPException(status_code=422, detail="Choose a different clinic.")
    target = db.query(Clinic).filter(
        Clinic.id == payload.to_clinic_id, Clinic.is_active.is_(True)
    ).first()
    if not target:
        raise HTTPException(status_code=404, detail="Receiving clinic not found.")
    if person_link_active(db, payload.person_id, payload.to_clinic_id):
        raise HTTPException(
            status_code=409, detail="The patient is already linked to that clinic."
        )
    duplicate = (
        db.query(ClinicReferral)
        .filter(
            ClinicReferral.person_id == payload.person_id,
            ClinicReferral.to_clinic_id == payload.to_clinic_id,
            ClinicReferral.status == "PENDING",
        )
        .first()
    )
    if duplicate:
        raise HTTPException(
            status_code=409, detail="A referral to that clinic is already pending."
        )

    # Only screenings the referrer can see through this clinic may be shared.
    scope = link_scope(db, link)
    visible = [
        s
        for s in db.query(Screening)
        .filter(Screening.person_id == payload.person_id)
        .order_by(Screening.created_at.desc(), Screening.id.desc())
        if scope.allows(s.created_at, s.id)
    ]
    visible_ids = {s.id for s in visible}
    if payload.share_screening_ids is None:
        shared = [visible[0].id] if visible else []
    else:
        shared = sorted(set(payload.share_screening_ids))
        if not set(shared) <= visible_ids:
            raise HTTPException(
                status_code=422,
                detail="You can share only screenings of this patient that you can see.",
            )

    referral = ClinicReferral(
        person_id=payload.person_id,
        from_clinic_id=clinic_id,
        to_clinic_id=payload.to_clinic_id,
        reason=payload.reason.strip(),
        specialty=(payload.specialty or "").strip() or None,
        consent_attested=True,
        created_by=current_user.id,
        shared_screening_ids=shared,
    )
    db.add(referral)
    db.flush()
    record_clinical_action(
        db, current_user, "clinic_referral.created", "clinic_referral", referral.id,
        person_id=payload.person_id,
        clinic_id=clinic_id,
        details={
            "from_clinic_id": clinic_id,
            "to_clinic_id": payload.to_clinic_id,
            "access_scope": "REFERRAL",
        },
    )
    _commit(db, "Unable to create the referral.")
    return _serialize_clinic_referral(db, referral)


@router.get("/referrals/list")
def list_clinic_referrals(
    direction: Literal["incoming", "outgoing"] = "incoming",
    status_filter: Literal["pending", "all"] = Query(default="pending", alias="status"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_professional(current_user)
    wanted = (
        (P.CLINIC_REFERRALS_DECIDE, P.RECORDS_VIEW)
        if direction == "incoming"
        else (P.REFERRALS_CREATE, P.RECORDS_VIEW)
    )
    clinic_ids = [
        m.clinic_id
        for m in active_memberships(db, current_user)
        if membership_permissions(m) & set(wanted)
    ] or [-1]
    column = (
        ClinicReferral.to_clinic_id if direction == "incoming" else ClinicReferral.from_clinic_id
    )
    query = db.query(ClinicReferral).filter(column.in_(clinic_ids))
    if status_filter == "pending":
        query = query.filter(ClinicReferral.status == "PENDING")
    rows = query.order_by(ClinicReferral.created_at.desc()).limit(200).all()
    return {
        "count": len(rows),
        "referrals": [
            _serialize_clinic_referral(
                db, ref, include_reason=_can_read_referral_reason(db, current_user, ref)
            )
            for ref in rows
        ],
    }


def _decide_referral(
    db: Session, current_user: User, referral_id: int, accept: bool
) -> dict:
    require_professional(current_user)
    referral = db.query(ClinicReferral).filter(ClinicReferral.id == referral_id).first()
    if not referral or membership_for(db, current_user, referral.to_clinic_id) is None:
        raise HTTPException(status_code=404, detail="Referral not found.")
    require_membership(
        db, current_user, referral.to_clinic_id, permission=P.CLINIC_REFERRALS_DECIDE
    )
    if referral.status != "PENDING":
        raise HTTPException(status_code=409, detail="This referral has already been decided.")
    referral.status = "ACCEPTED" if accept else "DECLINED"
    referral.decided_by = current_user.id
    referral.decided_at = _now()
    if accept and not person_link_active(db, referral.person_id, referral.to_clinic_id):
        # Referral-scoped: the receiving clinic sees the shared screenings
        # and anything recorded from now on, not the full history.
        _upsert_link(
            db,
            person_id=referral.person_id,
            clinic_id=referral.to_clinic_id,
            source="REFERRAL",
            consent_basis="STAFF_ATTESTED",
            consent_by=referral.created_by,
            created_by=current_user.id,
            access_scope="REFERRAL",
        )
    record_clinical_action(
        db, current_user,
        "clinic_referral.accepted" if accept else "clinic_referral.declined",
        "clinic_referral", referral.id,
        person_id=referral.person_id,
        clinic_id=referral.to_clinic_id,
        details={
            "from_clinic_id": referral.from_clinic_id,
            "to_clinic_id": referral.to_clinic_id,
            "access_scope": "REFERRAL" if accept else None,
        },
    )
    _commit(db, "Unable to record the decision.")
    return _serialize_clinic_referral(
        db, referral, include_reason=_can_read_referral_reason(db, current_user, referral)
    )


@router.post("/referrals/{referral_id}/accept")
def accept_clinic_referral(
    referral_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return _decide_referral(db, current_user, referral_id, accept=True)


@router.post("/referrals/{referral_id}/decline")
def decline_clinic_referral(
    referral_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return _decide_referral(db, current_user, referral_id, accept=False)


# ---------------------------------------------------------------------------
# Clinic audit trail
# ---------------------------------------------------------------------------


@router.get("/{clinic_id}/audit-log")
def clinic_audit_log(
    clinic_id: int,
    limit: int = Query(default=100, ge=1, le=500),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Actions recorded in this clinic's context (audit.view). Entries hold
    action codes and identifiers only, never clinical note text."""
    if current_user.role == "admin":
        _get_clinic(db, clinic_id)
    else:
        require_professional(current_user)
        require_membership(db, current_user, clinic_id, permission=P.AUDIT_VIEW)
    rows = (
        db.query(ClinicalAuditLog)
        .filter(ClinicalAuditLog.clinic_id == clinic_id)
        .order_by(ClinicalAuditLog.created_at.desc(), ClinicalAuditLog.id.desc())
        .limit(limit)
        .all()
    )
    names = _user_names(db, [r.actor_id for r in rows])
    return {"entries": [serialize_audit(r, names.get(r.actor_id)) for r in rows]}


# ---------------------------------------------------------------------------
# Patient and guardian side
# ---------------------------------------------------------------------------


def _require_patient_account(user: User) -> None:
    if user.role not in ("adult", "parent"):
        raise HTTPException(
            status_code=403,
            detail="Only adult and parent or guardian accounts can manage clinic connections.",
        )


def _own_profiles(db: Session, user: User) -> list[Person]:
    profile_type = "adult" if user.role == "adult" else "child"
    return (
        db.query(Person)
        .filter(Person.owner_id == user.id, Person.type == profile_type)
        .order_by(Person.id.asc())
        .all()
    )


def _consent_basis_for(user: User) -> str:
    return "GUARDIAN_ACCEPTED" if user.role == "parent" else "PATIENT_ACCEPTED"


@router.get("/mine/overview")
def my_clinics(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Each of my profiles with its clinics, plus requests waiting for me."""
    _require_patient_account(current_user)
    profiles = _own_profiles(db, current_user)
    ids = [p.id for p in profiles] or [-1]
    link_rows = (
        db.query(PatientClinicLink, Clinic)
        .join(Clinic, Clinic.id == PatientClinicLink.clinic_id)
        .filter(PatientClinicLink.person_id.in_(ids))
        .order_by(PatientClinicLink.created_at.desc())
        .all()
    )
    links_by_person: dict[int, list] = {}
    for link, clinic in link_rows:
        links_by_person.setdefault(link.person_id, []).append(
            {
                "link_id": link.id,
                "clinic_id": clinic.id,
                "clinic_name": clinic.name,
                "clinic_location": clinic.location,
                "status": link.status,
                "source": link.source,
                "access_scope": link.access_scope or "FULL",
                "since": _iso(link.created_at),
                "ended_at": _iso(link.ended_at),
            }
        )
    pending = (
        db.query(ClinicInvitation, Clinic)
        .join(Clinic, Clinic.id == ClinicInvitation.clinic_id)
        .filter(
            ClinicInvitation.invitee_user_id == current_user.id,
            ClinicInvitation.status == "PENDING",
        )
        .order_by(ClinicInvitation.created_at.desc())
        .all()
    )
    referrals = (
        db.query(ClinicReferral)
        .filter(ClinicReferral.person_id.in_(ids))
        .order_by(ClinicReferral.created_at.desc())
        .limit(50)
        .all()
    )
    return {
        "profiles": [
            {
                **serialize_person(p),
                "guardian_verification": guardian_verification(db, p),
                "clinics": links_by_person.get(p.id, []),
            }
            for p in profiles
        ],
        "requests": [
            {
                "id": inv.id,
                "clinic_name": clinic.name,
                "clinic_location": clinic.location,
                "profile_type": inv.profile_type,
                "expires_at": _iso(inv.expires_at),
            }
            for inv, clinic in pending
            if _invitation_status(inv) == "PENDING"
        ],
        "referrals": [
            {
                key: value
                for key, value in _serialize_clinic_referral(db, ref).items()
                if key not in ("reason",)
            }
            for ref in referrals
        ],
    }


class RedeemRequest(BaseModel):
    code: str = Field(min_length=6, max_length=20)
    # For a connection code: which of my profiles to connect. Adults may omit it.
    person_id: Optional[int] = Field(default=None, ge=1)
    consent: bool


class RespondRequest(BaseModel):
    person_id: Optional[int] = Field(default=None, ge=1)
    consent: bool


def _choose_own_profile(
    db: Session, user: User, person_id: Optional[int], profile_type: Optional[str]
) -> Person:
    profiles = _own_profiles(db, user)
    if person_id is None:
        if user.role == "parent":
            raise HTTPException(status_code=422, detail="Choose which child to connect.")
        if not profiles:
            raise HTTPException(
                status_code=409, detail="Complete your profile before connecting to a clinic."
            )
        person = profiles[0]
    else:
        person = next((p for p in profiles if p.id == person_id), None)
        if person is None:
            raise HTTPException(status_code=404, detail="Profile not found.")
    if profile_type and person.type != profile_type:
        raise HTTPException(
            status_code=422,
            detail="This invitation is for a different type of profile.",
        )
    return person


def _connect(
    db: Session, user: User, invitation: ClinicInvitation, person: Person
) -> dict:
    clinic = _get_clinic(db, invitation.clinic_id)
    if not clinic.is_active:
        raise HTTPException(status_code=409, detail="This clinic is not currently active.")
    basis = _consent_basis_for(user)
    link = _upsert_link(
        db,
        person_id=person.id,
        clinic_id=clinic.id,
        source="INVITATION",
        consent_basis=basis,
        consent_by=user.id,
        created_by=invitation.created_by,
    )
    invitation.status = "ACCEPTED"
    invitation.person_id = person.id
    invitation.responded_at = _now()
    invitation.responded_by = user.id
    record_clinical_action(
        db, user, "clinic_link.consented", "patient_clinic_link", link.id,
        person_id=person.id,
        details={"clinic_id": clinic.id, "source": "INVITATION", "consent_basis": basis},
    )
    _commit(db, "Unable to connect to the clinic.")
    return {
        "status": "CONNECTED",
        "clinic_name": clinic.name,
        "person_id": person.id,
        "person_name": person.name,
    }


def _claim(db: Session, user: User, invitation: ClinicInvitation) -> dict:
    person = db.query(Person).filter(Person.id == invitation.person_id).first()
    if person is None:
        raise HTTPException(status_code=404, detail="This code is not valid.")
    expected_role = "adult" if person.type == "adult" else "parent"
    if user.role != expected_role:
        raise HTTPException(
            status_code=409,
            detail=(
                "This code is for a child's profile. Sign in with a parent or guardian account."
                if person.type == "child"
                else "This code is for an adult's own profile. Sign in with an adult account."
            ),
        )
    if person.type == "adult" and _own_profiles(db, user):
        raise HTTPException(
            status_code=409,
            detail=(
                "Your account already has a profile. Ask the clinic for a "
                "connection code instead, so your existing records are linked."
            ),
        )
    previous_owner = db.query(User).filter(User.id == person.owner_id).first()
    if previous_owner is None or not _is_placeholder(previous_owner):
        raise HTTPException(status_code=409, detail="This profile has already been claimed.")

    person.owner_id = user.id
    baseline = dict(person.baseline or {})
    now_iso = _now().isoformat()
    baseline["consent_recorded_at"] = now_iso
    if person.type == "child":
        baseline["guardian_declared_at"] = now_iso
    person.baseline = baseline

    basis = _consent_basis_for(user)
    link = (
        db.query(PatientClinicLink)
        .filter(
            PatientClinicLink.person_id == person.id,
            PatientClinicLink.clinic_id == invitation.clinic_id,
        )
        .first()
    )
    if link is not None and link.status == "ACTIVE":
        link.consent_basis = basis
        link.consent_recorded_at = _now()
        link.consent_recorded_by = user.id
    invitation.status = "ACCEPTED"
    invitation.responded_at = _now()
    invitation.responded_by = user.id
    record_clinical_action(
        db, user, "profile.claimed", "person", person.id,
        person_id=person.id,
        details={"clinic_id": invitation.clinic_id, "consent_basis": basis},
    )
    _commit(db, "Unable to claim the profile.")
    clinic = _get_clinic(db, invitation.clinic_id)
    return {
        "status": "CLAIMED",
        "clinic_name": clinic.name,
        "person_id": person.id,
        "person_name": person.name,
    }


@router.post("/invitations/redeem")
def redeem_code(
    payload: RedeemRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_patient_account(current_user)
    if not payload.consent:
        raise HTTPException(
            status_code=400,
            detail="Confirm that you agree to share this profile with the clinic.",
        )
    _check_redeem_throttle(current_user.id)
    invitation = (
        db.query(ClinicInvitation)
        .filter(ClinicInvitation.code_hash == _hash_code(payload.code))
        .first()
    )
    valid = (
        invitation is not None
        and invitation.kind in ("CLAIM_PROFILE", "CONNECT")
        and _invitation_status(invitation) == "PENDING"
        and invitation.invitee_user_id in (None, current_user.id)
    )
    if not valid:
        _record_redeem_failure(current_user.id)
        raise HTTPException(
            status_code=404,
            detail="This code is not valid or has expired. Check it with your clinic.",
        )
    if invitation.kind == "CLAIM_PROFILE":
        return _claim(db, current_user, invitation)
    person = _choose_own_profile(
        db, current_user, payload.person_id, invitation.profile_type
    )
    return _connect(db, current_user, invitation, person)


def _addressed_invitation(db: Session, user: User, invitation_id: int) -> ClinicInvitation:
    invitation = (
        db.query(ClinicInvitation)
        .filter(
            ClinicInvitation.id == invitation_id,
            ClinicInvitation.invitee_user_id == user.id,
            ClinicInvitation.kind == "CONNECT",
        )
        .first()
    )
    if not invitation or _invitation_status(invitation) != "PENDING":
        raise HTTPException(status_code=404, detail="Request not found or no longer pending.")
    return invitation


@router.post("/invitations/{invitation_id}/accept")
def accept_request(
    invitation_id: int,
    payload: RespondRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_patient_account(current_user)
    if not payload.consent:
        raise HTTPException(
            status_code=400,
            detail="Confirm that you agree to share this profile with the clinic.",
        )
    invitation = _addressed_invitation(db, current_user, invitation_id)
    person = _choose_own_profile(
        db, current_user, payload.person_id, invitation.profile_type
    )
    return _connect(db, current_user, invitation, person)


@router.post("/invitations/{invitation_id}/decline")
def decline_request(
    invitation_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_patient_account(current_user)
    invitation = _addressed_invitation(db, current_user, invitation_id)
    invitation.status = "DECLINED"
    invitation.responded_at = _now()
    invitation.responded_by = current_user.id
    _commit(db, "Unable to decline the request.")
    return {"status": "DECLINED"}


@router.post("/links/{link_id}/end")
def end_my_link(
    link_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """A patient or guardian withdraws a clinic's access to a profile."""
    _require_patient_account(current_user)
    link = db.query(PatientClinicLink).filter(PatientClinicLink.id == link_id).first()
    person = (
        db.query(Person).filter(Person.id == link.person_id).first() if link else None
    )
    if not link or not person or person.owner_id != current_user.id:
        raise HTTPException(status_code=404, detail="Clinic connection not found.")
    if link.status != "ACTIVE":
        raise HTTPException(status_code=409, detail="This connection has already ended.")
    link.status = "ENDED"
    link.ended_at = _now()
    link.ended_by = current_user.id
    record_clinical_action(
        db, current_user, "clinic_link.ended", "patient_clinic_link", link.id,
        person_id=person.id, details={"clinic_id": link.clinic_id},
    )
    _commit(db, "Unable to end the clinic connection.")
    return {"status": "ENDED"}


class FullAccessRequest(BaseModel):
    consent: bool


@router.post("/links/{link_id}/full-access")
def allow_full_history(
    link_id: int,
    payload: FullAccessRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """A patient or guardian lets a clinic that received a referral see the
    profile's full history, not only what was shared with the referral."""
    _require_patient_account(current_user)
    if not payload.consent:
        raise HTTPException(
            status_code=400,
            detail="Confirm that you agree to share the full history with this clinic.",
        )
    link = db.query(PatientClinicLink).filter(PatientClinicLink.id == link_id).first()
    person = (
        db.query(Person).filter(Person.id == link.person_id).first() if link else None
    )
    if not link or not person or person.owner_id != current_user.id:
        raise HTTPException(status_code=404, detail="Clinic connection not found.")
    if link.status != "ACTIVE":
        raise HTTPException(status_code=409, detail="This connection has ended.")
    if (link.access_scope or "FULL") == "FULL":
        raise HTTPException(status_code=409, detail="This clinic can already see the full history.")
    link.access_scope = "FULL"
    link.scope_changed_at = _now()
    link.scope_changed_by = current_user.id
    link.consent_basis = _consent_basis_for(current_user)
    link.consent_recorded_at = _now()
    link.consent_recorded_by = current_user.id
    record_clinical_action(
        db, current_user, "clinic_link.scope_changed", "patient_clinic_link", link.id,
        person_id=person.id,
        clinic_id=link.clinic_id,
        details={"clinic_id": link.clinic_id, "access_scope": "FULL"},
    )
    _commit(db, "Unable to update the clinic connection.")
    return {"status": link.status, "access_scope": "FULL"}
