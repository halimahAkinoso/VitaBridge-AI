"""Clinic-scoped access to patient records.

Rule: a healthcare professional (role "doctor") may read or act on a patient
profile only while that profile has an ACTIVE link to a clinic in which the
professional holds an active membership. Platform administrators manage
clinics and staff; they do not get record access by virtue of their role.

A record outside the caller's scope is reported as "not found" so that the
API does not reveal whether it exists.
"""

from __future__ import annotations

from typing import Optional

from fastapi import HTTPException
from sqlalchemy.orm import Query, Session

from app.models import (
    Clinic,
    ClinicMembership,
    PatientClinicLink,
    Person,
    User,
)

CLINICIAN = "CLINICIAN"
CLINIC_ADMIN = "CLINIC_ADMIN"
MEMBERSHIP_ROLES = (CLINICIAN, CLINIC_ADMIN)


def require_professional(user: User) -> User:
    if user.role != "doctor":
        raise HTTPException(
            status_code=403,
            detail="Authorised healthcare professional access is required.",
        )
    return user


def active_memberships(db: Session, user: User) -> list[ClinicMembership]:
    if user.role != "doctor":
        return []
    return (
        db.query(ClinicMembership)
        .join(Clinic, Clinic.id == ClinicMembership.clinic_id)
        .filter(
            ClinicMembership.user_id == user.id,
            ClinicMembership.is_active.is_(True),
            Clinic.is_active.is_(True),
        )
        .all()
    )


def clinic_ids_for(db: Session, user: User) -> list[int]:
    return [membership.clinic_id for membership in active_memberships(db, user)]


def membership_for(
    db: Session, user: User, clinic_id: int
) -> Optional[ClinicMembership]:
    for membership in active_memberships(db, user):
        if membership.clinic_id == clinic_id:
            return membership
    return None


def require_membership(
    db: Session, user: User, clinic_id: int, *, manage: bool = False
) -> ClinicMembership:
    membership = membership_for(db, user, clinic_id)
    if membership is None:
        raise HTTPException(status_code=404, detail="Clinic not found.")
    if manage and membership.role != CLINIC_ADMIN:
        raise HTTPException(
            status_code=403,
            detail="Only a clinic administrator can manage this clinic.",
        )
    return membership


def accessible_person_ids(db: Session, user: User) -> Query:
    """Sub-query of person ids the user may access as a professional."""
    clinic_ids = clinic_ids_for(db, user) or [-1]
    return (
        db.query(PatientClinicLink.person_id)
        .filter(
            PatientClinicLink.status == "ACTIVE",
            PatientClinicLink.clinic_id.in_(clinic_ids),
        )
        .distinct()
    )


def can_access_person(db: Session, user: User, person_id: int) -> bool:
    if user.role != "doctor":
        return False
    clinic_ids = clinic_ids_for(db, user)
    if not clinic_ids:
        return False
    return (
        db.query(PatientClinicLink.id)
        .filter(
            PatientClinicLink.person_id == person_id,
            PatientClinicLink.status == "ACTIVE",
            PatientClinicLink.clinic_id.in_(clinic_ids),
        )
        .first()
        is not None
    )


def require_person_access(db: Session, user: User, person_id: int) -> None:
    require_professional(user)
    if not can_access_person(db, user, person_id):
        raise HTTPException(status_code=404, detail="Patient record not found.")


def scope_persons(query: Query, db: Session, user: User) -> Query:
    """Restrict a query that includes Person to the user's accessible patients."""
    return query.filter(Person.id.in_(accessible_person_ids(db, user)))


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
