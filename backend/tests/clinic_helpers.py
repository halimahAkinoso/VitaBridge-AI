"""Test helper: give a clinician access to patients through a shared clinic.

Since multi-clinic access was introduced, a professional only sees patients
linked to one of their clinics, so tests that exercise clinician workflows
set that relationship up explicitly.
"""

from uuid import uuid4

from app.core.database import SessionLocal
from app.core.security import decode_token
from app.models import Clinic, ClinicMembership, PatientClinicLink


def grant_clinic_access(doctor_token: str, *person_ids: int, role: str = "CLINICIAN") -> int:
    doctor_id = int(decode_token(doctor_token)["sub"])
    db = SessionLocal()
    try:
        clinic = Clinic(name=f"Synthetic Clinic {uuid4().hex[:6]}")
        db.add(clinic)
        db.flush()
        db.add(ClinicMembership(clinic_id=clinic.id, user_id=doctor_id, role=role))
        for person_id in person_ids:
            db.add(
                PatientClinicLink(
                    person_id=person_id,
                    clinic_id=clinic.id,
                    source="CLINICIAN_REGISTRATION",
                    consent_basis="STAFF_ATTESTED",
                )
            )
        db.commit()
        return clinic.id
    finally:
        db.close()
