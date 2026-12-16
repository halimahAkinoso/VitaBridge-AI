# n8n notification integration

Status: **implemented, off by default, not connected to any live n8n
instance.** No real notifications have been sent. Enabling delivery for real
users needs explicit approval from the project owner.

## How it works

1. A business event happens (submission saved, review recorded, referral
   status changed). In the same database transaction the backend adds a row
   to `notification_events` (the outbox).
2. `event_key` is deterministic (e.g. `review.recorded:screening:42`) and
   unique, so retries, double taps and duplicate requests never create a
   second event.
3. Patient-facing events need opt-in consent (`notification_preferences`,
   set in the app under Settings → Notifications). Without it the event is
   stored as `SKIPPED_NO_CONSENT` and never sent.
4. After the response is returned, a background task POSTs pending events
   to `N8N_WEBHOOK_URL`. Failures are retried up to 3 attempts; only the
   error class is logged. Administrators can see the outbox and trigger a
   retry (`GET /api/notifications/outbox`, `POST /api/notifications/outbox/dispatch`).

| Event | Recipient | Consent needed |
|---|---|---|
| `screening.submitted` | clinician pool | no (staff) |
| `review.recorded` | record owner | `review_updates_opt_in` |
| `referral.status_changed` | record owner | `review_updates_opt_in` |
| `followup.reminder` | record owner | `reminders_opt_in` (defined; no scheduler yet) |

## Payload (the only data that leaves the backend)

```json
{
  "event_id": "review.recorded:screening:42",
  "event_type": "review.recorded",
  "recipient_user_id": 17,
  "recipient_group": null,
  "entity_type": "screening",
  "entity_ref": "42",
  "occurred_at": "2026-12-16T09:30:00+00:00",
  "message_policy": "generic_open_app_only"
}
```

No names, answers, notes, risk labels or decisions are included. A test
(`test_delivery_is_signed_and_contains_no_health_data`) enforces this.

## Verifying requests in n8n

Header `X-VitaBridge-Signature: sha256=<hex>` is an HMAC-SHA256 of the
**exact raw request bytes** with `N8N_WEBHOOK_SECRET`. Verify against the raw
body, never a re-serialised object: Python and JavaScript format JSON
differently, so re-serialising will never match.

In the n8n Webhook node, turn on the **Raw Body** option, then in a Code
node (check the binary property name in your n8n version):

```js
const crypto = require('crypto');
const raw = Buffer.from($input.first().binary.data.data, 'base64');
const expected = 'sha256=' + crypto
  .createHmac('sha256', $env.N8N_WEBHOOK_SECRET)
  .update(raw)
  .digest('hex');
const given = $input.first().json.headers['x-vitabridge-signature'] || '';
if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(given.padEnd(expected.length)))) {
  throw new Error('Invalid signature');
}
return [{ json: JSON.parse(raw.toString('utf8')) }];
```

This snippet has not been run against a live n8n instance. Also
de-duplicate on the `X-VitaBridge-Event-Id` header inside n8n.

## Message rule for n8n workflows

Send only a generic message, for example: "You have an update in
VitaBridge. Please open the app." Never look up and include health details.
Contact details should be fetched from an approved, secure source.

## Not done (needs decisions or approvals)

- A live n8n instance and the actual send channel (SMS, email, push).
- A scheduler for follow-up and appointment reminders.
- A signed callback from n8n for delivery receipts.
