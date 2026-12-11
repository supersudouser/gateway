# Prompt 06 — Recursive Loop Protection (Phase 6)

## Goal
Add per-project recursive loop protection: the gateway fingerprints each request,
counts repeats in a Redis window, and blocks (or cools down) repeated requests
**before** any budget, DLP, or upstream work, emitting a `blocked_loop` audit
event with a metadata-only snapshot. The control plane gets settings, incidents,
and dashboard visibility. Self-hosted mode is unchanged: with cloud mode off the
gateway keeps authenticating from `config/gateway.yaml` and never touches
Postgres/Redis.

Billing and plans remain out of scope (deferred to `prompts/05-billing-and-plans.md`
after the MVP is finished).

## What it read
- `AGENTS.md`
- `prompts/cloud-mvp-complete.md` (sections 13–14, phases 6–7, security)
- `prompts/04-budget-enforcement.md` (approved patterns: Redis Lua, cloud runtime,
  audit sink, fail-open/fail-closed, project settings UI)
- `proxy-api/app/main.py`, `config.py`, `cloud_runtime.py`, `cloud_auth.py`,
  `budget.py`, `audit_sink.py`, `routers/proxy.py`, `models.py`
- `web/prisma/schema.prisma` (projects, budgets, audit events/outcomes)
- `web/src/lib/budget.ts`, `usage.ts`, `audit.ts`, `audit-query.ts`,
  `validators/audit.ts`
- `web/src/lib/services/budgets.ts`, `audit-events.ts`, `usage.ts`,
  `project-access.ts`
- `web/src/components/app/budget-form.tsx`, `budget-usage-card.tsx`,
  `project-tabs.tsx`, `web/src/components/dashboard/*`,
  `web/src/components/audit/*`
- `docker-compose.cloud.yml`, `web/.env.example`, `.env.example`

## Scope decisions (proposed — confirm or overrule)

1. **Project-level settings only in v1.** One loop-protection config per project;
   no per-key/per-provider overrides. The schema leaves room for scopes later.
2. **Fingerprint dimensions are configurable:** `api_key`, `provider`, `model`,
   `prompt`, `tools`. Default dimensions: `api_key`, `provider`, `model`,
   `prompt`. Prompt and tools contribute **hashes**, never raw text. `tools` only
   contributes when the request has tool/function definitions.
3. **Ordering: auth → loop check → budget → provider validation → DLP → upstream.**
   Rationale: a runaway loop must be stopped before it burns budget, and
   loop-blocked requests are not "admitted", so they must not consume budget.
   This also matches the phase-5 rule that only admitted requests count.
4. **Two actions:** `block` (blocked while the window remains) and `cooldown`
   (after the threshold, blocked for a configurable cooldown, independent of the
   window). Both return `429 loop_detected` before any other work.
5. **Fail-open on loop storage/config outages**, consistent with budgets: allow
   traffic with `x-occludra-loop: unavailable` and a warning log. Auth/Postgres
   unavailability still fails closed with `503` (phase 5 behavior).
6. **Allowlist is model names only in v1**, exact case-insensitive matches from
   the control plane. No request header can bypass loop protection.
7. **No incident table in v1.** Incidents are derived from `blocked_loop`
   audit events (grouped by fingerprint), like budgets derive usage from audit
   events. Audit stays append-only and metadata-only.
8. **RBAC:** member/admin/owner can edit; viewers read-only, same as budgets.
9. **Reuse the phase-5 config cache**: `BUDGET_CACHE_TTL_SECONDS` (default 30s)
   also bounds loop config caching; no new web env vars.

## Data model

### Prisma (`web/prisma/schema.prisma`)

```prisma
enum LoopAction {
  block
  cooldown
}

model ProjectLoopProtection {
  id                       String     @id @default(cuid())
  projectId                String     @unique @map("project_id")
  enabled                  Boolean    @default(false)
  windowSeconds            Int        @default(60) @map("window_seconds")
  repeatThreshold          Int        @default(5) @map("repeat_threshold")
  action                   LoopAction @default(block)
  cooldownSeconds          Int        @default(300) @map("cooldown_seconds")
  fingerprintDimensionsJson Json      @default("[\"api_key\",\"provider\",\"model\",\"prompt\"]") @map("fingerprint_dimensions_json")
  allowlistModelsJson      Json       @default("[]") @map("allowlist_models_json")
  updatedBy                String?    @map("updated_by")
  createdAt                DateTime   @default(now()) @map("created_at")
  updatedAt                DateTime   @updatedAt @map("updated_at")

  project Project @relation(fields: [projectId], references: [id], onDelete: Cascade)

  @@map("project_loop_protection")
}
```

Add `loopProtection ProjectLoopProtection?` to `Project`.

Defaults when no row exists: `enabled=false`, `windowSeconds=60`,
`repeatThreshold=5`, `action=block`, `cooldownSeconds=300`, dimensions as above,
allowlist `[]`, `isDefault=true`.

### Audit events

- Add `blocked_loop` to the `AuditOutcome` enum (new migration value).
- Add nullable snapshot columns:
  - `loop_fingerprint TEXT` (truncated HMAC hash, e.g. 16 hex chars),
  - `loop_action TEXT` (`block|cooldown`),
  - `loop_repeat_count INTEGER`,
  - `loop_window_seconds INTEGER`,
  - `loop_cooldown_until TIMESTAMPTZ NULL`.
- Extend `auditIngestSchema` with optional `loopFingerprint` (hex, ≤64),
  `loopAction` (`block|cooldown`), `loopRepeatCount` (int ≥0),
  `loopWindowSeconds` (int >0), `loopCooldownUntil` (ISO datetime).
- Never include the normalized prompt or any message content.

## Fingerprinting (gateway)

- Pure helper module `proxy-api/app/loop_protection.py`:
  - `normalize_messages(messages) -> str`: join `role:content` with `\n`; string
    content trimmed, internal whitespace runs collapsed to one space; list
    content contributes text parts only, in order; tool/function payloads are
    JSON-serialized with sorted keys. No lowercasing (case can be meaningful).
  - `build_fingerprint(project_id, api_key_id, provider, model, normalized_prompt,
    tools_json, dimensions, pepper) -> str`: build a deterministic `\x1f`-joined
    string from the selected dimensions, HMAC-SHA256 with
    `GATEWAY_KEY_PEPPER` (reuse; no new secret), return the first 16 hex chars.
  - `prompt` dimension contributes `HMAC(normalized_prompt)`; `tools` contributes
    `HMAC(canonical tools JSON)` only when tools exist. Raw content never leaves
    the function.
- TS mirrors only the **display** helpers (labels, window/cooldown formatting,
  incident grouping); it never computes fingerprints.
- Unit vectors shared between Python and TS tests for formatting/grouping only.

## Redis design (gateway)

- Window key: `occludra:loop:{projectId}:{fingerprint}`; `INCR` + `EXPIRE
  windowSeconds` on first increment (window starts at the first repeat).
- Cooldown key: `occludra:loop:cooldown:{projectId}:{fingerprint}` with
  `SET … EX cooldownSeconds` once the threshold is reached when
  `action=cooldown`.
- One Lua round trip checks cooldown, increments the window, and decides:

```lua
local cooldown_ttl = redis.call("TTL", KEYS[2])
if cooldown_ttl > 0 then
  return { 1, tonumber(redis.call("GET", KEYS[1]) or "0"), cooldown_ttl }
end
local count = redis.call("INCR", KEYS[1])
if count == 1 then redis.call("EXPIRE", KEYS[1], tonumber(ARGV[2])) end
if count >= tonumber(ARGV[1]) then
  if ARGV[3] == "cooldown" then
    redis.call("SET", KEYS[2], "1", "EX", tonumber(ARGV[4]))
  end
  return { 1, count, redis.call("TTL", KEYS[1]) }
end
return { 0, count, 0 }
```

- Threshold semantics: the Nth repeat (`count >= repeatThreshold`) is the first
  blocked request; `repeatThreshold=5` allows 4 and blocks the 5th.
- `block` ⇒ retry after the window TTL; `cooldown` ⇒ retry after the cooldown
  TTL. Both return the count used by the snapshot/headers.
- Disabled config or model allowlist ⇒ no Redis call.
- Redis config/outage ⇒ `allowed=True, available=False` (fail-open), logged as
  `loop_store_unavailable`; a config-loader error logs
  `loop_config_unavailable` and fails open.

## Gateway runtime (`proxy-api/`)

### Modules

- `app/loop_protection.py`
  - `LoopConfig` dataclass, `LoopDecision` dataclass (`applied`, `allowed`,
    `action`, `count`, `threshold`, `window_seconds`, `cooldown_until`,
    `available`).
  - `PostgresLoopLoader` (cached like `PostgresBudgetLoader`) reading
    `project_loop_protection`.
  - `RedisLoopStore` wrapping the Lua script.
  - `LoopService.check(project_id, api_key_id, provider, model, messages, tools)
    -> LoopDecision`; disabled/missing config and allowlisted models short-circuit.
  - `build_fingerprint`/normalization helpers with unit tests.
- `cloud_runtime.py`: build the loop loader/store/service on the existing pool and
  Redis client; expose `loop_service` on `CloudRuntime`; close unchanged.
- `audit_sink.py`: accept the loop snapshot fields in `build_audit_event`.
- `config.py`: no new required env; reuse `GATEWAY_KEY_PEPPER`,
  `BUDGET_CACHE_TTL_SECONDS`, and add `LOOP_KEY_PREFIX` (default
  `occludra:loop`, optional).
- `routers/proxy.py`: after auth and provider/model name resolution, run the loop
  check before budget admission. On block:
  - `429` with `{"detail":{"error":"loop_detected","message":"Repeated request
    blocked by loop protection.","action":"block|cooldown","repeats":5,
    "window_seconds":60,"retry_after_seconds":42}}`.
  - Headers: `x-request-id`, `x-occludra-loop: blocked|cooldown`,
    `x-occludra-loop-count`, `x-occludra-loop-limit`, `Retry-After`.
  - On Redis outage: `x-occludra-loop: unavailable`, request proceeds to budget.
  - Emit exactly one `blocked_loop` audit event with the loop snapshot and no
    prompt content.
- `main.py`: generalize the response-header injection from phase 5 so both budget
  and loop headers survive error responses (e.g. `request.state.response_headers`
  merged by `RequestContextMiddleware`); keep the existing budget header names.

### Request ordering (`routers/proxy.py`)

1. rate limit (existing) → 2. auth (YAML or cloud) → 3. resolve requested
   provider/model names → 4. loop check (cloud only) → 5. budget admission →
   6. provider validation/credentials → 7. DLP → 8. upstream → 9. one audit emit.

Streaming requests run the loop check from the request body before the stream
starts and emit the audit event once the stream finishes.

## Control-plane API (`web/`)

- `GET /api/projects/:projectId/loop?range=24h|7d|30d`
  - Viewer+; returns stored/default config (`isDefault`), plus `blockedCount` and
    grouped incidents for the range:
    `{ fingerprint, action, provider, model, apiKeyId, repeats, firstSeen,
    lastSeen, windowSeconds }`, newest first, capped (e.g. 50 groups).
  - Incidents = `blocked_loop` audit events grouped by `loopFingerprint`; no new
    incident table.
- `PUT /api/projects/:projectId/loop`
  - Member+; strict Zod schema, no extra keys.
  - `enabled` boolean, `windowSeconds` int `10..3600`, `repeatThreshold` int
    `2..100`, `action` enum, `cooldownSeconds` int `30..86400` (required only
    when action is `cooldown`; store a sane default otherwise),
    `fingerprintDimensions` array (non-empty, unique, subset of the five),
    `allowlistModels` array of unique trimmed strings (1..120 chars, max 50).
  - Upsert with `updatedBy`; no history/version in v1.
- Service `web/src/lib/services/loop-protection.ts`; validator
  `web/src/lib/validators/loop-protection.ts`; pure helpers in
  `web/src/lib/loop-protection.ts` (labels, formatting, incident grouping).
- Extend audit outcomes/labels/badges/filters for `blocked_loop`; extend
  `audit.ts`/`validators/audit.ts`/`services/audit-events.ts` with loop fields and
  CSV columns.
- Usage: add `blockedLoop` to totals/series (folded into `blockedTotal` and block
  rate); exclude `blocked_loop` (like `blocked_budget`) from budget usage counts
  because loop-blocked requests were never admitted.

## UI (`web/`)

- New project tab **Loop protection** after **Budgets**
  (`/projects/:projectId/loop`).
- Form: enable toggle, window seconds, repeat threshold, action
  (`block|cooldown`), cooldown seconds (shown for cooldown), fingerprint
  dimension checkboxes (`API key`, `Provider`, `Model`, `Prompt`, `Tools`), model
  allowlist chips/textarea, Save. Viewers see it read-only.
- Panel: blocked count for the selected range, grouped incident table
  (short fingerprint, model/provider, repeats, first/last seen, action), empty
  state "Loop protection is off" / "No loops detected", and a note that
  fingerprints are one-way hashes.
- Dashboard: **Loop protection** card in the right column (enabled, threshold /
  window, blocked count) and a `Blocked · loop` KPI card; audit explorer gains the
  outcome filter/badge and a detail-drawer loop snapshot (fingerprint, action,
  repeats, window, cooldown until).
- Copy must state that loop blocks happen before budget/DLP/upstream and before
  any provider cost.

## Files that will change

**Control plane**
- Modify: `web/prisma/schema.prisma`, new migration under `web/prisma/migrations/`
- Create: `web/src/lib/loop-protection.ts`,
  `web/src/lib/loop-protection.test.ts`,
  `web/src/lib/validators/loop-protection.ts`,
  `web/src/lib/services/loop-protection.ts`
- Create: `web/src/app/api/projects/[projectId]/loop/route.ts`
- Create: `web/src/app/(app)/projects/[projectId]/loop/{page.tsx,loading.tsx}`
- Create: `web/src/components/app/loop-protection-form.tsx`,
  `web/src/components/app/loop-incidents-card.tsx`,
  `web/src/components/dashboard/loop-card.tsx`
- Modify: `web/src/lib/audit-outcomes.ts`, `audit.ts`, `audit-query.ts`,
  `validators/audit.ts`, `usage.ts`, `services/audit-events.ts`,
  `services/usage.ts`, `services/budgets.ts` (exclude `blocked_loop`),
  `components/app/project-tabs.tsx`, `components/dashboard/metric-cards.tsx`,
  `components/dashboard/outcome-chart.tsx`, `components/audit/audit-table.tsx`,
  `components/audit/audit-filters.tsx`
- Modify: `web/README.md`, `web/.env.example` (no new web env required)

**Data plane**
- Create: `proxy-api/app/loop_protection.py`
- Modify: `proxy-api/app/cloud_runtime.py`, `audit_sink.py`, `config.py`,
  `routers/proxy.py`, `main.py`
- Modify: `docker-compose.cloud.yml`/`.env.example` docs only (Redis already
  exists from phase 5; add `LOOP_KEY_PREFIX` documentation)
- Add: `proxy-api/tests/test_loop_protection.py`, `test_fingerprint.py` (or one
  combined module); update `test_proxy.py` for block/cooldown/fail-open/off cases

## Security requirements
- Fingerprints are HMAC-SHA256 of normalized content with `GATEWAY_KEY_PEPPER`;
  never store or log raw prompts, messages, tool payloads, or PII.
- Audit/response payloads carry only the truncated fingerprint, action, counts,
  window, and cooldown; never content.
- Redis keys contain only server-side IDs and the hex fingerprint; no
  user-controlled fragments.
- Loop protection cannot be bypassed with request headers; only control-plane
  config (allowlist) exempts models.
- Loop check failure is fail-open and visible (`x-occludra-loop: unavailable`);
  auth/DB failure remains fail-closed (`503`).
- Preserve rate limiting, payload guard, DLP fail-closed, and
  prompt-injection-always-block behavior.
- Do not weaken phase-5 budget ordering or counters; loop-blocked requests must
  not consume budget.
- With `CLOUD_MODE_ENABLED=false`, no loop code path runs and self-hosted
  behavior is unchanged.

## Out of scope
- Per-key/per-provider scopes, cross-project/global loop detection, tool-signature
  fingerprinting beyond the optional `tools` dimension.
- Automatic incident resolution, alert webhooks, SIEM export.
- Distributed loop-protection tuning, Redis cluster/Sentinel, multi-region.
- Billing/plans (separate post-MVP prompt), token/spend budgets.

## Acceptance criteria
- Cloud mode off: existing gateway tests, YAML auth, DLP, rates, and self-hosted
  compose behavior pass unchanged.
- Disabled or absent config never blocks and never touches Redis.
- With `threshold=3`, `window=60`, `action=block`: requests 1–2 pass; the 3rd and
  subsequent identical fingerprints return `429 loop_detected` before budget,
  DLP, or upstream, with `x-occludra-loop*` and `Retry-After`; after the window
  expires the fingerprint is admitted again.
- `action=cooldown`: after the threshold, the same fingerprint stays blocked for
  the cooldown even after the window expires; others are unaffected.
- Changing any configured dimension changes the fingerprint (new bucket);
  excluded dimensions do not.
- Allowlisted models bypass the loop check.
- `blocked_loop` events are ingested, filterable, and visible with the loop
  snapshot; dashboard shows the loop card, `Blocked · loop` KPI, and grouped
  incidents; budget usage ignores `blocked_loop`.
- Redis outage allows traffic with `x-occludra-loop: unavailable`; Postgres auth
  outage returns `503`.
- UI changes reach the gateway within the 30s cache TTL.
- No raw prompt/PII/secret appears in responses, logs, Redis, or audit storage.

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
- Python: normalization/fingerprint vectors (dimension inclusion, whitespace,
  tools), window threshold/TTL, cooldown TTL, disabled/allowlist short-circuits,
  fail-open, audit snapshot shape, proxy block/cooldown/unavailable/off cases.
- TS: validator bounds and dimension subsets, incident grouping, label/filter
  inclusion, usage totals with `blockedLoop`, budget usage excluding
  `blocked_loop`.

## How to verify
1. `docker compose -f docker-compose.cloud.yml up -d`; run `npx prisma migrate
   dev`; start `web` and the gateway in cloud mode (same env as phase 5).
2. Create a key, enable loop protection: window 60s, threshold 3, action `block`.
3. Send 3 identical requests in one minute → first two admitted (or fail at
   provider credentials as in phase 5), third `429 loop_detected`; verify no
   budget counter increment for the blocked request.
4. Change one dimension (e.g. remove `prompt`), confirm different prompts now
   share a fingerprint; switch to `cooldown` and verify the block outlives the
   window.
5. Audit → filter `blocked_loop`; dashboard → loop card, KPI, incidents table.
6. Stop Redis → requests pass with `x-occludra-loop: unavailable`; stop Postgres →
   `503 auth_unavailable`.
7. Disable loop protection → requests pass immediately (within cache TTL).
8. Disable cloud mode and rerun `pytest` + a self-hosted compose request.

## Open questions (recommended defaults)
1. Loop check before budget (recommended) vs budget first.
2. Default dimensions `api_key/provider/model/prompt` (recommended), with `tools`
   opt-in.
3. Allowlist by model name (recommended) vs key ID; model names are enough for
   health checks and shared integrations.
4. Threshold blocks the Nth repeat (recommended); `block` waits for window expiry,
   `cooldown` waits for the cooldown.
5. Incident grouping from audit events (recommended) instead of a new table.
