# VitaBridge AI Architecture

## Current implementation

- Expo React Native/web client calls the FastAPI API.
- SQLAlchemy persists account-owned profiles, screening history, wellbeing
  check-ins, referrals, and clinician reviews in the configured database.
- JWT authentication and role checks protect adult, parent, and clinician
  workflows. Passport and notification lookups are scoped to the signed-in
  account.
- The adult prevention overview derives its next step from saved profile,
  self-reported assessments, check-ins, referrals, and clinician reviews.
- Adult Results are pending until an authorized clinician records a status
  and risk. The Plan endpoint returns one action, prioritizing the clinician's
  recommendation. Nura's result explanation reads those same account-scoped
  tools so its response matches the Results and Plan screens.
- Nura answers questions about the user's own records with bounded local
  templates built from saved data. General health questions with no personal
  markers use a curated offline education library, or, only when
  `NURA_LLM_ENABLED=true`, a server-side language model that receives the
  scrubbed question alone (no names, records or account data); replies that
  read like a diagnosis are discarded. Emergency phrases always return an
  urgent-help message. Each reply has a `reply_id` and `source`, and users
  can rate replies (no text stored). Check-ins and trend summaries are
  self-reported and are not clinical scores or diagnoses.
- Clinician actions (reviews, referrals, status changes, record views,
  account creation) are written to `clinical_audit_logs` in the same
  transaction, with whitelisted details and no note text.
- Notification events go to an outbox (`notification_events`) with a
  deterministic key for de-duplication, opt-in consent checks, HMAC-signed
  PHI-free payloads and at most three delivery attempts. Delivery to n8n is
  off unless explicitly enabled. See `N8N_INTEGRATION.md`.
- The mobile app has a route guard by role, 401 handling, a shared design
  system (`mobile/src/ui`), on-device save-and-resume drafts in secure
  storage, and in-app text size and contrast settings.
- Clinicians record adult review decisions and risk labels; only a
  clinician-entered `REFER` decision creates a referral record.
- A family passport aggregates only profiles already linked to the account.

- Multi-clinic access: `clinics`, `clinic_memberships` (CLINICIAN or
  CLINIC_ADMIN), and `patient_clinic_links` (many-to-many, with source and
  consent basis). Every professional endpoint filters through
  `app/services/access.py`; out-of-scope records return 404. Clinic codes
  (`clinic_invitations`) are stored as SHA-256 hashes. `clinic_referrals`
  grant access only when the receiving clinic accepts. Guardians may hold
  several child profiles; `guardian_verifications` records in-person checks.

## Not yet integrated

- Approved cognitive screening instruments and administration materials.
- Laboratory, genomic, wearable, and external clinical-record systems.
- Appointment availability, booking, push delivery, or automated follow-up
  scheduling.
- Shared guardianship (two guardian accounts for one child) and a production
  consent service (consent is recorded per clinic link and as opt-in flags).
- Password recovery (needs an approved email provider).
- Database migrations (tables are created with `create_all`; new tables only).
- Background scheduling for proactive checks and follow-up reminders; the
  outbox is dispatched after each request, not on a timer.
- Live n8n delivery has not been tested against a real n8n instance.

These are explicit integration and governance prerequisites, not simulated
capabilities. Configure production secrets, database, CORS allow-list,
clinical governance, and applicable privacy controls before deployment.
