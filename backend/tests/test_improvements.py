"""
Tests for the December 2026 improvements, plus the five end-to-end journeys
from the development brief, exercised through the public API.
All data is synthetic.
"""
import json
from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.core.database import SessionLocal
from app.core.security import hash_password
from app.main import app
from app.models import (
    ClinicalAuditLog,
    NotificationEvent,
    NuraFeedback,
    Person,
    User,
)
from app.services import notify, nura_llm
from clinic_helpers import grant_clinic_access

client = TestClient(app)
PASSWORD = "Synthetic-Password-123"


# ------------------------------------------------------------------ helpers

def unique_email(prefix: str) -> str:
    return f"{prefix}.{uuid4().hex[:10]}@example.com"


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def register(role: str, name: str = "Synthetic User") -> tuple[dict, str]:
    email = unique_email(role)
    response = client.post(
        "/api/auth/register",
        json={"name": name, "email": email, "password": PASSWORD, "role": role},
    )
    assert response.status_code == 201, response.text
    return response.json(), email


def make_staff(role: str) -> str:
    email = unique_email(role)
    db = SessionLocal()
    try:
        db.add(
            User(
                name=f"Synthetic {role.title()}",
                email=email,
                role=role,
                password_hash=hash_password(PASSWORD),
            )
        )
        db.commit()
    finally:
        db.close()
    response = client.post("/api/auth/login", json={"email": email, "password": PASSWORD})
    assert response.status_code == 200, response.text
    return response.json()["token"]


def years_ago(years: int) -> str:
    today = date.today()
    return date(today.year - years, 1, 15).isoformat()


def child_dob_months_ago(months: int) -> str:
    today = date.today()
    total = today.year * 12 + (today.month - 1) - months
    return date(total // 12, total % 12 + 1, 1).isoformat()


def child_profile_payload(dob: str) -> dict:
    return {
        "profile_type": "child",
        "name": "Synthetic Child",
        "date_of_birth": dob,
        "sex": "Female",
        "phone": "+971500000000",
        "consent": True,
        "guardian_name": "Synthetic Guardian",
        "relationship": "Mother",
    }


BASELINE = {
    "health_conditions": ["None"],
    "blood_pressure_history": "Normal",
    "sleep_quality": "Good",
    "physical_activity": "Moderate",
    "social_engagement": "Weekly",
    "mood": "Mostly positive",
    "memory_concerns": "None",
}

HEARING_VISION = {
    "hearing_difficulty": "Sometimes",
    "hearing_environment": "Often",
    "hearing_aid": "No",
    "vision_difficulty": "Never",
    "vision_reading": "Sometimes",
    "vision_support": "Yes",
}


def adult_with_profile(name: str = "Synthetic Adult") -> tuple[str, int]:
    data, _ = register("adult", name)
    token = data["token"]
    saved = client.put(
        "/api/screening/adult/profile",
        headers=auth(token),
        json={"name": name, "dob": years_ago(60), "sex": "Female", "language": "en"},
    )
    assert saved.status_code == 200, saved.text
    return token, saved.json()["profile"]["id"]


# ------------------------------------------------------ profile integrity

def test_profile_edit_preserves_saved_assessment_history():
    token, _ = adult_with_profile()
    assert client.post(
        "/api/screening/adult/baseline", headers=auth(token), json=BASELINE
    ).status_code == 200

    # Editing the profile through the generic endpoint used to wipe history.
    edit = client.post(
        "/api/users/profile",
        headers=auth(token),
        json={
            "profile_type": "adult",
            "name": "Synthetic Adult Renamed",
            "date_of_birth": years_ago(61),
            "sex": "Female",
            "phone": "+971500000001",
            "consent": True,
        },
    )
    assert edit.status_code == 200, edit.text

    history = client.get("/api/screening/adult/history", headers=auth(token))
    assert history.status_code == 200
    kinds = [item["assessment"] for item in history.json()["assessments"]]
    assert "adult_health_assessment" in kinds


@pytest.mark.parametrize(
    "dob, ok",
    [
        ("not-a-date", False),
        ("2024-02-31", False),
        ((date.today() + timedelta(days=3)).isoformat(), False),
        (years_ago(9), False),  # outside the 0-72 month pathway
        ("15/03/" + str(date.today().year - 2), True),  # day-first accepted
    ],
)
def test_child_date_of_birth_is_validated_and_normalised(dob, ok):
    data, _ = register("parent")
    response = client.post(
        "/api/users/profile",
        headers=auth(data["token"]),
        json=child_profile_payload(dob),
    )
    if ok:
        assert response.status_code == 200, response.text
        saved = response.json()["profile"]["date_of_birth"]
        assert saved == f"{date.today().year - 2}-03-15"
    else:
        assert response.status_code == 422, response.text


# ------------------------------------------------------ hearing & vision

def test_hearing_vision_rejects_unknown_questions_and_answers():
    token, _ = adult_with_profile()
    unknown = client.post(
        "/api/screening/adult/hearing-vision",
        headers=auth(token),
        json={"responses": {"favourite_colour": "Blue"}},
    )
    assert unknown.status_code == 422
    bad_answer = client.post(
        "/api/screening/adult/hearing-vision",
        headers=auth(token),
        json={"responses": {"hearing_difficulty": "Maybe"}},
    )
    assert bad_answer.status_code == 422
    future = client.post(
        "/api/screening/adult/hearing-vision",
        headers=auth(token),
        json={
            "responses": HEARING_VISION,
            "completed_at": (datetime.now(timezone.utc) + timedelta(days=2)).isoformat(),
        },
    )
    assert future.status_code == 422
    junk_time = client.post(
        "/api/screening/adult/hearing-vision",
        headers=auth(token),
        json={"responses": HEARING_VISION, "completed_at": "yesterday-ish"},
    )
    assert junk_time.status_code == 422


def test_hearing_vision_saves_and_appears_in_history():
    token, person_id = adult_with_profile()
    saved = client.post(
        "/api/screening/adult/hearing-vision",
        headers=auth(token),
        json={"responses": HEARING_VISION},
    )
    assert saved.status_code == 200, saved.text
    history = client.get("/api/screening/adult/history", headers=auth(token)).json()
    entry = next(
        item for item in history["assessments"]
        if item["assessment"] == "adult_hearing_vision"
    )
    assert entry["responses"] == HEARING_VISION

    db = SessionLocal()
    try:
        person = db.get(Person, person_id)
        assert person.baseline["adult_hearing_vision"]["received_at"]
    finally:
        db.close()


# ------------------------------------------------------ professional review

def test_review_queue_filters_and_audit_trail():
    adult_token, person_id = adult_with_profile("Synthetic Queue Adult")
    client.post("/api/screening/adult/baseline", headers=auth(adult_token), json=BASELINE)
    doctor = make_staff("doctor")
    grant_clinic_access(doctor, person_id)
    admin = make_staff("admin")

    # Patients cannot see the queue.
    assert client.get("/api/doctor/review-queue", headers=auth(adult_token)).status_code == 403

    pending = client.get(
        "/api/doctor/review-queue",
        headers=auth(doctor),
        params={"category": "adult", "status": "pending", "q": "queue adult"},
    )
    assert pending.status_code == 200, pending.text
    assert any(item["person_id"] == person_id for item in pending.json()["items"])

    review = client.post(
        f"/api/screening/clinician/adult-review/{person_id}",
        headers=auth(doctor),
        json={
            "decision": "FOLLOW_UP",
            "risk": "NOT_ASSESSED",
            "note": "Synthetic note: discuss sleep at next visit.",
            "next_action": "Book a routine follow-up.",
        },
    )
    assert review.status_code == 200, review.text

    still_pending = client.get(
        "/api/screening/clinician/adult-queue",
        headers=auth(doctor),
        params={"status_filter": "pending"},
    ).json()["adults"]
    assert all(item["person_id"] != person_id for item in still_pending)

    reviewed = client.get(
        "/api/doctor/review-queue",
        headers=auth(doctor),
        params={"category": "adult", "status": "reviewed"},
    ).json()["items"]
    assert any(item["person_id"] == person_id for item in reviewed)

    # Doctors cannot read the full audit log; administrators can.
    assert client.get("/api/doctor/audit-log", headers=auth(doctor)).status_code == 403
    log = client.get(
        "/api/doctor/audit-log",
        headers=auth(admin),
        params={"person_id": person_id},
    )
    assert log.status_code == 200
    entry = next(e for e in log.json()["entries"] if e["action"] == "adult_review.recorded")
    assert entry["details"]["decision"] == "FOLLOW_UP"
    # Free-text clinical notes never enter the audit table.
    assert "Synthetic note" not in json.dumps(log.json())


def test_child_review_creates_referral_audit_and_dashboard_activity():
    parent, _ = register("parent")
    token = parent["token"]
    assert client.post(
        "/api/users/profile",
        headers=auth(token),
        json=child_profile_payload(child_dob_months_ago(18)),
    ).status_code == 200
    submitted = client.post(
        "/api/screening/child",
        headers=auth(token),
        json={"answers": {"motor_1": "Yes"}, "submission_id": uuid4().hex},
    )
    assert submitted.status_code == 200, submitted.text
    screening_id = submitted.json()["screening"]["id"]

    doctor = make_staff("doctor")
    grant_clinic_access(doctor, submitted.json()["screening"]["person_id"])
    detail = client.get(f"/api/doctor/screening/{screening_id}", headers=auth(doctor))
    assert detail.status_code == 200
    assert "history" in detail.json() and "referrals" in detail.json()

    reviewed = client.post(
        f"/api/screening/clinician/child-review/{screening_id}",
        headers=auth(doctor),
        json={
            "decision": "REFER",
            "clinician_note": "Synthetic referral note.",
            "next_action": "Developmental paediatrics appointment.",
            "risk": "FOLLOW_UP_RECOMMENDED",
            "referral_specialty": "Developmental paediatrics",
        },
    )
    assert reviewed.status_code == 200, reviewed.text
    assert reviewed.json()["referral_created"] is True

    dashboard = client.get("/api/doctor/dashboard", headers=auth(doctor)).json()
    actions = {item["action"] for item in dashboard["recent_activity"]}
    assert {"record.viewed", "child_review.recorded"} <= actions
    assert "adult_pending" in dashboard["stats"]

    # Parent sees the referral and the reviewed status.
    referrals = client.get("/api/screening/referrals", headers=auth(token)).json()
    assert referrals["count"] == 1
    history = client.get("/api/screening/history", headers=auth(token)).json()
    assert history["history"][0]["status"] == "REVIEWED"


# ------------------------------------------------------ notifications / n8n

def test_notification_preferences_and_consent_gating():
    parent, _ = register("parent")
    token = parent["token"]
    initial = client.get("/api/notifications/preferences", headers=auth(token))
    assert initial.status_code == 200
    assert initial.json()["review_updates_opt_in"] is False

    saved = client.put(
        "/api/notifications/preferences",
        headers=auth(token),
        json={"reminders_opt_in": False, "review_updates_opt_in": True},
    )
    assert saved.status_code == 200
    assert saved.json()["review_updates_opt_in"] is True


def _child_submission_and_review(opt_in: bool) -> int:
    parent, _ = register("parent")
    token = parent["token"]
    client.put(
        "/api/notifications/preferences",
        headers=auth(token),
        json={"reminders_opt_in": False, "review_updates_opt_in": opt_in},
    )
    client.post(
        "/api/users/profile",
        headers=auth(token),
        json=child_profile_payload(child_dob_months_ago(30)),
    )
    sub = client.post(
        "/api/screening/child",
        headers=auth(token),
        json={"answers": {"social_1": "Yes"}, "submission_id": uuid4().hex},
    ).json()
    screening_id = sub["screening"]["id"]
    doctor = make_staff("doctor")
    grant_clinic_access(doctor, sub["screening"]["person_id"])
    client.post(
        f"/api/screening/clinician/child-review/{screening_id}",
        headers=auth(doctor),
        json={
            "decision": "MONITOR",
            "clinician_note": "Synthetic monitor note.",
            "next_action": "Repeat observation in three months.",
            "risk": "NOT_ASSESSED",
        },
    )
    return screening_id


def test_review_event_skipped_without_consent_and_disabled_by_default():
    screening_id = _child_submission_and_review(opt_in=False)
    db = SessionLocal()
    try:
        review_event = (
            db.query(NotificationEvent)
            .filter(NotificationEvent.event_key == f"review.recorded:screening:{screening_id}")
            .one()
        )
        assert review_event.status == "SKIPPED_NO_CONSENT"
        submitted = (
            db.query(NotificationEvent)
            .filter(NotificationEvent.event_key == f"screening.submitted:screening:{screening_id}")
            .one()
        )
        # Delivery is off unless explicitly configured.
        assert submitted.status == "DELIVERY_DISABLED"
    finally:
        db.close()


def test_events_are_deduplicated():
    db = SessionLocal()
    try:
        first = notify.enqueue_event(db, "screening.submitted", "screening", "dup-test")
        db.commit()
        second = notify.enqueue_event(db, "screening.submitted", "screening", "dup-test")
        db.commit()
        assert first is not None and second is None
        assert db.query(NotificationEvent).filter(
            NotificationEvent.event_key == "screening.submitted:screening:dup-test"
        ).count() == 1
    finally:
        db.close()


def test_delivery_is_signed_and_contains_no_health_data(monkeypatch):
    secret = "synthetic-webhook-secret"
    monkeypatch.setenv("NOTIFICATIONS_DELIVERY_ENABLED", "true")
    monkeypatch.setenv("N8N_WEBHOOK_URL", "https://n8n.invalid/webhook/vitabridge")
    monkeypatch.setenv("N8N_WEBHOOK_SECRET", secret)
    sent = []

    class FakeResponse:
        def raise_for_status(self):
            return None

    def fake_post(url, content, headers, timeout):
        sent.append((content, headers))
        return FakeResponse()

    monkeypatch.setattr(notify.httpx, "post", fake_post)
    _child_submission_and_review(opt_in=True)

    assert sent, "expected at least one webhook delivery"
    for body, headers in sent:
        assert notify.verify_signature(body, headers[notify.SIGNATURE_HEADER], secret)
        payload = json.loads(body)
        assert set(payload) == {
            "event_id", "event_type", "recipient_user_id", "recipient_group",
            "entity_type", "entity_ref", "occurred_at", "message_policy",
        }
        text = body.decode()
        for phi in ("Synthetic Child", "social_1", "monitor note", "Repeat observation"):
            assert phi not in text


def test_failed_delivery_is_retried_up_to_limit(monkeypatch):
    monkeypatch.setenv("NOTIFICATIONS_DELIVERY_ENABLED", "true")
    monkeypatch.setenv("N8N_WEBHOOK_URL", "https://n8n.invalid/webhook")
    monkeypatch.setenv("N8N_WEBHOOK_SECRET", "s")

    def failing_post(*args, **kwargs):
        raise notify.httpx.ConnectError("offline")

    monkeypatch.setattr(notify.httpx, "post", failing_post)
    db = SessionLocal()
    try:
        event = notify.enqueue_event(db, "screening.submitted", "screening", "retry-test")
        db.commit()
        for _ in range(notify.MAX_ATTEMPTS + 2):
            notify.dispatch_pending(db)
        db.refresh(event)
        assert event.status == "FAILED"
        assert event.attempts == notify.MAX_ATTEMPTS
        assert event.last_error == "ConnectError"
    finally:
        db.close()


# ------------------------------------------------------ Nura

def test_nura_answers_general_questions_from_education_library():
    token, _ = adult_with_profile()
    reply = client.post(
        "/api/agent/chat",
        headers=auth(token),
        json={"message": "How does sleep affect brain health?"},
    )
    assert reply.status_code == 200, reply.text
    data = reply.json()
    assert data["source"] == "education_library"
    assert "7 to 9 hours" in data["reply"]
    assert data["reply_id"]


def test_nura_keeps_record_questions_on_grounded_rules():
    token, _ = adult_with_profile()
    data = client.post(
        "/api/agent/chat",
        headers=auth(token),
        json={"message": "What does my sleep result mean?"},
    ).json()
    assert data["source"] == "saved_records"


@pytest.mark.parametrize(
    "message",
    ["My father is having a stroke", "My baby had a seizure", "I want to end my life"],
)
def test_nura_escalates_emergencies(message):
    token, _ = adult_with_profile()
    data = client.post("/api/agent/chat", headers=auth(token), json={"message": message}).json()
    assert data["urgent_human_support"] is True
    assert data["source"] == "safety_escalation"


def test_nura_does_not_escalate_general_stroke_prevention_question():
    token, _ = adult_with_profile()
    data = client.post(
        "/api/agent/chat",
        headers=auth(token),
        json={"message": "How can blood pressure control lower stroke risk?"},
    ).json()
    assert data["urgent_human_support"] is False


def _fake_openai(monkeypatch, text, captured):
    monkeypatch.setenv("NURA_LLM_ENABLED", "true")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-synthetic-test")

    class FakeResponse:
        def raise_for_status(self):
            return None

        def json(self):
            return {"choices": [{"message": {"content": text}}]}

    def fake_post(url, headers, json, timeout):
        captured.append(json)
        return FakeResponse()

    monkeypatch.setattr(nura_llm.httpx, "post", fake_post)


def test_nura_llm_receives_no_personal_data(monkeypatch):
    captured = []
    _fake_openai(monkeypatch, "Regular walking supports brain health.", captured)
    token, _ = adult_with_profile("Synthetic Private Name")
    data = client.post(
        "/api/agent/chat",
        headers=auth(token),
        json={"message": "Is walking good exercise? email me at someone@example.com or +971 50 123 4567"},
    ).json()
    assert data["source"] == "language_model"
    sent = json.dumps(captured)
    assert "Synthetic Private Name" not in sent
    assert "someone@example.com" not in sent
    assert "123 4567" not in sent


def test_nura_llm_diagnostic_reply_is_discarded(monkeypatch):
    captured = []
    _fake_openai(
        monkeypatch,
        "Based on this, you probably have early dementia.",
        captured,
    )
    token, _ = adult_with_profile()
    data = client.post(
        "/api/agent/chat",
        headers=auth(token),
        json={"message": "What helps memory as we age?"},
    ).json()
    assert data["source"] == "education_library"
    assert "you probably have" not in data["reply"].lower()
    assert "occasional forgetfulness" in data["reply"].lower()


def test_nura_feedback_stores_rating_only():
    token, _ = adult_with_profile()
    reply = client.post(
        "/api/agent/chat", headers=auth(token), json={"message": "Tips for good sleep?"}
    ).json()
    for rating in ("helpful", "not_helpful"):  # second call updates
        saved = client.post(
            "/api/agent/feedback",
            headers=auth(token),
            json={"reply_id": reply["reply_id"], "rating": rating, "reason": "unclear"},
        )
        assert saved.status_code == 200, saved.text
    db = SessionLocal()
    try:
        rows = db.query(NuraFeedback).filter(NuraFeedback.reply_id == reply["reply_id"]).all()
        assert len(rows) == 1 and rows[0].rating == "not_helpful"
    finally:
        db.close()


# ------------------------------------------------------ authentication

def test_new_passwords_need_letter_and_number_or_symbol():
    response = client.post(
        "/api/auth/register",
        json={
            "name": "Synthetic Weak",
            "email": unique_email("weak"),
            "password": "onlylettersherexx",
            "role": "adult",
        },
    )
    assert response.status_code == 422


def test_repeated_failed_logins_are_throttled():
    _, email = register("adult")
    for _ in range(8):
        assert client.post(
            "/api/auth/login", json={"email": email, "password": "Wrong-Password-1"}
        ).status_code == 401
    blocked = client.post("/api/auth/login", json={"email": email, "password": PASSWORD})
    assert blocked.status_code == 429


# ------------------------------------------------------ end-to-end journeys

def test_journey_parent_to_status():
    """1. Parent registers -> child profile -> screening -> sees status."""
    parent, email = register("parent", "Synthetic Journey Parent")
    token = parent["token"]
    assert client.get("/api/users/me", headers=auth(token)).json()["profile_complete"] is False
    assert client.post(
        "/api/users/profile",
        headers=auth(token),
        json=child_profile_payload(child_dob_months_ago(24)),
    ).status_code == 200
    assert client.get("/api/users/me", headers=auth(token)).json()["profile_complete"] is True
    submission = client.post(
        "/api/screening/child",
        headers=auth(token),
        json={
            "age_months": 24,
            "answers": {"motor_1": "Yes", "communication_1": "Sometimes"},
            "submission_id": uuid4().hex,
        },
    )
    assert submission.status_code == 200, submission.text
    history = client.get("/api/screening/history", headers=auth(token)).json()
    assert history["history"][0]["status"] == "PENDING_REVIEW"
    assert history["history"][0]["scores"] == {}  # no fabricated score


def test_journey_adult_baseline_hearing_vision_records():
    """2. Adult registers -> profile -> baseline -> hearing & vision -> records."""
    token, _ = adult_with_profile("Synthetic Journey Adult")
    assert client.post(
        "/api/screening/adult/baseline", headers=auth(token), json=BASELINE
    ).status_code == 200
    assert client.post(
        "/api/screening/adult/hearing-vision",
        headers=auth(token),
        json={"responses": HEARING_VISION},
    ).status_code == 200
    kinds = {
        item["assessment"]
        for item in client.get("/api/screening/adult/history", headers=auth(token)).json()["assessments"]
    }
    assert {"adult_health_assessment", "adult_hearing_vision"} <= kinds


def test_journey_professional_review_and_follow_up():
    """3. Professional logs in -> reviews -> records outcome -> follow-up."""
    adult_token, person_id = adult_with_profile()
    client.post("/api/screening/adult/baseline", headers=auth(adult_token), json=BASELINE)
    doctor = make_staff("doctor")
    grant_clinic_access(doctor, person_id)
    queue = client.get("/api/doctor/review-queue", headers=auth(doctor)).json()["items"]
    assert any(item["person_id"] == person_id for item in queue)
    review = client.post(
        f"/api/screening/clinician/adult-review/{person_id}",
        headers=auth(doctor),
        json={
            "decision": "REFER",
            "risk": "MODERATE",
            "note": "Synthetic referral for hearing assessment.",
            "next_action": "Audiology appointment.",
            "referral_specialty": "Audiology",
        },
    )
    assert review.status_code == 200
    referral_id = review.json()["referral"]["id"]
    updated = client.patch(
        f"/api/screening/clinician/referrals/{referral_id}",
        headers=auth(doctor),
        json={"status": "SCHEDULED"},
    )
    assert updated.status_code == 200
    db = SessionLocal()
    try:
        actions = {
            row.action
            for row in db.query(ClinicalAuditLog).filter(ClinicalAuditLog.person_id == person_id)
        }
        assert {"adult_review.recorded", "referral.status_changed"} <= actions
    finally:
        db.close()
    adult_view = client.get("/api/screening/referrals", headers=auth(adult_token)).json()
    assert adult_view["referrals"][0]["status"] == "SCHEDULED"


def test_journey_nura_safe_education_answer():
    """4. User opens Nura -> asks an education question -> safe response."""
    parent, _ = register("parent")
    token = parent["token"]
    client.post(
        "/api/users/profile",
        headers=auth(token),
        json=child_profile_payload(child_dob_months_ago(14)),
    )
    data = client.post(
        "/api/agent/chat",
        headers=auth(token),
        json={"message": "When do children usually start to talk?"},
    ).json()
    assert data["urgent_human_support"] is False
    assert data["source"] == "education_library"
    assert "not medical advice" in data["reply"]
    assert data["disclaimer"]


def test_journey_logout_login_keeps_access_to_own_records_only():
    """5. Log out -> log back in -> permitted records only."""
    token, _ = adult_with_profile()
    client.post("/api/screening/adult/baseline", headers=auth(token), json=BASELINE)
    me = client.get("/api/users/me", headers=auth(token)).json()
    # Logout is client-side (token discarded); sign in again.
    relogin = client.post("/api/auth/login", json={"email": me["email"], "password": PASSWORD})
    assert relogin.status_code == 200
    new_token = relogin.json()["token"]
    history = client.get("/api/screening/adult/history", headers=auth(new_token))
    assert history.status_code == 200
    assert history.json()["assessment_count"] >= 1

    other_token, other_person = adult_with_profile("Synthetic Other Adult")
    assert client.get(
        f"/api/passport/{other_person}", headers=auth(new_token)
    ).status_code == 404
    assert client.get("/api/doctor/dashboard", headers=auth(new_token)).status_code == 403
    assert client.get("/api/screening/adult/history").status_code == 401
