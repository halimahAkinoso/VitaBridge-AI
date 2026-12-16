"""One-off backfill for databases created before multi-clinic access.

Before this change every clinician could see every patient. Afterwards a
clinician sees only patients linked to one of their clinics, so an existing
database shows empty queues until relationships exist.

This script puts every existing patient profile that has no clinic link, and
every active healthcare professional, into one named clinic. Links are marked
LEGACY_BACKFILL so they can be told apart from consented links and reviewed.

Use it only for demo or test databases, or after your governance lead agrees
that existing patients may be assigned this way.

    python -m scripts.link_existing_records_to_clinic --clinic "Demo Clinic"          # preview
    python -m scripts.link_existing_records_to_clinic --clinic "Demo Clinic" --apply  # write
"""

import argparse

from app.core.database import Base, SessionLocal, engine
from app.models import Clinic, ClinicMembership, PatientClinicLink, Person, User


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--clinic", required=True, help="Clinic name to create or reuse")
    parser.add_argument("--apply", action="store_true", help="Write changes (default: preview)")
    args = parser.parse_args()

    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        clinic = db.query(Clinic).filter(Clinic.name == args.clinic).first()
        linked = {pid for (pid,) in db.query(PatientClinicLink.person_id).distinct()}
        persons = [p for p in db.query(Person).all() if p.id not in linked]
        doctors = (
            db.query(User).filter(User.role == "doctor", User.is_active.is_(True)).all()
        )
        print(f"Clinic: {args.clinic} ({'exists' if clinic else 'will be created'})")
        print(f"Patient profiles without a clinic link: {len(persons)}")
        print(f"Active healthcare professionals: {len(doctors)}")
        if not args.apply:
            print("Preview only. Re-run with --apply to write these changes.")
            return

        if clinic is None:
            clinic = Clinic(name=args.clinic)
            db.add(clinic)
            db.flush()
        existing_members = {
            uid
            for (uid,) in db.query(ClinicMembership.user_id).filter(
                ClinicMembership.clinic_id == clinic.id
            )
        }
        for doctor in doctors:
            if doctor.id not in existing_members:
                db.add(ClinicMembership(clinic_id=clinic.id, user_id=doctor.id, role="CLINICIAN"))
        for person in persons:
            db.add(
                PatientClinicLink(
                    person_id=person.id,
                    clinic_id=clinic.id,
                    source="LEGACY_BACKFILL",
                    consent_basis="LEGACY_BACKFILL",
                )
            )
        db.commit()
        print("Done. Make at least one member a CLINIC_ADMIN from the admin screen.")
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    main()
