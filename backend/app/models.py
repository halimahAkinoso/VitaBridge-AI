
from datetime import datetime, timezone

from sqlalchemy import (
    Column, Integer, String, Float, DateTime, Boolean,
    ForeignKey, JSON, Text, UniqueConstraint
)
from app.core.database import Base


def utc_now():
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(320), unique=True, index=True, nullable=False)
    name = Column(String(150), nullable=False)
    role = Column(String(30), nullable=False, default="parent")
    password_hash = Column(String(255), nullable=False)
    language = Column(String(10), default="en")
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class Person(Base):
    __tablename__ = "persons"

    id = Column(Integer, primary_key=True, index=True)
    owner_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    name = Column(String(150), nullable=False)
    dob = Column(String(20))
    type = Column(String(20), nullable=False)
    sex = Column(String(30))
    nationality = Column(String(100))
    language = Column(String(10), default="en")
    education = Column(String(100))
    culture = Column(String(100))
    hearing = Column(String(100))
    vision = Column(String(100))
    baseline = Column(JSON, default=dict)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class Screening(Base):
    __tablename__ = "screenings"

    id = Column(Integer, primary_key=True, index=True)
    person_id = Column(Integer, ForeignKey("persons.id"), nullable=False)
    kind = Column(String(50), nullable=False)
    visit_no = Column(Integer, nullable=True)
    scores = Column(JSON, default=dict)
    raw_answers = Column(JSON, default=dict)
    risk = Column(String(30), default="LOW")
    status = Column(String(30), default="STABLE")
    ai_summary = Column(Text)
    modifiable_factors = Column(JSON, default=list)
    next_action = Column(String(255))
    clinician_reviewed = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=utc_now)
    submission_id = Column(String(64), unique=True, index=True, nullable=True)


class Referral(Base):
    __tablename__ = "referrals"

    id = Column(Integer, primary_key=True, index=True)
    person_id = Column(Integer, ForeignKey("persons.id"), nullable=False)
    specialty = Column(String(100))
    reason = Column(Text)
    status = Column(String(30), default="OPEN")
    created_at = Column(DateTime(timezone=True), default=utc_now)


class Notification(Base):
    __tablename__ = "notifications"

    id = Column(Integer, primary_key=True, index=True)
    person_id = Column(Integer, ForeignKey("persons.id"), nullable=False)
    title = Column(String(200), nullable=False)
    body = Column(Text, nullable=False)
    barrier = Column(String(100), nullable=True)
    is_read = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class WellbeingCheckIn(Base):
    __tablename__ = "wellbeing_checkins"
    __table_args__ = (
        UniqueConstraint(
            "person_id",
            "local_date",
            name="uq_wellbeing_checkin_person_date",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    person_id = Column(Integer, ForeignKey("persons.id"), nullable=False, index=True)
    local_date = Column(String(10), nullable=False)
    sleep_hours = Column(Float, nullable=True)
    mood_score = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)


class AdultClinicalReview(Base):
    __tablename__ = "adult_clinical_reviews"

    id = Column(Integer, primary_key=True, index=True)
    person_id = Column(Integer, ForeignKey("persons.id"), nullable=False, index=True)
    reviewer_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    decision = Column(String(30), nullable=False)
    risk = Column(String(30), nullable=False, default="NOT_ASSESSED")
    note = Column(Text, nullable=False)
    next_action = Column(String(255), nullable=False)
    referral_specialty = Column(String(100), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)


class AIInferenceAudit(Base):
    __tablename__ = "ai_inference_audits"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    operation = Column(String(80), nullable=False)
    model_id = Column(String(150), nullable=False)
    input_sha256 = Column(String(64), nullable=False)
    output_sha256 = Column(String(64), nullable=False)
    result_code = Column(String(40), nullable=False)
    explanation = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)


class ClinicalAuditLog(Base):
    """
    Who did what to which record, for accountability of professional actions.
    Stores action codes and identifiers only; clinical note text stays in
    the clinical record and is never copied here.
    """

    __tablename__ = "clinical_audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    actor_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    actor_role = Column(String(30), nullable=False)
    action = Column(String(60), nullable=False, index=True)
    entity_type = Column(String(40), nullable=False)
    entity_id = Column(String(64), nullable=True)
    person_id = Column(Integer, ForeignKey("persons.id"), nullable=True, index=True)
    details = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False, index=True)


class NotificationPreference(Base):
    """Opt-in consent for outbound notifications. Absent row = opted out."""

    __tablename__ = "notification_preferences"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, unique=True, index=True)
    reminders_opt_in = Column(Boolean, nullable=False, default=False)
    review_updates_opt_in = Column(Boolean, nullable=False, default=False)
    consent_recorded_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)


class NotificationEvent(Base):
    """
    Outbox for workflow automation (n8n). `event_key` makes every business
    event idempotent, so retries and double-clicks never send twice.
    The payload sent out contains no health information.
    """

    __tablename__ = "notification_events"

    id = Column(Integer, primary_key=True, index=True)
    event_key = Column(String(120), nullable=False, unique=True, index=True)
    event_type = Column(String(60), nullable=False, index=True)
    recipient_user_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    recipient_group = Column(String(40), nullable=True)
    entity_type = Column(String(40), nullable=False)
    entity_id = Column(String(64), nullable=False)
    status = Column(String(30), nullable=False, default="PENDING", index=True)
    attempts = Column(Integer, nullable=False, default=0)
    last_error = Column(String(255), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    sent_at = Column(DateTime(timezone=True), nullable=True)


class NuraFeedback(Base):
    """Helpful / not helpful ratings on Nura replies. No message text stored."""

    __tablename__ = "nura_feedback"
    __table_args__ = (
        UniqueConstraint("user_id", "reply_id", name="uq_nura_feedback_user_reply"),
    )

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    reply_id = Column(String(64), nullable=False)
    rating = Column(String(20), nullable=False)
    reason = Column(String(40), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)


# ---------------------------------------------------------------------------
# Multi-clinic access
#
# Patients (adult profiles and child profiles) link to clinics many-to-many.
# A clinician sees a patient only through an ACTIVE link to a clinic in which
# the clinician holds an active membership.
# ---------------------------------------------------------------------------


class Clinic(Base):
    __tablename__ = "clinics"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    location = Column(String(150), nullable=True)
    is_active = Column(Boolean, nullable=False, default=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)


class ClinicMembership(Base):
    """A healthcare professional's membership of a clinic.

    role: CLINICIAN (clinical access, can register and invite patients,
    send and accept referrals) or CLINIC_ADMIN (all of that, plus managing
    the clinic's members).
    """

    __tablename__ = "clinic_memberships"
    __table_args__ = (
        UniqueConstraint("clinic_id", "user_id", name="uq_clinic_membership"),
    )

    id = Column(Integer, primary_key=True, index=True)
    clinic_id = Column(Integer, ForeignKey("clinics.id"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    role = Column(String(30), nullable=False, default="CLINICIAN")
    is_active = Column(Boolean, nullable=False, default=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)


class PatientClinicLink(Base):
    """Many-to-many link between a patient profile and a clinic.

    source: CLINIC_REGISTRATION, CLINICIAN_REGISTRATION, INVITATION, REFERRAL
            or LEGACY_BACKFILL.
    consent_basis: STAFF_ATTESTED (staff recorded that consent was obtained),
            PATIENT_ACCEPTED, GUARDIAN_ACCEPTED or LEGACY_BACKFILL.
    """

    __tablename__ = "patient_clinic_links"
    __table_args__ = (
        UniqueConstraint("person_id", "clinic_id", name="uq_patient_clinic"),
    )

    id = Column(Integer, primary_key=True, index=True)
    person_id = Column(Integer, ForeignKey("persons.id"), nullable=False, index=True)
    clinic_id = Column(Integer, ForeignKey("clinics.id"), nullable=False, index=True)
    status = Column(String(20), nullable=False, default="ACTIVE", index=True)
    source = Column(String(40), nullable=False)
    consent_basis = Column(String(40), nullable=False)
    consent_recorded_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)
    consent_recorded_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    ended_at = Column(DateTime(timezone=True), nullable=True)
    ended_by = Column(Integer, ForeignKey("users.id"), nullable=True)


class ClinicInvitation(Base):
    """A one-time code from a clinic.

    kind CLAIM_PROFILE: hands a clinic-registered profile to the patient or
    guardian who redeems it. kind CONNECT: links one of the redeemer's own
    profiles to the clinic. Only a SHA-256 hash of the code is stored.
    invitee_user_id is set when the clinic addressed the request to an
    existing account, so it also appears in that account's app.
    """

    __tablename__ = "clinic_invitations"

    id = Column(Integer, primary_key=True, index=True)
    code_hash = Column(String(64), nullable=False, unique=True, index=True)
    kind = Column(String(20), nullable=False)
    clinic_id = Column(Integer, ForeignKey("clinics.id"), nullable=False, index=True)
    person_id = Column(Integer, ForeignKey("persons.id"), nullable=True)
    profile_type = Column(String(20), nullable=True)
    invitee_user_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    status = Column(String(20), nullable=False, default="PENDING", index=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    responded_at = Column(DateTime(timezone=True), nullable=True)
    responded_by = Column(Integer, ForeignKey("users.id"), nullable=True)


class ClinicReferral(Base):
    """A clinician at one clinic refers a patient to another clinic.

    The receiving clinic gets record access only after it accepts.
    """

    __tablename__ = "clinic_referrals"

    id = Column(Integer, primary_key=True, index=True)
    person_id = Column(Integer, ForeignKey("persons.id"), nullable=False, index=True)
    from_clinic_id = Column(Integer, ForeignKey("clinics.id"), nullable=False)
    to_clinic_id = Column(Integer, ForeignKey("clinics.id"), nullable=False, index=True)
    reason = Column(Text, nullable=False)
    specialty = Column(String(100), nullable=True)
    consent_attested = Column(Boolean, nullable=False, default=False)
    status = Column(String(20), nullable=False, default="PENDING", index=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    decided_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    decided_at = Column(DateTime(timezone=True), nullable=True)


class GuardianVerification(Base):
    """A clinic's record that it checked a guardian's identity and
    relationship to a child (for example, in person with documents).

    Valid only while guardian_user_id is still the child's owner account.
    """

    __tablename__ = "guardian_verifications"

    id = Column(Integer, primary_key=True, index=True)
    child_person_id = Column(Integer, ForeignKey("persons.id"), nullable=False, index=True)
    guardian_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    clinic_id = Column(Integer, ForeignKey("clinics.id"), nullable=False)
    method = Column(String(40), nullable=False)
    verified_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    verified_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
