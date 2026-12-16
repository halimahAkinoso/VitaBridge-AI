
import re
import threading
import time
from collections import defaultdict, deque
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError

from app.core.database import get_db
from app.core.security import (
    create_token,
    hash_password,
    needs_password_rehash,
    verify_password,
)
from app.models import User
from app.routers.users import get_current_user
from app.services.clinical_audit import record_clinical_action

router = APIRouter()


# --------------------------------------------------
# REQUEST SCHEMAS
# --------------------------------------------------

def check_new_password(value: str) -> str:
    """Policy for newly chosen passwords (existing passwords are unaffected)."""
    if not re.search(r"[A-Za-z]", value) or not re.search(r"[^A-Za-z]", value):
        raise ValueError(
            "Password must include at least one letter and at least one "
            "number or symbol."
        )
    return value


class RegisterRequest(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)
    role: Literal["adult", "parent"] = "adult"

    _password_policy = field_validator("password")(check_new_password)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class DoctorCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)

    _password_policy = field_validator("password")(check_new_password)


# --------------------------------------------------
# LOGIN THROTTLING
# In-memory, per process: limits password guessing on a single instance.
# A multi-instance deployment needs a shared store (e.g. Redis) instead.
# --------------------------------------------------

LOGIN_MAX_FAILURES = 8
LOGIN_WINDOW_SECONDS = 15 * 60
_failures: dict[str, deque] = defaultdict(deque)
_failures_lock = threading.Lock()


def _throttle_key(email: str, request: Request) -> str:
    client = request.client.host if request.client else "unknown"
    return f"{email}|{client}"


def _recent_failures(key: str) -> int:
    cutoff = time.monotonic() - LOGIN_WINDOW_SECONDS
    with _failures_lock:
        attempts = _failures[key]
        while attempts and attempts[0] < cutoff:
            attempts.popleft()
        return len(attempts)


def _record_failure(key: str) -> None:
    with _failures_lock:
        _failures[key].append(time.monotonic())


def _clear_failures(key: str) -> None:
    with _failures_lock:
        _failures.pop(key, None)


# --------------------------------------------------
# RESPONSE HELPER
# --------------------------------------------------

def user_response(user: User):
    return {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "role": user.role,
    }


# --------------------------------------------------
# PUBLIC REGISTRATION
# Adult and parent accounts only.
# --------------------------------------------------

@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(
    payload: RegisterRequest,
    db: Session = Depends(get_db),
):
    email = str(payload.email).lower().strip()

    existing_user = (
        db.query(User)
        .filter(User.email == email)
        .first()
    )

    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists. Please sign in.",
        )

    user = User(
        name=payload.name.strip(),
        email=email,
        role=payload.role,
        password_hash=hash_password(payload.password),
        language="en",
    )

    try:
        db.add(user)
        db.commit()
        db.refresh(user)

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    token = create_token({
        "sub": str(user.id),
        "email": user.email,
        "role": user.role,
    })

    return {
        "message": "Account created successfully.",
        "token": token,
        "user": user_response(user),
    }


# --------------------------------------------------
# STAFF SIGN-UP WITH A CLINIC INVITATION CODE
# A new staff member creates their account with the code a clinic gave
# them in person. The membership waits for approval by someone in the
# clinic who manages staff. Someone who already has an account signs in
# and enters the code instead (POST /api/clinics/staff-invitations/redeem),
# so nobody needs a second account to work in another clinic.
# --------------------------------------------------

class StaffRegisterRequest(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)
    invitation_code: str = Field(min_length=6, max_length=20)

    _password_policy = field_validator("password")(check_new_password)


@router.post("/register-staff", status_code=status.HTTP_201_CREATED)
def register_staff(
    payload: StaffRegisterRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    # Imported here: the clinics router imports from the users router.
    from app.routers.clinics import (
        _check_redeem_throttle,
        _record_redeem_failure,
        _serialize_clinic,
        find_staff_invitation,
        join_clinic_with_invitation,
    )

    email = str(payload.email).lower().strip()
    throttle_key = ("staff-signup", request.client.host if request.client else "unknown")
    _check_redeem_throttle(throttle_key)
    invitation = find_staff_invitation(db, payload.invitation_code, email)
    if invitation is None:
        _record_redeem_failure(throttle_key)
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This code is not valid or has expired. Check it with the clinic.",
        )
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "An account with this email already exists. Sign in and enter "
                "the code under Clinics to join this clinic."
            ),
        )
    user = User(
        name=payload.name.strip(),
        email=email,
        role="staff",
        password_hash=hash_password(payload.password),
        language="en",
    )
    try:
        db.add(user)
        db.flush()
        membership = join_clinic_with_invitation(db, user, invitation)
        db.commit()
        db.refresh(user)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )
    from app.models import Clinic

    clinic = db.query(Clinic).filter(Clinic.id == invitation.clinic_id).first()
    token = create_token({"sub": str(user.id), "email": user.email, "role": user.role})
    return {
        "message": (
            f"Account created. {clinic.name} must approve you before you can "
            "use the clinic."
        ),
        "token": token,
        "user": user_response(user),
        "clinic": _serialize_clinic(clinic, membership=membership),
    }


# --------------------------------------------------
# ADMINISTRATOR: CREATE DOCTOR ACCOUNT
# --------------------------------------------------

@router.post(
    "/admin/create-doctor",
    status_code=status.HTTP_201_CREATED,
)
def create_doctor(
    payload: DoctorCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # Only administrators may create doctor accounts.
    if current_user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only authorised administrators can create doctor accounts.",
        )

    email = str(payload.email).lower().strip()

    existing_user = (
        db.query(User)
        .filter(User.email == email)
        .first()
    )

    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    doctor = User(
        name=payload.name.strip(),
        email=email,
        role="doctor",
        password_hash=hash_password(payload.password),
        language="en",
        is_active=True,
    )

    try:
        db.add(doctor)
        db.flush()
        record_clinical_action(
            db,
            current_user,
            "account.created",
            "user",
            doctor.id,
            details={"created_role": "doctor"},
        )
        db.commit()
        db.refresh(doctor)

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    return {
        "message": "Doctor account created successfully.",
        "user": user_response(doctor),
    }


# --------------------------------------------------
# LOGIN
# --------------------------------------------------

@router.post("/login")
def login(
    payload: LoginRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    email = str(payload.email).lower().strip()
    throttle_key = _throttle_key(email, request)
    if _recent_failures(throttle_key) >= LOGIN_MAX_FAILURES:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                "Too many unsuccessful sign-in attempts. Please wait "
                "15 minutes and try again."
            ),
        )

    user = (
        db.query(User)
        .filter(User.email == email)
        .first()
    )

    if not user or not user.password_hash:
        _record_failure(throttle_key)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    if not verify_password(payload.password, user.password_hash):
        _record_failure(throttle_key)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been deactivated. Contact your administrator.",
        )

    _clear_failures(throttle_key)

    if needs_password_rehash(user.password_hash):
        user.password_hash = hash_password(payload.password)
        db.commit()

    token = create_token({
        "sub": str(user.id),
        "email": user.email,
        "role": user.role,
    })

    return {
        "message": "Login successful.",
        "token": token,
        "user": user_response(user),
    }


# --------------------------------------------------
# AUTHENTICATED SESSION
# --------------------------------------------------

@router.get("/me")
def auth_me(
    current_user: User = Depends(get_current_user),
):
    return user_response(current_user)
