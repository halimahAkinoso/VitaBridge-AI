"""Accountability trail for professional and administrative actions."""
from __future__ import annotations

from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models import ClinicalAuditLog, User

# Keys allowed in `details`. Anything else is dropped so free-text notes or
# other health content can never leak into the audit table by accident.
ALLOWED_DETAIL_KEYS = {
    "decision",
    "risk",
    "previous_status",
    "new_status",
    "referral_id",
    "referral_specialty",
    "screening_kind",
    "created_role",
    "legacy_endpoint",
    "category",
    "clinic_id",
    "from_clinic_id",
    "to_clinic_id",
    "source",
    "consent_basis",
    "invitation_kind",
    "membership_role",
    "verification_method",
    "profile_type",
    "title",
    "permissions_added",
    "permissions_removed",
    "membership_status",
    "access_scope",
    "delivery_channel",
    "invitation_id",
}


def record_clinical_action(
    db: Session,
    actor: User,
    action: str,
    entity_type: str,
    entity_id: Any,
    person_id: Optional[int] = None,
    details: Optional[dict[str, Any]] = None,
    clinic_id: Optional[int] = None,
) -> ClinicalAuditLog:
    """
    Add an audit row to the current transaction. The caller commits, so the
    audit entry and the action it describes succeed or fail together.
    """
    if clinic_id is None:
        clinic_id = (details or {}).get("clinic_id")
    if clinic_id is None:
        from app.services.access import current_clinic_context

        context = current_clinic_context()
        clinic_id = context if context and context > 0 else None
    safe_details = {
        key: value
        for key, value in (details or {}).items()
        if key in ALLOWED_DETAIL_KEYS and value is not None
    }
    row = ClinicalAuditLog(
        actor_id=actor.id,
        actor_role=actor.role,
        action=action,
        entity_type=entity_type,
        entity_id=None if entity_id is None else str(entity_id),
        person_id=person_id,
        clinic_id=clinic_id,
        details=safe_details,
    )
    db.add(row)
    return row


def serialize_audit(row: ClinicalAuditLog, actor_name: Optional[str]) -> dict:
    return {
        "id": row.id,
        "actor_id": row.actor_id,
        "actor_name": actor_name,
        "actor_role": row.actor_role,
        "action": row.action,
        "entity_type": row.entity_type,
        "entity_id": row.entity_id,
        "person_id": row.person_id,
        "clinic_id": row.clinic_id,
        "details": row.details or {},
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }
