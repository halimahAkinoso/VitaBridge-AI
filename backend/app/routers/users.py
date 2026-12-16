
from datetime import date, datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import or_
from sqlalchemy.orm import Session
from jose import JWTError

from app.core.database import get_db
from app.core.dates import age_in_months, parse_dob
from app.core.security import decode_token
from app.models import Clinic, GuardianVerification, PatientClinicLink, Person, User

router = APIRouter()
bearer_scheme = HTTPBearer(auto_error=False)


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    if not credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )

    try:
        payload = decode_token(credentials.credentials)
        user_id = int(payload.get("sub"))
    except (JWTError, ValueError, TypeError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
        )

    user = db.query(User).filter(User.id == user_id).first()

    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account not found or inactive.",
        )

    return user


class ProfileRequest(BaseModel):
    profile_type: Literal["adult", "child"]
    name: str = Field(min_length=2, max_length=150)
    date_of_birth: str = Field(min_length=8, max_length=20)
    sex: Literal["Male", "Female"]
    phone: str = Field(min_length=7, max_length=20)
    consent: bool

    # Adult fields
    health_history: Optional[str] = None
    caregiver_name: Optional[str] = None

    # Child fields
    guardian_name: Optional[str] = None
    relationship: Optional[str] = None
    # Which child to update when a guardian has several; omitted means the
    # first child (or create one if none exists).
    child_id: Optional[int] = Field(default=None, ge=1)


def serialize_person(person: Person):
    baseline = person.baseline or {}

    return {
        "id": person.id,
        "name": person.name,
        "date_of_birth": person.dob,
        "sex": person.sex,
        "profile_type": person.type,
        "phone": baseline.get("phone"),
        "health_history": baseline.get("health_history"),
        "caregiver_name": baseline.get("caregiver_name"),
        "guardian_name": baseline.get("guardian_name"),
        "relationship": baseline.get("relationship"),
        "created_at": person.created_at.isoformat() if person.created_at else None,
    }


def guardian_verification(db: Session, person: Person) -> Optional[dict]:
    """The child's guardian relationship, self-declared or clinic-verified.

    VERIFIED_BY_CLINIC means named clinic staff recorded that they checked
    the guardian's identity and relationship in person. VitaBridge does not
    check identity documents itself. Staff notes are not included here.
    """
    if person.type != "child":
        return None
    baseline = person.baseline or {}
    declared = {
        "guardian_name": baseline.get("guardian_name"),
        "relationship": baseline.get("relationship"),
        "declared_at": baseline.get("guardian_declared_at") or baseline.get("consent_recorded_at"),
    }
    row = (
        db.query(GuardianVerification, Clinic.name, User.name)
        .join(Clinic, Clinic.id == GuardianVerification.clinic_id)
        .join(User, User.id == GuardianVerification.verified_by)
        .filter(
            GuardianVerification.child_person_id == person.id,
            GuardianVerification.guardian_user_id == person.owner_id,
            or_(GuardianVerification.status.is_(None), GuardianVerification.status == "VERIFIED"),
        )
        .order_by(GuardianVerification.verified_at.desc())
        .first()
    )
    if not row:
        return {"status": "SELF_DECLARED", "self_declared": declared}
    verification, clinic_name, staff_name = row
    return {
        "status": "VERIFIED_BY_CLINIC",
        "self_declared": declared,
        "verification_id": verification.id,
        "clinic_id": verification.clinic_id,
        "clinic_name": clinic_name,
        "guardian_name": verification.guardian_name,
        "relationship": verification.relationship,
        "method": verification.method,
        "verified_by_name": staff_name,
        "verified_at": verification.verified_at.isoformat(),
    }


def serialize_child(db: Session, person: Person) -> dict:
    active_clinics = (
        db.query(PatientClinicLink.id)
        .filter(
            PatientClinicLink.person_id == person.id,
            PatientClinicLink.status == "ACTIVE",
        )
        .count()
    )
    return {
        **serialize_person(person),
        "guardian_verification": guardian_verification(db, person),
        "active_clinic_count": active_clinics,
    }


def owned_children(db: Session, user: User) -> list[Person]:
    return (
        db.query(Person)
        .filter(Person.owner_id == user.id, Person.type == "child")
        .order_by(Person.id.asc())
        .all()
    )


@router.get("/me")
def me(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile_type = "adult" if current_user.role == "adult" else "child"

    person = (
        db.query(Person)
        .filter(
            Person.owner_id == current_user.id,
            Person.type == profile_type,
        )
        .order_by(Person.id.asc())
        .first()
    )

    result = {
        "id": current_user.id,
        "name": current_user.name,
        "email": current_user.email,
        "role": current_user.role,
        "language": current_user.language or "en",
        "profile_complete": person is not None,
        "profile": serialize_person(person) if person else None,
    }
    if current_user.role == "parent":
        result["children"] = [
            serialize_child(db, child) for child in owned_children(db, current_user)
        ]
    return result


@router.get("/children")
def list_children(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role != "parent":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only parent or guardian accounts have child profiles.",
        )
    children = owned_children(db, current_user)
    return {
        "count": len(children),
        "children": [serialize_child(db, child) for child in children],
    }


@router.get("/profile")
def get_profile(
    child_id: Optional[int] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile_type = "adult" if current_user.role == "adult" else "child"

    query = db.query(Person).filter(
        Person.owner_id == current_user.id,
        Person.type == profile_type,
    )
    if child_id is not None and profile_type == "child":
        query = query.filter(Person.id == child_id)
    person = query.order_by(Person.id.asc()).first()

    if not person:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Profile has not been completed.",
        )

    return serialize_person(person)


def _validated_profile_fields(
    payload: ProfileRequest, current_user: User
) -> tuple[str, date, dict]:
    expected_type = "adult" if current_user.role == "adult" else "child"

    if payload.profile_type != expected_type:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This profile type does not match your account pathway.",
        )

    if not payload.consent:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Consent is required before saving this profile.",
        )

    if payload.profile_type == "child":
        if not payload.guardian_name or not payload.relationship:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Guardian name and relationship are required.",
            )

    dob = parse_dob(payload.date_of_birth)
    if dob is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Enter the date of birth as YYYY-MM-DD or DD/MM/YYYY.",
        )
    if dob > date.today():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Date of birth cannot be in the future.",
        )
    if payload.profile_type == "child" and age_in_months(dob) > 72:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                "The child development pathway is for children up to "
                "6 years (72 months)."
            ),
        )

    profile_fields = {
        "phone": payload.phone.strip(),
        "health_history": payload.health_history,
        "caregiver_name": payload.caregiver_name,
        "guardian_name": payload.guardian_name,
        "relationship": payload.relationship,
        "consent_recorded_at": datetime.now(timezone.utc).isoformat(),
    }
    if expected_type == "child":
        # The account holder declares they are the parent or legal guardian.
        # A clinic can later record that it verified this in person.
        profile_fields["guardian_declared_at"] = profile_fields["consent_recorded_at"]
    return expected_type, dob, profile_fields


def _commit_profile(db: Session, person: Person, message: str) -> dict:
    try:
        db.commit()
        db.refresh(person)
    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to save profile. Please try again.",
        )
    return {
        "message": message,
        "profile_complete": True,
        "profile": serialize_person(person),
    }


def _new_person(current_user: User, payload: ProfileRequest, expected_type, dob, fields):
    return Person(
        owner_id=current_user.id,
        name=payload.name.strip(),
        dob=dob.isoformat(),
        sex=payload.sex,
        type=expected_type,
        language=current_user.language or "en",
        baseline=fields,
    )


@router.post("/profile")
def save_profile(
    payload: ProfileRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    expected_type, dob, profile_fields = _validated_profile_fields(
        payload, current_user
    )

    query = db.query(Person).filter(
        Person.owner_id == current_user.id,
        Person.type == expected_type,
    )
    if payload.child_id is not None and expected_type == "child":
        query = query.filter(Person.id == payload.child_id)
    person = query.order_by(Person.id.asc()).first()

    if payload.child_id is not None and person is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Child profile not found.",
        )

    if person:
        person.name = payload.name.strip()
        person.dob = dob.isoformat()
        person.sex = payload.sex
        # Merge: `baseline` also holds saved assessments and their history,
        # which a profile edit must never erase.
        person.baseline = {**(person.baseline or {}), **profile_fields}
    else:
        person = _new_person(current_user, payload, expected_type, dob, profile_fields)
        db.add(person)

    return _commit_profile(db, person, "Profile saved successfully.")


MAX_CHILDREN_PER_GUARDIAN = 10


@router.post("/children", status_code=status.HTTP_201_CREATED)
def add_child(
    payload: ProfileRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Add another child profile to a parent or guardian account."""
    if current_user.role != "parent":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only parent or guardian accounts can add child profiles.",
        )
    expected_type, dob, profile_fields = _validated_profile_fields(
        payload, current_user
    )
    if len(owned_children(db, current_user)) >= MAX_CHILDREN_PER_GUARDIAN:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This account has reached the limit of child profiles.",
        )
    person = _new_person(current_user, payload, expected_type, dob, profile_fields)
    db.add(person)
    return _commit_profile(db, person, "Child profile added.")
