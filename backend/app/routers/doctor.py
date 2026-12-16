
from datetime import date
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models import (
    AdultClinicalReview,
    ClinicalAuditLog,
    Person,
    Referral,
    Screening,
    User,
)
from app.routers.users import get_current_user
from app.services import permissions as P
from app.services.access import (
    accessible_person_ids,
    memberships_with,
    record_scope,
    require_person_access,
    require_professional,
    visible_screenings_clause,
)
from app.services.clinical_audit import record_clinical_action, serialize_audit


router = APIRouter()


# ============================================================
# PRACTITIONER AUTHENTICATION
# ============================================================

def require_practitioner(
    current_user: User = Depends(get_current_user),
):
    """
    Only authenticated doctors and administrators
    can access practitioner endpoints.
    """

    if current_user.role not in ("doctor", "admin"):
        raise HTTPException(
            status_code=403,
            detail="Practitioner access required.",
        )

    return current_user


def require_clinical_access(
    current_user: User = Depends(get_current_user),
):
    """Clinic staff accounts; each endpoint then checks clinic permissions."""
    return require_professional(current_user)


def require_records_role(db: Session, user: User) -> None:
    """Clinical overviews need records.view in at least one active clinic."""
    if not memberships_with(db, user, P.RECORDS_VIEW):
        raise HTTPException(
            status_code=403,
            detail="Your clinic role does not include access to clinical records.",
        )


# ============================================================
# HELPER FUNCTIONS
# ============================================================

def calculate_age(dob):
    if not dob:
        return None

    try:
        birth_date = date.fromisoformat(str(dob)[:10])
        today = date.today()

        years = today.year - birth_date.year

        if (today.month, today.day) < (
            birth_date.month,
            birth_date.day,
        ):
            years -= 1

        return max(years, 0)

    except (ValueError, TypeError):
        return None


def serialize_screening(record: Screening, person: Person):
    return {
        "id": record.id,
        "person_id": person.id,
        "person_name": person.name,
        "age": calculate_age(person.dob),
        "type": person.type,
        "kind": record.kind,
        "visit_no": record.visit_no,
        "risk": record.risk,
        "status": record.status,
        "clinician_reviewed": record.clinician_reviewed,
        "next_action": record.next_action,
        "created_at": (
            record.created_at.isoformat()
            if record.created_at else None
        ),
    }


# ============================================================
# PRACTITIONER DASHBOARD
# GET /api/doctor/dashboard
# ============================================================

@router.get("/dashboard")
def dashboard(
    db: Session = Depends(get_db),
    practitioner: User = Depends(require_clinical_access),
):
    require_records_role(db, practitioner)
    ids = accessible_person_ids(db, practitioner)
    # Referral-scoped links only expose shared and newer screenings.
    in_scope = visible_screenings_clause(db, practitioner)

    total_patients = db.query(Person).filter(Person.id.in_(ids)).count()

    total_screenings = db.query(Screening).filter(in_scope).count()

    pending_reviews = (
        db.query(Screening)
        .filter(in_scope, Screening.clinician_reviewed.is_(False))
        .count()
    )

    completed_reviews = (
        db.query(Screening)
        .filter(in_scope, Screening.clinician_reviewed.is_(True))
        .count()
    )

    open_referrals = (
        db.query(Referral)
        .filter(Referral.person_id.in_(ids), Referral.status == "OPEN")
        .count()
    )

    active_referrals = (
        db.query(Referral)
        .filter(
            Referral.person_id.in_(ids),
            Referral.status.in_(("OPEN", "SCHEDULED", "IN_PROGRESS")),
        )
        .count()
    )

    adult_items = _adult_queue_items(db, ids, practitioner)
    adult_pending = sum(1 for item in adult_items if item["pending_review"])

    follow_up_cases = (
        db.query(Screening)
        .filter(
            in_scope,
            Screening.risk.in_(("FOLLOW_UP_RECOMMENDED", "URGENT_REVIEW")),
        )
        .count()
    ) + (
        db.query(AdultClinicalReview)
        .filter(
            AdultClinicalReview.person_id.in_(ids),
            AdultClinicalReview.decision.in_(("FOLLOW_UP", "ACT", "WATCH")),
        )
        .count()
    )

    activity_rows = (
        db.query(ClinicalAuditLog, User.name)
        .join(User, ClinicalAuditLog.actor_id == User.id)
        .filter(ClinicalAuditLog.person_id.in_(ids))
        .order_by(ClinicalAuditLog.created_at.desc())
        .limit(10)
        .all()
    )

    recent_records = (
        db.query(Screening, Person)
        .join(Person, Screening.person_id == Person.id)
        .filter(in_scope)
        .order_by(Screening.created_at.desc())
        .limit(20)
        .all()
    )

    pending_records = (
        db.query(Screening, Person)
        .join(Person, Screening.person_id == Person.id)
        .filter(in_scope, Screening.clinician_reviewed.is_(False))
        .order_by(Screening.created_at.asc())
        .limit(20)
        .all()
    )

    return {
        "doctor": practitioner.name,
        "stats": {
            "total_patients": total_patients,
            "total_screenings": total_screenings,
            "needs_action": pending_reviews + adult_pending,
            "child_pending": pending_reviews,
            "adult_pending": adult_pending,
            "completed_reviews": completed_reviews,
            "open_referrals": open_referrals,
            "active_referrals": active_referrals,
            "follow_up_cases": follow_up_cases,
        },
        "recent_activity": [
            serialize_audit(row, name) for row, name in activity_rows
        ],
        "priority": [
            serialize_screening(record, person)
            for record, person in pending_records
        ],
        "all_patients": [
            serialize_screening(record, person)
            for record, person in recent_records
        ],
    }


# ============================================================
# INDIVIDUAL SCREENING DETAILS
# GET /api/doctor/screening/{screening_id}
# ============================================================

@router.get("/screening/{screening_id}")
def get_screening_detail(
    screening_id: int,
    db: Session = Depends(get_db),
    practitioner: User = Depends(require_clinical_access),
):
    result = (
        db.query(Screening, Person)
        .join(Person, Screening.person_id == Person.id)
        .filter(Screening.id == screening_id)
        .first()
    )

    if not result:
        raise HTTPException(
            status_code=404,
            detail="Screening record not found.",
        )

    record, person = result
    clinic_id = require_person_access(db, practitioner, person.id)
    scope = record_scope(db, practitioner, person.id)
    if scope is None or not scope.allows(record.created_at, record.id):
        # Referral-scoped access does not include this older record.
        raise HTTPException(status_code=404, detail="Screening record not found.")

    # Reading a patient record is an auditable access.
    record_clinical_action(
        db,
        practitioner,
        "record.viewed",
        "screening",
        record.id,
        person_id=person.id,
        details={
            "screening_kind": record.kind,
            "access_scope": "FULL" if scope.full else "REFERRAL",
        },
        clinic_id=clinic_id,
    )
    db.commit()

    previous = [
        item
        for item in (
            db.query(Screening)
            .filter(Screening.person_id == person.id, Screening.id != record.id)
            .order_by(Screening.created_at.desc())
            .limit(50)
            .all()
        )
        if scope.allows(item.created_at, item.id)
    ][:10]
    referrals = [
        item
        for item in (
            db.query(Referral)
            .filter(Referral.person_id == person.id)
            .order_by(Referral.created_at.desc())
            .all()
        )
        if scope.allows(item.created_at)
    ]

    return {
        "id": record.id,
        "access_scope": "FULL" if scope.full else "REFERRAL",
        "history": [
            {
                "id": item.id,
                "kind": item.kind,
                "age_months": item.visit_no,
                "status": item.status,
                "risk": item.risk,
                "clinician_reviewed": item.clinician_reviewed,
                "created_at": item.created_at.isoformat() if item.created_at else None,
            }
            for item in previous
        ],
        "referrals": [
            {
                "id": item.id,
                "specialty": item.specialty,
                "status": item.status,
                "created_at": item.created_at.isoformat() if item.created_at else None,
            }
            for item in referrals
        ],
        "person": {
            "id": person.id,
            "name": person.name,
            "date_of_birth": person.dob,
            "sex": person.sex,
            "type": person.type,
        },
        "screening": {
            "kind": record.kind,
            "visit_no": record.visit_no,
            "risk": record.risk,
            "status": record.status,
            "scores": record.scores or {},
            "raw_answers": record.raw_answers or {},
            "ai_summary": record.ai_summary,
            "next_action": record.next_action,
            "clinician_reviewed": record.clinician_reviewed,
            "created_at": (
                record.created_at.isoformat()
                if record.created_at else None
            ),
        },
    }


# ============================================================
# PRACTITIONER REVIEW REQUEST
# ============================================================

class ReviewRequest(BaseModel):
    decision: str = Field(
        min_length=2,
        max_length=50,
    )

    note: str = Field(
        min_length=1,
        max_length=180,
    )


# ============================================================
# SAVE PRACTITIONER REVIEW
# POST /api/doctor/review/{screening_id}
# ============================================================

@router.post("/review/{screening_id}", deprecated=True)
def review(
    screening_id: int,
    payload: ReviewRequest,
    db: Session = Depends(get_db),
    practitioner: User = Depends(require_clinical_access),
):
    record = (
        db.query(Screening)
        .filter(Screening.id == screening_id)
        .first()
    )

    if not record:
        raise HTTPException(
            status_code=404,
            detail="Screening record not found.",
        )

    clinic_id = require_person_access(db, practitioner, record.person_id, P.REVIEWS_DECIDE)
    scope = record_scope(db, practitioner, record.person_id)
    if scope is None or not scope.allows(record.created_at, record.id):
        raise HTTPException(status_code=404, detail="Screening record not found.")

    if record.clinician_reviewed:
        raise HTTPException(
            status_code=409,
            detail="This screening has already been reviewed.",
        )

    # The current model has no dedicated review-decision
    # or review-notes columns. Store a short interim
    # summary in the existing next_action field.
    record.clinician_reviewed = True
    record.status = "REVIEWED"
    record.next_action = (
        f"{payload.decision.strip()}: {payload.note.strip()}"
    )[:255]

    try:
        record_clinical_action(
            db,
            practitioner,
            "child_review.recorded",
            "screening",
            record.id,
            person_id=record.person_id,
            details={
                "decision": payload.decision.strip()[:50],
                "legacy_endpoint": True,
            },
            clinic_id=clinic_id,
        )
        db.commit()
        db.refresh(record)

    except Exception:
        db.rollback()

        raise HTTPException(
            status_code=500,
            detail="Unable to save practitioner review.",
        )

    return {
        "screening_id": record.id,
        "clinician_reviewed": record.clinician_reviewed,
        "decision": payload.decision,
        "message": "Practitioner review recorded successfully.",
        "reviewed_by": practitioner.name,
    }


# ============================================================
# REFERRAL REQUEST
# ============================================================

class ReferralRequest(BaseModel):
    specialty: str = Field(
        min_length=2,
        max_length=100,
    )

    reason: str = Field(
        min_length=3,
        max_length=2000,
    )


# ============================================================
# CREATE REFERRAL
# POST /api/doctor/referral/{person_id}
# ============================================================

@router.post("/referral/{person_id}")
def referral(
    person_id: int,
    payload: ReferralRequest,
    db: Session = Depends(get_db),
    practitioner: User = Depends(require_clinical_access),
):
    clinic_id = require_person_access(db, practitioner, person_id, P.REFERRALS_CREATE)
    person = (
        db.query(Person)
        .filter(Person.id == person_id)
        .first()
    )

    if not person:
        raise HTTPException(
            status_code=404,
            detail="Patient profile not found.",
        )

    new_referral = Referral(
        person_id=person_id,
        specialty=payload.specialty.strip(),
        reason=payload.reason.strip(),
        status="OPEN",
    )

    try:
        db.add(new_referral)
        db.flush()
        record_clinical_action(
            db,
            practitioner,
            "referral.created",
            "referral",
            new_referral.id,
            person_id=person_id,
            details={"referral_specialty": new_referral.specialty},
            clinic_id=clinic_id,
        )
        db.commit()
        db.refresh(new_referral)

    except Exception:
        db.rollback()

        raise HTTPException(
            status_code=500,
            detail="Unable to create referral.",
        )

    return {
        "id": new_referral.id,
        "person_id": person_id,
        "specialty": new_referral.specialty,
        "reason": new_referral.reason,
        "status": new_referral.status,
        "message": "Referral created successfully.",
    }


# ============================================================
# UNIFIED REVIEW QUEUE (search + filter)
# GET /api/doctor/review-queue
# ============================================================

def _adult_queue_items(db: Session, person_ids, user: Optional[User] = None) -> list[dict]:
    """One item per adult with saved assessments, pending if newer than review.

    `person_ids` is the caller's accessible-patients sub-query.
    """
    from app.routers.screening import _latest_assessment_time

    people = (
        db.query(Person)
        .filter(Person.type == "adult", Person.id.in_(person_ids))
        .all()
    )
    latest_reviews = {}
    for review in (
        db.query(AdultClinicalReview)
        .filter(AdultClinicalReview.person_id.in_(person_ids))
        .order_by(AdultClinicalReview.created_at.asc())
        .all()
    ):
        latest_reviews[review.person_id] = review

    items = []
    for person in people:
        baseline = person.baseline or {}
        if not (
            baseline.get("adult_health_assessment")
            or baseline.get("adult_hearing_vision")
        ):
            continue
        latest = _latest_assessment_time(baseline)
        review = latest_reviews.get(person.id)
        if review is not None and user is not None:
            scope = record_scope(db, user, person.id)
            if scope is not None and not scope.allows(review.created_at):
                review = None  # earlier review from outside this referral
        review_time = (
            review.created_at.isoformat() if review and review.created_at else ""
        )
        pending = review is None or latest > review_time
        items.append(
            {
                "category": "adult",
                "queue_id": f"adult-{person.id}",
                "screening_id": None,
                "person_id": person.id,
                "person_name": person.name,
                "age": calculate_age(person.dob),
                "title": "Adult brain health self-report",
                "submitted_at": latest or None,
                "pending_review": pending,
                "status": "PENDING_REVIEW" if pending else "REVIEWED",
                "decision": review.decision if review else None,
            }
        )
    return items


@router.get("/review-queue")
def review_queue(
    category: Literal["all", "child", "adult"] = "all",
    status: Literal["all", "pending", "reviewed"] = "pending",
    q: Optional[str] = Query(default=None, max_length=100),
    sort: Literal["oldest", "newest"] = "oldest",
    db: Session = Depends(get_db),
    practitioner: User = Depends(require_clinical_access),
):
    items: list[dict] = []
    require_records_role(db, practitioner)
    ids = accessible_person_ids(db, practitioner)

    if category in ("all", "child"):
        rows = (
            db.query(Screening, Person)
            .join(Person, Screening.person_id == Person.id)
            .filter(
                Screening.kind == "CHILD_DEVELOPMENT",
                Screening.person_id.in_(ids),
                visible_screenings_clause(db, practitioner),
            )
            .all()
        )
        for record, person in rows:
            items.append(
                {
                    "category": "child",
                    "queue_id": f"child-{record.id}",
                    "screening_id": record.id,
                    "person_id": person.id,
                    "person_name": person.name,
                    "age_months": record.visit_no,
                    "title": "Child development observation",
                    "submitted_at": (
                        record.created_at.isoformat() if record.created_at else None
                    ),
                    "pending_review": not record.clinician_reviewed,
                    "status": record.status,
                    "decision": None,
                }
            )

    if category in ("all", "adult"):
        items.extend(_adult_queue_items(db, ids, practitioner))

    if status == "pending":
        items = [item for item in items if item["pending_review"]]
    elif status == "reviewed":
        items = [item for item in items if not item["pending_review"]]

    if q and q.strip():
        needle = q.strip().lower()
        items = [
            item
            for item in items
            if needle in (item["person_name"] or "").lower()
            or needle == str(item["person_id"])
        ]

    items.sort(
        key=lambda item: item["submitted_at"] or "",
        reverse=(sort == "newest"),
    )

    return {
        "count": len(items),
        "items": items,
        "filters": {"category": category, "status": status, "q": q, "sort": sort},
    }


# ============================================================
# AUDIT TRAIL (administrators)
# GET /api/doctor/audit-log
# ============================================================

@router.get("/audit-log")
def audit_log(
    limit: int = Query(default=50, ge=1, le=500),
    person_id: Optional[int] = None,
    db: Session = Depends(get_db),
    practitioner: User = Depends(require_practitioner),
):
    if practitioner.role != "admin":
        raise HTTPException(
            status_code=403,
            detail="Only administrators can view the full audit trail.",
        )
    query = db.query(ClinicalAuditLog, User.name).join(
        User, ClinicalAuditLog.actor_id == User.id
    )
    if person_id is not None:
        query = query.filter(ClinicalAuditLog.person_id == person_id)
    rows = query.order_by(ClinicalAuditLog.created_at.desc()).limit(limit).all()
    return {
        "count": len(rows),
        "entries": [serialize_audit(row, name) for row, name in rows],
    }
