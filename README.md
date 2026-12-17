# VitaBridge AI

**Protecting Brain Health Earlier.** Early Awareness. Informed Action. Better Brain Health.

VitaBridge AI is a preventive health app by team VitaGuardians. It supports:

- **Child development:** parents and caregivers of children aged 1 month to 6 years record developmental observations.
- **Adult brain health:** adults aged 50 to 75 record a health and lifestyle baseline and hearing and vision self-reports.
- **Professional review:** authorised healthcare professionals review submissions and record follow-up and referrals.
- **Nura AI:** a health-education assistant that explains saved records and answers general questions. It does not diagnose.

> **Prototype status.** Use synthetic data only. VitaBridge is not clinically
> validated and makes no regulatory compliance claims. Screening content has
> not been clinically approved; licensed instruments (e.g. PEDS, MoCA) are
> deliberately not included. Every clinical decision rests with a qualified
> healthcare professional.

| Welcome | Adult home | Parent home | Nura AI |
|---|---|---|---|
| ![Welcome screen](docs/screenshots/01-welcome.png) | ![Adult dashboard](docs/screenshots/05-adult-dashboard.png) | ![Parent dashboard](docs/screenshots/11-parent-dashboard.png) | ![Nura answering a question](docs/screenshots/09-nura-answer.png) |

More screens are in [Screenshots](#screenshots) below.

## Screenshots

Captured at phone width from the web build of the current code, using synthetic test accounts only. All 23 images are in [docs/screenshots](docs/screenshots).

**Getting started**

| Welcome | Onboarding | Sign in | Create account |
|---|---|---|---|
| ![Welcome screen](docs/screenshots/01-welcome.png) | ![Onboarding](docs/screenshots/02-onboarding.png) | ![Sign in](docs/screenshots/03-sign-in.png) | ![Create account](docs/screenshots/04-register.png) |

**Adults**

| Home | Hearing & vision | History | Settings |
|---|---|---|---|
| ![Adult dashboard](docs/screenshots/05-adult-dashboard.png) | ![Hearing and vision check](docs/screenshots/06-hearing-vision.png) | ![Adult history](docs/screenshots/07-adult-history.png) | ![Settings](docs/screenshots/10-settings.png) |

| Nura AI | Nura answer | My clinics | |
|---|---|---|---|
| ![Nura chat](docs/screenshots/08-nura-chat.png) | ![Nura answering a question](docs/screenshots/09-nura-answer.png) | ![Adult clinics](docs/screenshots/19-adult-clinics.png) | |

**Parents and caregivers**

| Home | Two children | Child history | My clinics |
|---|---|---|---|
| ![Parent dashboard](docs/screenshots/11-parent-dashboard.png) | ![Parent dashboard with two children](docs/screenshots/17-parent-two-children.png) | ![Child screening history](docs/screenshots/12-child-history.png) | ![Parent clinics](docs/screenshots/18-parent-clinics.png) |

**Healthcare professionals**

| Home | Review queue | Review an observation | Clinic patients |
|---|---|---|---|
| ![Doctor dashboard](docs/screenshots/13-doctor-dashboard.png) | ![Review queue](docs/screenshots/14-review-queue.png) | ![Reviewing a child observation](docs/screenshots/15-review-screening.png) | ![Clinic patients](docs/screenshots/20-doctor-clinic-patients.png) |

| Register a patient | Referrals between clinics | | |
|---|---|---|---|
| ![Register a patient](docs/screenshots/21-register-patient.png) | ![Referrals between clinics](docs/screenshots/22-clinic-referrals.png) | | |

**Administrators**

| Home | Clinics and members | | |
|---|---|---|---|
| ![Admin dashboard](docs/screenshots/16-admin-dashboard.png) | ![Manage clinics](docs/screenshots/23-admin-clinics.png) | | |

## Repository

```
backend/   FastAPI API, SQLAlchemy models, services, pytest suite
mobile/    Expo (React Native + web) app, Expo Router screens
  src/ui/       design system: tokens and reusable components
  src/lib/      pure logic: validation, errors, drafts, formatting
  src/auth/     session, token storage, route guard
docs/      architecture, audit, environment, n8n, deployment, screenshots
```

## Run locally

**Backend** (Python 3.11+):

```bash
cd backend
python -m venv venv && venv/Scripts/activate      # macOS/Linux: source venv/bin/activate
pip install -r requirements-deploy.txt pytest
cp .env.example .env                               # optional in development
uvicorn app.main:app --reload --port 8000          # API docs at http://localhost:8000/docs
python -m scripts.create_first_admin               # create an administrator
```

`requirements.txt` additionally lists the heavy optional research models
(torch, transformers, whisper). The app does not need them.

**Mobile:**

```bash
cd mobile
npm install
npx expo start            # press w for web, or scan the QR code with Expo Go
```

Set `EXPO_PUBLIC_API_URL` in `mobile/.env` to your machine's LAN address when using a phone.

Healthcare professional accounts can only be created by an administrator (Admin → Create a healthcare professional account).

## Tests

```bash
cd backend && python -m pytest -q        # 54 tests, including 5 end-to-end API journeys
cd mobile  && npm test                   # TypeScript check + 18 logic unit tests
```

## Key behaviours

- **Roles:** `parent`, `adult`, `doctor`, `admin`. The backend enforces every permission. The app's route guard keeps each role in its own area.
- **Clinics:** a multi-clinic platform. Professionals belong to one or more clinics (as clinician or clinic administrator) and see only patients linked to those clinics. Patients link to clinics many-to-many in four ways: clinic registration, clinician registration (both with a one-time claim code), invitation, or a referral the receiving clinic accepts. Patients and guardians can end any link. Platform administrators manage clinics and staff but do not see records.
- **Children:** a guardian account can hold several child profiles, each linked to its own clinics. A clinic can record that it verified the guardian in person.
- **Sessions:** 1 hour. An expired session returns the user to sign-in with an explanation. Repeated failed sign-ins are throttled.
- **Save and resume:** unfinished child observations and hearing & vision answers stay on the device in secure storage until submitted. They are cleared on sign-out.
- **Audit trail:** reviews, referrals, status changes, record views and account creation are logged with who and when. Note text is never copied into the log.
- **Nura:** questions about the user's own records use grounded templates built from saved data. General questions use a curated offline library. A language model can be switched on for general education only (`NURA_LLM_ENABLED`, off by default). It never receives names or records, and replies that read like a diagnosis are discarded. Before enabling it, complete the provider, region and data-residency review in [CLINICAL_AI_INTEGRATION.md](docs/CLINICAL_AI_INTEGRATION.md). The current client calls the public OpenAI API only; an approved regional endpoint would need a small code change. Emergency phrases always trigger an urgent-help message.
- **Notifications:** opt-in, de-duplicated, signed and free of health data. Delivery is off by default ([n8n guide](docs/N8N_INTEGRATION.md)).
- **Accessibility:** in-app text size (up to 130%) on top of OS scaling, a higher-contrast option, 52-pt touch targets, screen-reader labels, and statuses shown with icon and text as well as colour.

## Documentation

- [Environment variables](docs/ENVIRONMENT.md)
- [Deployment (Render demo)](docs/DEPLOY_DEMO.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Development audit and checklist](docs/AUDIT_2026-12.md)
- [n8n integration](docs/N8N_INTEGRATION.md)
- [API notes](docs/API.md) · interactive docs at `/docs` on a running server

## Known limitations

See the "Remaining work" section of the [audit](docs/AUDIT_2026-12.md#remaining-work).
