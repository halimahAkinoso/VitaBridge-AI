# Environment variables

All secrets live on the server. The mobile app only ever receives
`EXPO_PUBLIC_API_URL`, which is public by design. Never put an API key, JWT
secret or webhook secret in `mobile/`.

## Backend (`backend/.env`)

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `APP_ENV` | no | `development` | `demo` or `production` make `DATABASE_URL` and `JWT_SECRET` mandatory. |
| `DATABASE_URL` | outside dev | SQLite file `backend/vitabridge.db` | SQLAlchemy URL. PostgreSQL in deployment. |
| `JWT_SECRET` | outside dev | dev-only fallback | Signs session tokens (1 hour). Use 48+ random bytes. |
| `AUDIT_HMAC_KEY` | recommended | `JWT_SECRET` | Keys the hashes in the AI audit table. Keep separate from `JWT_SECRET`. |
| `CORS_ORIGINS` | no | localhost Expo ports | Comma-separated. Not needed when the web app is served by the backend (same origin). |
| `NURA_LLM_ENABLED` | no | `false` | Turns on the optional language-model path for general education questions. |
| `OPENAI_API_KEY` | only with LLM | none | Server-side key. Paid third-party service: get approval before enabling. |
| `OPENAI_MODEL` | no | `gpt-4o-mini` | Model name for the education path. |
| `NURA_LLM_TIMEOUT_SECONDS` | no | `20` | After this, Nura falls back to the offline library. |
| `NOTIFICATIONS_DELIVERY_ENABLED` | no | `false` | Sends outbox events to n8n. Needs both values below. |
| `N8N_WEBHOOK_URL` | with delivery | none | HTTPS webhook in n8n. |
| `N8N_WEBHOOK_SECRET` | with delivery | none | Shared secret for the `X-VitaBridge-Signature` HMAC. |
| `CLINICAL_AI_ENABLED`, `DATA_RESIDENCY_REGION`, `CLINICAL_MODEL_ENABLED`, `SPEECH_MODEL_ENABLED` | no | off | Gate the research decision-support endpoints. Leave off. |
| `INITIAL_ADMIN_NAME`, `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_PASSWORD` | demo deploy | none | Used once by `scripts/bootstrap_demo_admin.py`. |

## Mobile (`mobile/.env`)

| Variable | Purpose |
|---|---|
| `EXPO_PUBLIC_API_URL` | API origin for native builds, e.g. `https://your-service.onrender.com`. Leave empty for the web build served by the backend. |

## What happens with nothing configured

The app runs fully offline in development: SQLite, Nura's curated education
library and grounded record answers, notifications recorded with status
`DELIVERY_DISABLED`. No external service is contacted.
