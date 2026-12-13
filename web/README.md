# Occludra Cloud — control plane (`web/`)

Next.js App Router control plane for Occludra Cloud. Prompt 00 covers the
foundation: email/password auth, organizations, teams, projects, and role-based
access control (owner/admin/member/viewer).

The existing self-hosted data plane (`proxy-api/`, `presidio/`) is unchanged.
Running `docker compose up` at the repository root still starts the original
gateway and Presidio services.

## Stack

- Next.js (App Router) + TypeScript
- Tailwind CSS
- Prisma + PostgreSQL
- Auth.js (NextAuth) credentials provider with JWT session cookies
- Zod input validation
- bcryptjs password hashing (cost 12)

## Local setup

1. Start the development Postgres instance (does not modify the existing
   `docker-compose.yml`):

   ```bash
   cd ..   # repository root
   docker compose -f docker-compose.cloud.yml up -d
   ```

2. Configure environment variables:

   ```bash
   cd web
   cp .env.example .env
   # Generate the server-only secrets:
   #   openssl rand -base64 32   # AUTH_SECRET
   #   openssl rand -base64 32   # APP_ENCRYPTION_KEY
   #   openssl rand -hex 32      # GATEWAY_KEY_PEPPER
   ```

3. Install dependencies and apply the initial migration:

   ```bash
   npm install
   npx prisma migrate dev
   ```

4. Start the app:

   ```bash
   npm run dev
   ```

5. Open <http://localhost:3000/signup>, create an account, then create an
   organization, a team, and a project from `/overview`.

## Production deployment

See [`../docs/deployment.md`](../docs/deployment.md) for Vercel + Neon + Upstash
+ Railway wiring. Use `web/.env.production.example` as the environment template,
and run `npm run db:deploy` against the Neon **direct** URL before deploying code
that needs a new schema.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string for control-plane data. |
| `AUTH_SECRET` | Auth.js signing secret. Server-only. Generate with `openssl rand -base64 32`. |
| `AUTH_URL` | Public URL of the web app, e.g. `http://localhost:3000`. |
| `APP_ENCRYPTION_KEY` | AES-256-GCM key for provider API keys at rest (base64 or 64-char hex, 32 bytes). Server-only. Required to save provider credentials. |
| `GATEWAY_KEY_PEPPER` | HMAC-SHA256 pepper for gateway API key hashes (16+ chars). Server-only. Changing it invalidates existing key hashes. |
| `AUDIT_INGEST_SECRET` | Server-to-server bearer secret (16+ chars) for `POST /api/internal/audit-events`. Server-only; ingestion returns `503` when unset. |
| `GATEWAY_HEALTH_URL` | Optional server-only URL of the gateway `/health` endpoint for the dashboard status card. Unset shows "Not configured". |
| `PRESIDIO_HEALTH_URL` | Optional server-only URL of the Presidio `/health` endpoint. Unset shows "Not configured". |

Never commit `.env`. Provider credentials, session secrets, and password hashes
are server-only.

## API routes

| Method | Route | Access |
| --- | --- | --- |
| `GET/POST` | `/api/auth/*` | Auth.js handlers (public). |
| `POST` | `/api/auth/signup` | Public account creation. |
| `GET` | `/api/session` | Authenticated: user + organizations/roles. |
| `GET` | `/api/orgs` | Authenticated: organizations for the current user. |
| `POST` | `/api/orgs` | Authenticated: create an org; creator becomes `owner`. |
| `GET` | `/api/teams?orgId=` | Authenticated: membership in the organization required. |
| `POST` | `/api/teams` | Authenticated + owner/admin membership in the target org. |
| `GET` | `/api/projects?orgId=` | Authenticated: membership required when `orgId` is supplied. |
| `POST` | `/api/projects` | Authenticated + owner/admin membership in the target org. |
| `GET/POST` | `/api/projects/:projectId/keys` | Project members (viewer read-only; member+ create). Raw key returned once on create. |
| `POST` | `/api/projects/:projectId/keys/:keyId/rotate` | Member+; revokes the old key and returns the new raw key once. |
| `POST` | `/api/projects/:projectId/keys/:keyId/revoke` | Member+; idempotent revoke. |
| `GET` | `/api/projects/:projectId/providers` | Project members; masked credentials only. |
| `PUT` | `/api/projects/:projectId/providers` | Owner/admin; upserts a provider credential or status/model. |
| `GET` | `/api/projects/:projectId/policy` | Project members; returns the stored or default policy. |
| `PUT` | `/api/projects/:projectId/policy` | Member+; PROMPT_INJECTION is always forced on. |
| `GET` | `/api/projects/:projectId/audit-events` | Project members; filtered, paginated metadata-only events. |
| `GET` | `/api/projects/:projectId/audit-events/export` | Project members; `format=csv` (default) or `json`, capped at 10,000 rows. |
| `POST` | `/api/internal/audit-events` | Server-to-server only; `Authorization: Bearer $AUDIT_INGEST_SECRET`. Appends events, `202` on success. |
| `GET` | `/api/projects/:projectId/usage?range=24h\|7d\|30d` | Project members; aggregated dashboard metrics, timeseries buckets, recent events. |
| `GET` | `/api/projects/:projectId/budget` | Project members; stored or default budget plus current-period usage. |
| `PUT` | `/api/projects/:projectId/budget` | Member+; upserts the budget (requests metric only in v1). |
| `GET` | `/api/projects/:projectId/loop` | Project members; stored or default loop protection plus blocked count and incident groups. |
| `PUT` | `/api/projects/:projectId/loop` | Member+; upserts loop settings (strict schema, no bypass fields). |

Unauthenticated control-plane requests return `401`. Authenticated requests
without sufficient role return `403`, and inaccessible or missing projects
return `404`. Request bodies are validated with strict Zod schemas.

## Data model

`User`, `Organization`, `Membership` (unique `org_id + user_id`, role enum),
`Team` (unique name per organization), `TeamMember`, and `Project` (environment
enum `dev | staging | prod`, optional team association).

Project security configuration adds:

- `GatewayApiKey` — HMAC-SHA256 `key_hash` + `key_prefix` + masked preview; raw
  key shown once. Rotate revokes the old key; revoke is idempotent.
- `ProviderCredential` — unique per `(project_id, provider)`, upstream key
  encrypted with AES-256-GCM (`APP_ENCRYPTION_KEY`), soft `active|disabled`
  status, masked preview only in the UI.
- `DlpPolicy` — unique per project, `redact|block`, confidence threshold,
  entity list, monotonically increasing `version`, `updated_by`.
  `prompt_injection_always_block` is pinned to true and PROMPT_INJECTION is
  forced into the entity list on every write.
- `ProjectBudget` — unique per project, `enabled`, period
  (`hourly | daily | monthly`), metric (`requests`), integer limit, warning
  thresholds JSON, `updated_by`. Postgres is the configuration source of truth;
  the gateway keeps the counter in Redis.
- `ProjectLoopProtection` — unique per project, `enabled`, counting window,
  repeat threshold, `block | cooldown` action, cooldown seconds, fingerprint
  dimensions JSON (`api_key | provider | model | prompt | tools`), model
  allowlist JSON, `updated_by`. Postgres is the configuration source of truth;
  the gateway keeps window/cooldown counters in Redis.

Migrations live in `prisma/migrations/`.

Audit logging adds:

- `AuditEvent` — append-only request metadata scoped to an organization and
  project: `request_id`, `api_key_id` (nullable, set null on key delete),
  provider/model, outcome enum (`allowed | redacted | blocked_pii |
  blocked_prompt_injection | blocked_dlp_unavailable | blocked_budget |
  blocked_loop | error`), status code,
  PII flag, DLP action, violation count, entity types, total/DLP/upstream
  latencies, an error code, an optional budget snapshot
  (`budget_period`, `budget_limit`, `budget_used`), and an optional loop
  snapshot (`loop_fingerprint`, `loop_action`, `loop_repeat_count`,
  `loop_window_seconds`, `loop_cooldown_until`). Raw prompts, responses, and
  PII values are never stored.

## Dashboard and usage

`/projects/:projectId/overview` is the project dashboard (first tab). It shows
KPI cards, a stacked requests-over-time chart, detections by entity, provider
and model breakdowns, the ten most recent events (linking into the audit
explorer), and a service-health card. Range switcher: `24h` (hourly buckets),
`7d` and `30d` (daily buckets); all boundaries are UTC.

Metrics are aggregated on demand from `audit_events` — there is no separate
counter table and no background job. `GET /api/projects/:projectId/usage`
returns the same payload for programmatic use. Nothing is cached
(`Cache-Control: no-store`).

When a project has no traffic, the dashboard shows setup CTAs for keys,
providers, and policy instead of empty charts. When a health URL is unset or
unreachable, the card shows "Not configured"/"Unreachable" and the page still
renders; a gateway-reported Presidio failure adds a fail-closed warning.

## Audit ingestion

The data plane posts batches (max 100 events) to
`POST /api/internal/audit-events`:

```bash
curl -X POST http://localhost:3000/api/internal/audit-events \
  -H "Authorization: Bearer $AUDIT_INGEST_SECRET" \
  -H 'Content-Type: application/json' \
  -d '{"events":[{"projectId":"<id>","requestId":"req_abc","outcome":"allowed","statusCode":200,"provider":"openai","model":"gpt-4.1-mini","latencyMs":120}]}'
```

`org_id` is derived server-side from the project, and any `apiKeyId` must
belong to that project. Duplicate `(project_id, request_id)` pairs are ignored,
so retries are safe. The endpoint is not session-based and is disabled (`503`)
unless `AUDIT_INGEST_SECRET` is set. Gateway runtime emission is wired in a
later phase; this phase provides storage, explorer, filters, and export.

## Checks

```bash
npm run lint
npm run typecheck
npm run test
npm run build
```

## Notes

- Sessions are HTTP-only cookies. In production (HTTPS) Auth.js uses secure
  cookie names and flags automatically.
- Password hashes are never selected by API routes or rendered in the UI.
- Project creation authorization is enforced server-side; the UI only reflects
  it.
- Gateway keys are hashed with HMAC-SHA256 + `GATEWAY_KEY_PEPPER`; only the
  masked preview is stored/listed.
- Provider API keys are encrypted at rest; decryption happens server-side only.
- Prompt injection is always blocked regardless of the redact/block setting.
- Audit events are metadata-only and append-only (no update/delete routes).
  Entity types and counts are shown; matched values and raw content are not.
- Audit exports are generated server-side, capped at 10,000 rows, and include
  filter metadata plus a generation timestamp.
- The data plane's cloud integration is opt-in via `CLOUD_MODE_ENABLED`; with
  it off, key authentication still comes from `gateway.yaml` and no
  Postgres/Redis connection is opened.

## Budgets and gateway cloud mode

`/projects/:projectId/budget` ("Budgets" tab) configures a per-project request
budget: enable toggle, period (`hourly | daily | monthly`), integer request
limit, and warning thresholds (default 50/80/90%). Members, admins, and owners
can edit; viewers see the same data read-only. The page shows current-period
usage, remaining requests, reset time, a linear forecast, and the count of
budget-blocked requests.

Enforcement lives in the gateway, not the dashboard:

- Postgres holds the budget config; Redis holds the counter. One Lua script
  checks the limit and increments atomically, so concurrent requests cannot
  overshoot.
- Counter keys are `occludra:budget:{projectId}:{period}:{bucket}` with a TTL
  ending shortly after each UTC boundary — usage resets without a cron job.
- Every admitted request counts, including requests later blocked by DLP. This
  prevents budget bypass via a flood of DLP-blocked traffic.
- Exhausted budgets return `429 budget_exhausted` before DLP and before any
  upstream call, with `x-occludra-budget: exceeded`, used/limit headers, and
  `Retry-After`.
- A Redis outage fails **open**: traffic proceeds with
  `x-occludra-budget: unavailable` and a warning log. Because those requests are
  audited but never counted in Redis, the dashboard can report slightly higher
  usage than the counter for the rest of that period. A Postgres outage in
  cloud mode fails **closed** for auth (`503 auth_unavailable`), never falling
  back to open mode.
- Changes made in the UI reach the gateway within the config cache TTL
  (default 30s).

The dashboard derives usage from `audit_events`, not Redis, so the web app needs
no Redis connection. Blocked requests appear as `blocked_budget` in the audit
explorer and the dashboard KPI cards.

## Loop protection and gateway cloud mode

`/projects/:projectId/loop` ("Loop protection" tab) configures per-project
recursive loop protection: enable toggle, counting window (10–3600s), repeat
threshold (2–100), action (`block | cooldown`), cooldown seconds, fingerprint
dimensions (`api_key | provider | model | prompt | tools`), and a model
allowlist. Members, admins, and owners can edit; viewers see the same data
read-only. The page shows the blocked count and grouped incidents for the
selected range.

Enforcement lives in the gateway, before budget admission, provider work, DLP,
and any upstream call:

- Postgres holds the loop config; Redis holds a per-fingerprint window counter
  and an optional cooldown key. One Lua script checks the cooldown, increments
  the window, and decides atomically.
- Fingerprints are HMAC-SHA256 hashes (shared `GATEWAY_KEY_PEPPER`, truncated to
  16 hex chars) over the selected dimensions. Prompt and tool content contribute
  hashes only; raw prompts, messages, and tool payloads never leave the gateway.
- The Nth matching request is the first blocked request (`repeatThreshold=5`
  allows four and blocks the fifth).
- Blocked requests return `429 loop_detected` with `x-occludra-loop:
  blocked | cooldown`, repeat/window headers, and `Retry-After`. `block` waits
  for the window to expire; `cooldown` keeps the fingerprint blocked for the
  configured cooldown.
- Loop-blocked requests are never admitted, so they do not consume budget and
  cost no provider tokens.
- A Redis or config outage fails **open** with `x-occludra-loop: unavailable`
  and a warning log. Postgres auth failures remain fail-closed (`503`).
- Model allowlist matches are exact and case-insensitive. No request header can
  bypass loop protection.
- Changes made in the UI reach the gateway within the shared config cache TTL
  (default 30s).

The control plane derives incidents from `blocked_loop` audit events grouped by
fingerprint; there is no separate incident table. The dashboard exposes a loop
card, a "Blocked — loop" KPI, and the audit explorer shows the loop snapshot.
Budget usage excludes `blocked_loop` because those requests were never admitted.

### Gateway environment (cloud mode)

These are server-side gateway variables, not `web/` variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `CLOUD_MODE_ENABLED` | `false` | Master switch. Off preserves self-hosted YAML behavior exactly. |
| `CLOUD_DATABASE_URL` | unset | Control-plane Postgres DSN (read keys and budgets). |
| `REDIS_URL` | unset | `redis://` or `rediss://` (Upstash-compatible). |
| `GATEWAY_KEY_PEPPER` | unset | Shared HMAC pepper; must match the web app. |
| `CONTROL_PLANE_URL` | unset | e.g. `https://app.yourdomain.com` for audit ingestion. |
| `AUDIT_INGEST_SECRET` | unset | Shared bearer secret for `POST /api/internal/audit-events`. |
| `BUDGET_CACHE_TTL_SECONDS` | `30` | In-process cache TTL for key, budget, and loop lookups. |
| `BUDGET_KEY_PREFIX` | `occludra:budget` | Redis key prefix for budget counters. |
| `LOOP_KEY_PREFIX` | `occludra:loop` | Redis key prefix for loop window/cooldown counters. |

`docker-compose.cloud.yml` starts the local Postgres and Redis used above.
