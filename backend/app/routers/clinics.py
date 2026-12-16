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
    ClinicInvitation,
    ClinicMembership,
    ClinicReferral,
    GuardianVerification,
    PatientClinicLink,
    Person,
    User,
)
from app.routers.users import get_current_user, guardian_verification, serialize_person
from app.services.access import (
    CLINIC_ADMIN,
    CLINICIAN,
    MEMBERSHIP_ROLES,
    active_memberships,
    membership_for,
    person_link_active,
    require_membership,
    require_professional,
)
from app.services.clinical_audit import record_clinical_action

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
_REDEEM_FAILURES: dict[int, deque] = defaultdict(deque)
_REDEEM_WINDOW = 15 * 60
_REDEEM_LIMIT = 10


def _check_redeem_throttle(user_id: int) -> None:
    window = _REDEEM_FAILURES[user_id]
    cutoff = time.monotonic() - _REDEEM_WINDOW
    while window and window[0] < cutoff:
        window.popleft()
    if len(window) >= _REDEEM_LIMIT:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many incorrect codes. Try again in 15 minutes.",
        )


def _record_redeem_failure(user_id: int) -> None:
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


def _serialize_clinic(clinic: Clinic, role: Optional[str] = None) -> dict:
    data = {
        "id": clinic.id,
        "name": clinic.name,
        "location": clinic.location,
        "is_active": clinic.is_active,
    }
    if role:
        data["my_role"] = role
    return data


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


class MemberRequest(BaseModel):
    email: EmailStr
    role: Literal["CLINICIAN", "CLINIC_ADMIN"] = CLINICIAN


class MemberUpdateRequest(BaseModel):
    role: Optional[Literal["CLINICIAN", "CLINIC_ADMIN"]] = None
    is_active: Optional[bool] = None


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


@router.get("")
def list_clinics(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Admins: every clinic. Professionals: the clinics they belong to."""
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
    memberships = active_memberships(db, current_user)
    clinics = {
        c.id: c
        for c in db.query(Clinic).filter(
            Clinic.id.in_([m.clinic_id for m in memberships] or [-1])
        )
    }
    return {
        "clinics": [
            _serialize_clinic(clinics[m.clinic_id], m.role)
            for m in memberships
            if m.clinic_id in clinics
        ]
    }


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
    return {
        "members": [
            {
                "user_id": user.id,
                "name": user.name,
                "email": user.email,
                "role": membership.role,
                "is_active": membership.is_active and user.is_active,
            }
            for membership, user in rows
        ]
    }


@router.post("/{clinic_id}/members", status_code=status.HTTP_201_CREATED)
def add_member(
    clinic_id: int,
    payload: MemberRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_clinic_manager(db, current_user, clinic_id)
    user = (
        db.query(User)
        .filter(User.email == payload.email.strip().lower())
        .first()
    )
    if not user or user.role != "doctor" or not user.is_active:
        raise HTTPException(
            status_code=422,
            detail=(
                "No active healthcare professional account uses this email. "
                "A platform administrator must create the account first."
            ),
        )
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
    membership.role = payload.role
    membership.is_active = True
    db.flush()
    record_clinical_action(
        db, current_user, "clinic.member_added", "clinic_membership", membership.id,
        details={"clinic_id": clinic_id, "membership_role": payload.role},
    )
    _commit(db, "Unable to add the member.")
    return {"user_id": user.id, "name": user.name, "role": membership.role}


@router.patch("/{clinic_id}/members/{user_id}")
def update_member(
    clinic_id: int,
    user_id: int,
    payload: MemberUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_clinic_manager(db, current_user, clinic_id)
    membership = (
        db.query(ClinicMembership)
        .filter(
            ClinicMembership.clinic_id == clinic_id,
            ClinicMembership.user_id == user_id,
        )
        .first()
    )
    if not membership:
        raise HTTPException(status_code=404, detail="Member not found.")
    new_role = payload.role or membership.role
    new_active = membership.is_active if payload.is_active is None else payload.is_active
    losing_admin = membership.role == CLINIC_ADMIN and (
        new_role != CLINIC_ADMIN or not new_active
    )
    if losing_admin:
        other_admins = (
            db.query(ClinicMembership)
            .filter(
                ClinicMembership.clinic_id == clinic_id,
                ClinicMembership.role == CLINIC_ADMIN,
                ClinicMembership.is_active.is_(True),
                ClinicMembership.user_id != user_id,
            )
            .count()
        )
        if other_admins == 0 and current_user.role != "admin":
            raise HTTPException(
                status_code=409,
                detail="A clinic needs at least one clinic administrator.",
            )
    membership.role = new_role
    membership.is_active = new_active
    record_clinical_action(
        db, current_user,
        "clinic.member_updated" if new_active else "clinic.member_removed",
        "clinic_membership", membership.id,
        details={"clinic_id": clinic_id, "membership_role": new_role},
    )
    _commit(db, "Unable to update the member.")
    return {"user_id": user_id, "role": membership.role, "is_active": membership.is_active}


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


@router.get("/{clinic_id}/patients")
def clinic_patients(
    clinic_id: int,
    q: Optional[str] = Query(default=None, max_length=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_professional(current_user)
    require_membership(db, current_user, clinic_id)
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
                "claimed": _is_claimed(db, person),
                "guardian_verification": guardian_verification(db, person),
            }
        )
    return {"count": len(patients), "patients": patients}


def _create_claim_invitation(
    db: Session, clinic_id: int, person: Person, created_by: int
) -> tuple[ClinicInvitation, str]:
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
        created_by=created_by,
        expires_at=_now() + timedelta(days=CLAIM_CODE_DAYS),
    )
    db.add(invitation)
    db.flush()
    return invitation, code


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
    membership = require_membership(db, current_user, clinic_id)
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

    source = (
        "CLINIC_REGISTRATION" if membership.role == CLINIC_ADMIN else "CLINICIAN_REGISTRATION"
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
    invitation, code = _create_claim_invitation(db, clinic_id, person, current_user.id)
    record_clinical_action(
        db, current_user, "patient.registered", "person", person.id,
        person_id=person.id,
        details={
            "clinic_id": clinic_id,
            "source": source,
            "consent_basis": "STAFF_ATTESTED",
            "profile_type": person.type,
        },
    )
    _commit(db, "Unable to register the patient.")
    return {
        "person_id": person.id,
        "name": person.name,
        "profile_type": person.type,
        "claim_code": code,
        "claim_code_expires_at": _iso(invitation.expires_at),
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
    require_membership(db, current_user, clinic_id)
    if not person_link_active(db, person_id, clinic_id):
        raise HTTPException(status_code=404, detail="Patient record not found.")
    person = db.query(Person).filter(Person.id == person_id).first()
    if _is_claimed(db, person):
        raise HTTPException(
            status_code=409,
            detail="This profile already belongs to a patient or guardian account.",
        )
    invitation, code = _create_claim_invitation(db, clinic_id, person, current_user.id)
    record_clinical_action(
        db, current_user, "invitation.created", "clinic_invitation", invitation.id,
        person_id=person.id,
        details={"clinic_id": clinic_id, "invitation_kind": "CLAIM_PROFILE"},
    )
    _commit(db, "Unable to create a new code.")
    return {"claim_code": code, "claim_code_expires_at": _iso(invitation.expires_at)}


@router.post("/{clinic_id}/patients/{person_id}/end")
def clinic_end_link(
    clinic_id: int,
    person_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """A clinic administrator discharges a patient from the clinic."""
    require_professional(current_user)
    require_membership(db, current_user, clinic_id, manage=True)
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


class GuardianVerificationRequest(BaseModel):
    method: Literal["IN_PERSON_ID_CHECK", "DOCUMENT_REVIEW"]
    # Staff confirm they checked the guardian's identity and their
    # relationship to the child.
    confirmed: bool


@router.post("/{clinic_id}/patients/{person_id}/guardian-verification")
def verify_guardian(
    clinic_id: int,
    person_id: int,
    payload: GuardianVerificationRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_professional(current_user)
    require_membership(db, current_user, clinic_id)
    if not payload.confirmed:
        raise HTTPException(
            status_code=400,
            detail="Confirm that you checked the guardian's identity and relationship.",
        )
    if not person_link_active(db, person_id, clinic_id):
        raise HTTPException(status_code=404, detail="Patient record not found.")
    person = db.query(Person).filter(Person.id == person_id).first()
    if person.type != "child":
        raise HTTPException(status_code=422, detail="Guardian verification applies to child profiles.")
    if not _is_claimed(db, person):
        raise HTTPException(
            status_code=409,
            detail="The guardian must claim the child's profile before it can be verified.",
        )
    verification = GuardianVerification(
        child_person_id=person.id,
        guardian_user_id=person.owner_id,
        clinic_id=clinic_id,
        method=payload.method,
        verified_by=current_user.id,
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


# ---------------------------------------------------------------------------
# Connection invitations (clinic side)
# ---------------------------------------------------------------------------


class InvitationRequest(BaseModel):
    profile_type: Literal["adult", "child"]
    # Optional: also show the request in this account's app.
    email: Optional[EmailStr] = None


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
    require_professional(current_user)
    require_membership(db, current_user, clinic_id)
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
    code = _new_code()
    invitation = ClinicInvitation(
        code_hash=_hash_code(code),
        kind="CONNECT",
        clinic_id=clinic_id,
        profile_type=payload.profile_type,
        invitee_user_id=invitee_id,
        created_by=current_user.id,
        expires_at=_now() + timedelta(days=CONNECT_CODE_DAYS),
    )
    db.add(invitation)
    db.flush()
    record_clinical_action(
        db, current_user, "invitation.created", "clinic_invitation", invitation.id,
        details={
            "clinic_id": clinic_id,
            "invitation_kind": "CONNECT",
            "profile_type": payload.profile_type,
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


def _invitation_status(invitation: ClinicInvitation) -> str:
    if invitation.status == "PENDING" and _aware(invitation.expires_at) < _now():
        return "EXPIRED"
    return invitation.status


@router.get("/{clinic_id}/invitations")
def list_invitations(
    clinic_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_professional(current_user)
    require_membership(db, current_user, clinic_id)
    rows = (
        db.query(ClinicInvitation)
        .filter(ClinicInvitation.clinic_id == clinic_id)
        .order_by(ClinicInvitation.created_at.desc())
        .limit(100)
        .all()
    )
    names = dict(
        db.query(Person.id, Person.name).filter(
            Person.id.in_({r.person_id for r in rows if r.person_id} or {-1})
        )
    )
    return {
        "invitations": [
            {
                "id": inv.id,
                "kind": inv.kind,
                "profile_type": inv.profile_type,
                "person_name": names.get(inv.person_id),
                "addressed": inv.invitee_user_id is not None,
                "status": _invitation_status(inv),
                "created_at": _iso(inv.created_at),
                "expires_at": _iso(inv.expires_at),
            }
            for inv in rows
        ]
    }


@router.post("/{clinic_id}/invitations/{invitation_id}/revoke")
def revoke_invitation(
    clinic_id: int,
    invitation_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_professional(current_user)
    require_membership(db, current_user, clinic_id)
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


# ---------------------------------------------------------------------------
# Referrals between clinics
# ---------------------------------------------------------------------------


class ClinicReferralRequest(BaseModel):
    person_id: int = Field(ge=1)
    to_clinic_id: int = Field(ge=1)
    reason: str = Field(min_length=3, max_length=2000)
    specialty: Optional[str] = Field(default=None, max_length=100)
    # The referring clinician confirms the patient or guardian agreed to the
    # referral and to the receiving clinic seeing their record.
    consent_attested: bool


def _serialize_clinic_referral(db: Session, ref: ClinicReferral) -> dict:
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
        "reason": ref.reason,
        "specialty": ref.specialty,
        "status": ref.status,
        "created_at": _iso(ref.created_at),
        "decided_at": _iso(ref.decided_at),
    }


@router.post("/{clinic_id}/referrals", status_code=status.HTTP_201_CREATED)
def create_clinic_referral(
    clinic_id: int,
    payload: ClinicReferralRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_professional(current_user)
    require_membership(db, current_user, clinic_id)
    if not payload.consent_attested:
        raise HTTPException(
            status_code=400,
            detail="Confirm that the patient or guardian agreed to this referral.",
        )
    if not person_link_active(db, payload.person_id, clinic_id):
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
    referral = ClinicReferral(
        person_id=payload.person_id,
        from_clinic_id=clinic_id,
        to_clinic_id=payload.to_clinic_id,
        reason=payload.reason.strip(),
        specialty=(payload.specialty or "").strip() or None,
        consent_attested=True,
        created_by=current_user.id,
    )
    db.add(referral)
    db.flush()
    record_clinical_action(
        db, current_user, "clinic_referral.created", "clinic_referral", referral.id,
        person_id=payload.person_id,
        details={"from_clinic_id": clinic_id, "to_clinic_id": payload.to_clinic_id},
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
    clinic_ids = [m.clinic_id for m in active_memberships(db, current_user)] or [-1]
    column = (
        ClinicReferral.to_clinic_id if direction == "incoming" else ClinicReferral.from_clinic_id
    )
    query = db.query(ClinicReferral).filter(column.in_(clinic_ids))
    if status_filter == "pending":
        query = query.filter(ClinicReferral.status == "PENDING")
    rows = query.order_by(ClinicReferral.created_at.desc()).limit(200).all()
    return {
        "count": len(rows),
        "referrals": [_serialize_clinic_referral(db, ref) for ref in rows],
    }


def _decide_referral(
    db: Session, current_user: User, referral_id: int, accept: bool
) -> dict:
    require_professional(current_user)
    referral = db.query(ClinicReferral).filter(ClinicReferral.id == referral_id).first()
    if not referral or membership_for(db, current_user, referral.to_clinic_id) is None:
        raise HTTPException(status_code=404, detail="Referral not found.")
    if referral.status != "PENDING":
        raise HTTPException(status_code=409, detail="This referral has already been decided.")
    referral.status = "ACCEPTED" if accept else "DECLINED"
    referral.decided_by = current_user.id
    referral.decided_at = _now()
    if accept:
        _upsert_link(
            db,
            person_id=referral.person_id,
            clinic_id=referral.to_clinic_id,
            source="REFERRAL",
            consent_basis="STAFF_ATTESTED",
            consent_by=referral.created_by,
            created_by=current_user.id,
        )
    record_clinical_action(
        db, current_user,
        "clinic_referral.accepted" if accept else "clinic_referral.declined",
        "clinic_referral", referral.id,
        person_id=referral.person_id,
        details={
            "from_clinic_id": referral.from_clinic_id,
            "to_clinic_id": referral.to_clinic_id,
        },
    )
    _commit(db, "Unable to record the decision.")
    return _serialize_clinic_referral(db, referral)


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
