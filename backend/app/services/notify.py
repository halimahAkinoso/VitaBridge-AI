"""
Workflow-automation outbox (n8n).

Design rules:
- Every business event gets a deterministic `event_key`, so the same event
  can be enqueued many times and is stored (and sent) once.
- Patient-facing events are recorded only if the recipient opted in; others
  are kept as SKIPPED_NO_CONSENT for traceability.
- The outbound payload contains identifiers and an event type only. No
  names, answers, notes, risk labels or other health information ever leave
  the backend. n8n should send a generic "open the app" message.
- Delivery is OFF unless NOTIFICATIONS_DELIVERY_ENABLED=true and an
  N8N_WEBHOOK_URL plus N8N_WEBHOOK_SECRET are configured.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
from datetime import datetime, timezone
from typing import Optional

import httpx
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.models import NotificationEvent, NotificationPreference

logger = logging.getLogger(__name__)

MAX_ATTEMPTS = 3
SIGNATURE_HEADER = "X-VitaBridge-Signature"

# event_type -> which preference must be on for a patient recipient.
PATIENT_EVENT_CONSENT = {
    "review.recorded": "review_updates_opt_in",
    "referral.status_changed": "review_updates_opt_in",
    "followup.reminder": "reminders_opt_in",
}
# Events addressed to the clinician pool, not to a patient.
CLINICIAN_EVENTS = {"screening.submitted"}
KNOWN_EVENTS = set(PATIENT_EVENT_CONSENT) | CLINICIAN_EVENTS


def delivery_enabled() -> bool:
    return (
        os.getenv("NOTIFICATIONS_DELIVERY_ENABLED", "false").lower() == "true"
        and bool(os.getenv("N8N_WEBHOOK_URL"))
        and bool(os.getenv("N8N_WEBHOOK_SECRET"))
    )


def sign(body: bytes, secret: str) -> str:
    return "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


def verify_signature(body: bytes, header_value: str, secret: str) -> bool:
    """For n8n (or tests) to confirm a payload came from VitaBridge."""
    return hmac.compare_digest(sign(body, secret), header_value or "")


def _has_consent(db: Session, user_id: int, preference: str) -> bool:
    row = (
        db.query(NotificationPreference)
        .filter(NotificationPreference.user_id == user_id)
        .first()
    )
    return bool(row and getattr(row, preference))


def enqueue_event(
    db: Session,
    event_type: str,
    entity_type: str,
    entity_id: object,
    recipient_user_id: Optional[int] = None,
    key_suffix: str = "",
) -> Optional[NotificationEvent]:
    """
    Add an outbox row to the caller's transaction (caller commits).
    Returns None if the same event already exists.
    """
    if event_type not in KNOWN_EVENTS:
        raise ValueError(f"Unknown notification event type: {event_type}")

    event_key = f"{event_type}:{entity_type}:{entity_id}"
    if key_suffix:
        event_key += f":{key_suffix}"
    event_key = event_key[:120]

    if db.query(NotificationEvent.id).filter(
        NotificationEvent.event_key == event_key
    ).first():
        return None

    status = "PENDING"
    recipient_group = None
    if event_type in CLINICIAN_EVENTS:
        recipient_group = "clinicians"
    else:
        preference = PATIENT_EVENT_CONSENT[event_type]
        if recipient_user_id is None or not _has_consent(
            db, recipient_user_id, preference
        ):
            status = "SKIPPED_NO_CONSENT"

    if status == "PENDING" and not delivery_enabled():
        status = "DELIVERY_DISABLED"

    row = NotificationEvent(
        event_key=event_key,
        event_type=event_type,
        recipient_user_id=recipient_user_id,
        recipient_group=recipient_group,
        entity_type=entity_type,
        entity_id=str(entity_id),
        status=status,
    )
    # A savepoint keeps a duplicate-key race from rolling back the caller's
    # own work.
    try:
        with db.begin_nested():
            db.add(row)
    except IntegrityError:
        return None
    return row


def outbound_payload(event: NotificationEvent) -> dict:
    """Exactly what leaves the backend. Identifiers and type only."""
    return {
        "event_id": event.event_key,
        "event_type": event.event_type,
        "recipient_user_id": event.recipient_user_id,
        "recipient_group": event.recipient_group,
        "entity_type": event.entity_type,
        "entity_ref": event.entity_id,
        "occurred_at": event.created_at.isoformat() if event.created_at else None,
        "message_policy": "generic_open_app_only",
    }


def _deliver(event: NotificationEvent) -> None:
    url = os.environ["N8N_WEBHOOK_URL"]
    secret = os.environ["N8N_WEBHOOK_SECRET"]
    body = json.dumps(outbound_payload(event), sort_keys=True).encode()
    response = httpx.post(
        url,
        content=body,
        headers={
            "Content-Type": "application/json",
            SIGNATURE_HEADER: sign(body, secret),
            "X-VitaBridge-Event-Id": event.event_key,
        },
        timeout=5.0,
    )
    response.raise_for_status()


def dispatch_pending(db: Session, limit: int = 50) -> dict:
    """Try to send PENDING and retryable FAILED events. Safe to call often."""
    if not delivery_enabled():
        return {"sent": 0, "failed": 0, "skipped": "delivery_disabled"}

    events = (
        db.query(NotificationEvent)
        .filter(
            NotificationEvent.status.in_(("PENDING", "FAILED")),
            NotificationEvent.attempts < MAX_ATTEMPTS,
        )
        .order_by(NotificationEvent.id.asc())
        .limit(limit)
        .all()
    )
    sent = failed = 0
    for event in events:
        event.attempts += 1
        try:
            _deliver(event)
            event.status = "SENT"
            event.sent_at = datetime.now(timezone.utc)
            event.last_error = None
            sent += 1
        except Exception as exc:  # network, timeout, non-2xx
            event.status = "FAILED"
            # Record the error class only; response bodies could echo data.
            event.last_error = type(exc).__name__[:255]
            failed += 1
            logger.warning(
                "n8n delivery failed event=%s attempt=%s error=%s",
                event.event_key,
                event.attempts,
                type(exc).__name__,
            )
        db.commit()
    return {"sent": sent, "failed": failed}


def dispatch_in_background() -> None:
    """BackgroundTasks entry point: uses its own session."""
    if not delivery_enabled():
        return
    db = SessionLocal()
    try:
        dispatch_pending(db)
    except Exception:
        logger.exception("Background notification dispatch failed")
    finally:
        db.close()
