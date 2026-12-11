# Prompt 04 — Budget Enforcement (Phase 5)

## Goal
Add per-project request budgets that are enforced atomically by the gateway
**before** any upstream provider call, with Redis/Upstash as the shared counter
store, a control-plane settings UI/API, and `blocked_budget` audit events.
Preserve self-hosted mode exactly: with cloud mode disabled the gateway keeps
authenticating from `config/gateway.yaml` and never touches Postgres/Redis.

## What it read
- `AGENTS.md`
- `prompts/cloud-mvp-complete.md` (sections 12, 14, phases 5–7, security)
- `prompts/00-…` through `prompts/03-dashboard-and-usage.md`
- `proxy-api/app/main.py` (lifespan, middlewares, rate limiting)
- `proxy-api/app/auth.py`, `config.py`, `routers/proxy.py`, `models.py`, `log_utils.py`
- `web/prisma/schema.prisma` (keys, projects, audit events, outcomes)
- `web/src/lib/api-keys.ts`, `audit.ts`, `usage.ts`, `validators/audit.ts`
- `web/src/lib/services/audit-events.ts`, `usage.ts`, `project-access.ts`
- `docker-compose.cloud.yml`, `config/gateway.yaml`

## Scope decisions (proposed — confirm or overrule)

1. **Project-level request budgets only in v1.** No per-key or per-provider/model
   scopes yet; no spend/billing pricing, no invoices. Postgres table is shaped so
   scopes can be added later without rewriting counters.
2. **Metric = `requests` only in v1.** Tokens/spend are deferred: token counts
   are only known after the upstream responds, so enforcing them pre-call would
   be approximate. Schema keeps a `metric` enum with `requests` so adding
   `tokens` is a migration, not a redesign.
3. **Redis is the authoritative counter; Postgres is the config.** The dashboard
   derives usage from `audit_events` (same source as phase 4), not from Redis, so
   the web app needs no Redis connection.
4. **Pull cloud key auth forward.** Budgets are project-scoped, so the gateway
   must resolve a `gate_live_…` key to a project. This phase adds the minimal
   DB-backed key lookup behind `CLOUD_MODE_ENABLED`; provider-credential lookup
   and DLP policy lookup from the DB remain for phase 7.
5. **Pull audit emission forward.** Every request that reaches enforcement emits
   a metadata-only audit event to the existing
   `POST /api/internal/audit-events`, so `blocked_budget` is visible in the
   explorer/dashboard and phase 4 stops depending on seeded data.
6. **Fail-open on budget storage outages, fail-closed on auth outages.** If
   Redis is unavailable, log a warning, set a response header, and allow the
   request (an outage must not take all traffic down). If Postgres is unavailable
   in cloud mode, keys cannot be validated, so return `503` (never fall back to
   open mode).
7. **Budget mutation RBAC: member/admin/owner** (matches DLP policy); viewers
   read-only. Budget blocks are surfaced read-only.

## Data model

### Prisma (`web/prisma/schema.prisma`)

```prisma
enum BudgetPeriod {
  hourly
  daily
  monthly
}

enum BudgetMetric {
  requests
}

model ProjectBudget {
  id                       String       @id @default(cuid())
  projectId                String       @unique @map("project_id")
  enabled                  Boolean      @default(false)
  period                   BudgetPeriod @default(daily)
  metric                   BudgetMetric @default(requests)
  limitValue               Int          @map("limit_value")
  warningThresholdsJson    Json         @default("[50,80,90]") @map("warning_thresholds_json")
  updatedBy                String?      @map("updated_by")
  createdAt                DateTime     @default(now()) @map("created_at")
  updatedAt                DateTime     @updatedAt @map("updated_at")

  project Project @relation(fields: [projectId], references: [id], onDelete: Cascade)

  @@map("project_budgets")
}
```

Add to `Project`: `budget ProjectBudget?`.

Defaults when no row exists: `enabled=false`, `period=daily`,
`metric=requests`, `limitValue=1000`, thresholds `[50,80,90]`, `isDefault=true`
(mirrors the DLP policy default pattern).

### Audit events

- Add `blocked_budget` to the `AuditOutcome` enum.
- Add nullable snapshot columns: `budget_period TEXT`, `budget_limit INTEGER`,
  `budget_used INTEGER` (+ `budgetMetric` only if it is ever not `requests`).
- Extend `auditIngestSchema` with optional `budgetPeriod`/`budgetLimit`/
  `budgetUsed` (`budgetPeriod` restricted to `hourly|daily|monthly`).
- Migration note: `ALTER TYPE "AuditOutcome" ADD VALUE 'blocked_budget'` must be
  verified in its own migration step on Postgres 16.

## Counter design (gateway)

- Key: `occludra:budget:{projectId}:{period}:{bucket}` (prefix configurable).
- Buckets (UTC): `hourly → YYYYMMDDHH`, `daily → YYYYMMDD`, `monthly → YYYYMM`.
- TTL: seconds until the next UTC boundary + 300s; the key disappears on its
  own, no cron/reset job.
- Atomic admission (Lua, one round trip):

```lua
local current = tonumber(redis.call("GET", KEYS[1]) or "0")
local limit = tonumber(ARGV[1])
if current >= limit then return -1 end
local next = redis.call("INCR", KEYS[1])
if next == 1 then redis.call("EXPIRE", KEYS[1], tonumber(ARGV[2])) end
return next
```

- `-1` ⇒ blocked (`used` stays at the limit). Any admitted request increments,
  including requests later blocked by DLP: the budget gates gateway/provider
  admission, and this prevents abuse via DLP-blocked floods. Document this in
  the budget UI copy.
- Counter loss/eviction resets usage; acceptable for MVP and documented.
- Shared period/TTL logic lives in `proxy-api/app/budget.py` with unit tests;
  TS mirrors it only for display. Add identical UTC vectors to both test suites.

## Gateway runtime (`proxy-api/`)

### Feature flags / env

| Variable | Default | Purpose |
| --- | --- | --- |
| `CLOUD_MODE_ENABLED` | `false` | Master switch; when false all new paths are skipped. |
| `CLOUD_DATABASE_URL` | unset | Postgres DSN (control-plane DB). |
| `REDIS_URL` | unset | `redis://` or `rediss://` (Upstash). |
| `GATEWAY_KEY_PEPPER` | unset | Shared HMAC pepper; must match the web app. |
| `CONTROL_PLANE_URL` | unset | e.g. `https://app.yourdomain.com` for audit ingestion. |
| `AUDIT_INGEST_SECRET` | unset | Shared bearer secret for ingestion. |
| `BUDGET_CACHE_TTL_SECONDS` | `30` | Config cache TTL (key + budget rows). |

Cloud mode requires `CLOUD_DATABASE_URL` + `GATEWAY_KEY_PEPPER`; if either is
missing at startup, log an error and keep cloud paths disabled (self-hosted
behavior unchanged).

### Modules

- `app/cloud_auth.py`
  - Compute `HMAC-SHA256(pepper, raw_key).hexdigest()` and look up
    `gateway_api_keys.key_hash` where `status='active'`.
  - Return `{api_key_id, project_id, name}`; `None` if unknown/revoked.
  - Cache the result in-process for `BUDGET_CACHE_TTL_SECONDS`, keyed by
    SHA-256 of the raw key (never the raw key). Update `last_used_at` at most
    once per 5 minutes, fire-and-forget.
  - On database errors raise a typed `CloudUnavailable`; the router maps it to
    `503 {"error":"auth_unavailable"}`.
- `app/budget.py`
  - `BudgetConfig` dataclass and `BudgetStore` protocol (test seam).
  - `PostgresBudgetLoader` (cached) and `RedisBudgetStore` using
    `redis.asyncio` + the Lua script.
  - `check_and_increment(project_id, config) -> BudgetDecision` with
    `allowed`, `used`, `limit`, `period_start`, `period_end`, `available`.
  - On Redis failure return `allowed=True, available=False` (fail-open) and log
    `budget_store_unavailable`.
  - Disabled budget ⇒ no Redis call at all.
- `app/audit_sink.py`
  - Best-effort `emit(event)` posting one event to
    `{CONTROL_PLANE_URL}/api/internal/audit-events` with the bearer secret;
    2s timeout, bounded queue, dropped-count logging, never raises into the
    request path. Disabled when `CONTROL_PLANE_URL`/secret are unset.
  - Builds metadata only: request id, project id, masked key id (internal
    `api_key_id`, not the raw key), provider/model, outcome, status, PII flags,
    entity types, violation count, latencies, error code, budget snapshot.
- `app/main.py`
  - Create/close the `asyncpg` pool and Redis client in `lifespan` when cloud
    mode is on; store on `app.state`.
- `proxy-api/requirements.txt`
  - Add `asyncpg` and `redis` (`redis.asyncio`). No ORM.

### Request ordering (`routers/proxy.py`)

1. rate limit (existing middleware) → 2. auth (YAML or cloud) →
3. budget admission (cloud only, if enabled) → 4. DLP scan →
5. upstream → 6. audit emit.

Budget block response (before DLP/upstream):

- `429` with the existing `HTTPException(detail={...})` shape:
  `{"detail":{"error":"budget_exhausted","message":"Project request budget exhausted. Retry after the period resets.","period":"daily","limit":100,"used":100,"reset_at":"…"}}`
- Headers: `x-request-id`, `x-occludra-budget: exceeded`,
  `x-occludra-budget-used`, `x-occludra-budget-limit`, `Retry-After`.
- When the store is unavailable: header `x-occludra-budget: unavailable`, request
  proceeds, audit event keeps the normal outcome with `error_code=null`.

Audit emission: emit exactly one event per request, including `blocked_budget`,
using status codes 200/400/429/5xx as appropriate and `outcome` mapping
(`allowed`, `redacted`, `blocked_pii`, `blocked_prompt_injection`,
`blocked_dlp_unavailable`, `blocked_budget`, `error`). Streaming requests emit
when the stream finishes; token counts are not recorded in v1.

## Control-plane API (`web/`)

- `GET /api/projects/:projectId/budget`
  - Viewer+; returns stored or default config plus derived usage for the current
    period: `used`, `remaining`, `percentUsed`, `periodStart`, `periodEnd`,
    `forecast`, `warningLevel` (null/50/80/90/100), `isDefault`.
  - Usage = count of `audit_events` for the project in the period with
    `outcome != blocked_budget` (blocked attempts do not consume the counter).
- `PUT /api/projects/:projectId/budget`
  - Member+; strict Zod schema, no extra keys.
  - `enabled` boolean, `period` enum, `limitValue` integer `1..10_000_000`,
    `warningThresholds` array of unique integers `1..99`, max 4, ascending,
    always containing 100 implicitly in the UI.
  - Upsert with `updatedBy`, increment a `version` only if useful (keep simple:
    `updatedAt` is enough; no history in v1).
- Service `web/src/lib/services/budgets.ts`; validator
  `web/src/lib/validators/budget.ts`; usage helper in `web/src/lib/budget.ts`
  (pure period math + forecast, unit-tested).
- Extend `parseAuditFilters`/labels/badges for `blocked_budget`; dashboard usage
  totals gain `blockedBudget` (counted in `blockedTotal`/block rate, with its own
  KPI card).

## UI (`web/`)

- New project tab **Budgets** (`/projects/:projectId/budget`), between DLP policy
  and Audit.
- Form: enable toggle, period select (hourly/daily/monthly), metric (fixed
  "Requests"), limit input, warning thresholds (default 50/80/90), Save.
  Viewers see the same data read-only.
- Usage panel: progress bar (`used/limit`), remaining, percent, reset time,
  forecast for the current period, warning banner at the highest crossed
  threshold, "Counts every admitted gateway request" note, `isDefault` hint.
- Dashboard: add a **Budget** status card (used/limit, reset, warning) in the
  right column and a `Blocked · budget` KPI; audit explorer gains the outcome
  filter/badge and detail drawer budget snapshot.
- Empty state: "No budget set" with CTA, matching the policy page pattern.

## Files that will change

**Control plane**
- Modify: `web/prisma/schema.prisma`, new migration under `web/prisma/migrations/`
- Create: `web/src/lib/budget.ts`, `web/src/lib/budget.test.ts`,
  `web/src/lib/validators/budget.ts`, `web/src/lib/services/budgets.ts`
- Create: `web/src/app/api/projects/[projectId]/budget/route.ts`
- Create: `web/src/app/(app)/projects/[projectId]/budget/{page.tsx,loading.tsx}`
- Create: `web/src/components/app/budget-form.tsx`,
  `web/src/components/app/budget-usage-card.tsx`,
  `web/src/components/dashboard/budget-card.tsx`
- Modify: `web/src/lib/audit-outcomes.ts`, `web/src/lib/audit-query.ts`,
  `web/src/lib/audit.ts`, `web/src/lib/validators/audit.ts`,
  `web/src/lib/usage.ts`, `web/src/lib/services/usage.ts`,
  `web/src/components/dashboard/metric-cards.tsx`,
  `web/src/components/dashboard/outcome-chart.tsx`,
  `web/src/components/audit/audit-table.tsx`,
  `web/src/components/app/project-tabs.tsx`
- Modify: `web/README.md`, `web/.env.example` (no new web env required;
  document gateway-side vars)

**Data plane**
- Create: `proxy-api/app/cloud_auth.py`, `proxy-api/app/budget.py`,
  `proxy-api/app/audit_sink.py`
- Modify: `proxy-api/app/main.py`, `proxy-api/app/routers/proxy.py`,
  `proxy-api/app/config.py`, `proxy-api/requirements.txt`
- Modify: `docker-compose.cloud.yml` (add Redis 7 + healthcheck + env docs)
- Add: `proxy-api/tests/test_budget.py`, `test_cloud_auth.py`,
  `test_audit_sink.py`; update `test_proxy.py` for flag-off regression

## Security requirements
- Look up keys by HMAC hash; never log or store raw keys. `GATEWAY_KEY_PEPPER`,
  DB/Redis URLs, and ingest secrets stay server-only.
- Cloud auth failure ⇒ `403`; cloud infra failure ⇒ `503`; never open mode in
  cloud mode.
- Budget outage ⇒ fail-open, visible via header/log; never fail into an
  allow-without-counter silently.
- Audit payloads stay metadata-only; budget snapshot only (period/limit/used),
  never prompt content.
- Redis keys are derived from server-side IDs only; no user-controlled key
  fragments.
- Preserve rate limiting, payload guard, DLP fail-closed, and
  prompt-injection-always-block ordering.
- Do not weaken existing self-hosted behavior when `CLOUD_MODE_ENABLED=false`.

## Out of scope
- Token/spend budgets, pricing tables, billing/invoices/Stripe.
- Per-key or per-provider/model budget scopes; budget history/versioning.
- Loop protection (phase 6), DB-backed DLP/provider lookup (phase 7),
  Upstash-specific REST client (plain Redis protocol only).
- Redis cluster/Sentinel tuning, multi-region counters, alert webhooks.

## Acceptance criteria
- With cloud mode off, all existing gateway tests and self-hosted compose flows
  pass unchanged (YAML auth, DLP, rates).
- With cloud mode on, a `gate_live_…` key authenticates against Postgres; revoked
  or unknown keys get `403`.
- A disabled or absent budget never blocks and never touches Redis.
- With `limit=3/hour`, the first 3 admitted requests succeed; the 4th returns
  `429 budget_exhausted` before DLP/upstream, with used/limit/reset headers.
- Counter keys expire at the UTC period boundary; usage resets without a job.
- `blocked_budget` audit events are ingested, filterable, and visible with the
  budget snapshot; dashboard shows the budget card and blocked-budget KPI.
- Concurrent requests cannot exceed the request limit (Lua admission).
- Redis outage allows traffic with `x-occludra-budget: unavailable`; Postgres
  outage returns `503` instead of open mode.
- Changing the budget in the UI takes effect within the cache TTL (≤30s).
- No secret, raw key, prompt, or PII value appears in responses, logs, or audit.

## Checks to run
```bash
cd web && npm run lint
cd web && npm run typecheck
cd web && npm run test
cd web && npm run build
cd /home/ctech/code/gateway && python3 -m pytest -q proxy-api/tests
cd /home/ctech/code/gateway && docker compose -f docker-compose.cloud.yml config
```

New tests:
- Python: period bucket/TTL vectors, Lua decision with a fake store, disabled
  budget, fail-open behavior, cloud auth hash lookup/403/503, audit sink payload
  shape + non-blocking failure, flag-off regression.
- TS: budget validator bounds/thresholds, period/forecast math, outcome label
  and filter inclusion, usage totals with `blockedBudget`.

## How to verify
1. `docker compose -f docker-compose.cloud.yml up -d` (Postgres + Redis), run
   `npx prisma migrate dev`, start `web`.
2. In the UI create a project key and set a budget: hourly, limit 3, enabled.
3. Run the gateway with:
   `CLOUD_MODE_ENABLED=true CLOUD_DATABASE_URL=<same DB> REDIS_URL=redis://localhost:6379/0 GATEWAY_KEY_PEPPER=<same> CONTROL_PLANE_URL=http://localhost:3000 AUDIT_INGEST_SECRET=<same>`
   (provider keys still come from `gateway.yaml` in this phase; use a real or
   mocked provider).
4. Send 4 requests with the generated key → 3 succeed, 4th `429` with
   `x-occludra-budget-*`; confirm nothing was forwarded upstream for the 4th.
5. Open Audit → filter `blocked_budget`; open the dashboard → budget card shows
   3/3 used and the blocked-budget KPI.
6. Disable the budget → requests pass immediately (within cache TTL); redis keys
   are gone after the hour/period boundary.
7. Stop Redis → requests still pass with `x-occludra-budget: unavailable`; stop
   Postgres → `503 auth_unavailable`.
8. Disable cloud mode and re-run `pytest` + a self-hosted compose request to
   confirm no behavior change.

## Open questions
1. Requests-only metric for v1 (recommended) — or include best-effort token
   budgets now?
2. Fail-open on Redis outage (recommended) — or fail-closed?
3. Budget editing for members (recommended, matches DLP) — or admins only?
