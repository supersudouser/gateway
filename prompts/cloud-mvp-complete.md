# Prompt — Occludra Cloud MVP (Complete Build)

## Goal
Build the Occludra Cloud MVP: a hosted multi-tenant control plane around the existing Occludra AI Security Gateway, with login/signup, organizations/teams/projects, a web dashboard, persistent audit storage + audit log UI, audit reports, distributed budget enforcement, and recursive loop protection. Preserve the existing self-hosted gateway data-plane behavior (DLP scan/redact/block, prompt-injection blocking, fail-closed on Presidio errors, multi-provider routing).

## What it read
- `AGENTS.md` (project rules, boundaries, security requirements)
- `README.md` (product behavior and self-hosted architecture)
- `docker-compose.yml`, `.env.example` (current runtime/config)
- `config/gateway.yaml`, `config/providers.json` (current config shapes)
- `proxy-api/app/main.py`, `proxy-api/app/routers/proxy.py`, `proxy-api/app/auth.py`, `proxy-api/app/config.py`, `proxy-api/app/dlp.py`, `proxy-api/app/providers.py`, `proxy-api/app/models.py`, `proxy-api/app/log_utils.py` (gateway behavior)
- `presidio/app/main.py`, `presidio/app/recognizers.py` (DLP service behavior)
- `sdk/python/aisg/client.py` (SDK base URL/key expectations)
- `prompts/00-cloud-foundation-auth-orgs.md` through `prompts/03-dashboard-and-usage.md` (existing phased plans; this prompt is the consolidated MVP target)

## Assumptions
- Build in small, verifiable phases (in order): (1) foundation/auth/orgs/projects, (2) keys/providers/DLP policy, (3) audit DB/log UI/reports, (4) dashboard/usage, (5) budget enforcement, (6) loop protection, (7) cloud deployment wiring. Each phase gets checks before moving on.
- Existing `proxy-api/` and `presidio/` remain the security data plane. Do not rewrite Presidio logic or weaken fail-closed behavior.
- Self-hosted mode must keep working with existing YAML/env config when cloud DB mode is not configured.
- **Omitted for this MVP:** SSO, RBAC UI/permission matrix, SIEM connectors, billing/subscriptions/invoices/payment webhooks. Keep code extension points small and obvious.
- **Third-party providers (selected for MVP):**
  - **Auth:** Auth.js (NextAuth) inside the Next.js app, Credentials provider (email/password), server-side sessions/JWT in HTTP-only secure cookies. Optional: Resend for email verification/reset emails (can be deferred; MVP can start with basic auth flows).
  - **Database:** Neon Postgres (managed Postgres) as the control-plane system of record. Prisma ORM + migrations in `web/prisma/`.
  - **Control-plane app/backend:** Next.js (App Router, TypeScript) deployed on Vercel (`app.yourdomain.com`). Route handlers under `web/src/app/api/*` for control-plane APIs.
  - **Data plane deployment:** Dockerized `proxy-api` (gateway) and `presidio` deployed on Railway as separate services (`api.yourdomain.com` for gateway). Gateway calls Presidio over Railway private/internal network (e.g. `http://presidio:3000`), not public internet.
  - **Distributed counters/store:** Upstash Redis for distributed budget enforcement and recursive loop protection across gateway instances. (If running a single gateway instance in local/dev, use an interface that can fall back to in-memory/local Redis; production uses Upstash.)
  - **Object/file storage:** not required for MVP (reports generated on demand; optional later).
- **Domain split:** `app.yourdomain.com` = dashboard/control plane. `api.yourdomain.com` = gateway data plane (`/v1/chat/completions`, `/health`). Client integrations use the API domain + gateway API key.
- **Gateway key model:** Dashboard-generated keys are stored hashed in Postgres. Gateway cloud mode validates keys via DB/shared auth service; self-hosted mode continues validating keys from `config/gateway.yaml`.
- **Audit privacy default:** store metadata only (IDs, outcome, entity types/counts, latencies, status, policy version, budget/loop snapshots). Do NOT store raw prompts, raw responses, or raw PII values by default.

## Files that will change
- Create: `web/` (Next.js App Router + TS + Tailwind + shadcn/ui-style components)
- Create: `web/prisma/schema.prisma`, migrations, Prisma client helpers
- Create: `web/src/app/(auth)/*` (login/signup/forgot/reset/verify pages)
- Create: `web/src/app/(app)/*` (onboarding, overview dashboard, projects, keys, providers, policy, audit logs, reports, budgets, loop protection, playground, settings)
- Create: `web/src/app/api/*` (auth/session/orgs/projects/keys/providers/policy/audit/reports/usage/budgets/loop-protection/health proxy endpoints)
- Create: `web/src/lib/*` (db, auth, rbac-lite membership checks, crypto, api-key hashing, validators, audit, usage, budgets, loop-protection, gateway client, report generation)
- Create: `web/.env.example`, `web/README.md`
- Create: `docker-compose.cloud.yml` (local Postgres + Redis for cloud control-plane/dev) without changing existing `docker-compose.yml`
- Modify (additive only): `proxy-api/app/config.py`, `proxy-api/app/auth.py`, `proxy-api/app/routers/proxy.py`, `proxy-api/app/models.py` as needed for cloud-mode DB/Redis budget+loop+audit integration behind env flags; keep file-based self-hosted defaults
- Create: `proxy-api/app/cloud_auth.py` (or equivalent) for DB-backed key lookup when cloud mode enabled
- Create: `proxy-api/app/budget.py`, `proxy-api/app/loop_protection.py`, `proxy-api/app/audit_sink.py` (small modules, feature-flagged)
- Modify: `proxy-api/requirements.txt` only if needed (Postgres/Redis clients) and keep minimal
- Modify: root `.gitignore` for web artifacts
- Add/update tests: `proxy-api/tests/*` for new gateway enforcement paths; `web/` tests for validators/security-critical helpers

## Complete UX mockup (end-to-end)

### Product shape
- **Control plane (web app + DB):** login, organizations/teams/projects, configuration, dashboard, audit storage, audit reports, budget controls, loop protection.
- **Data plane (gateway runtime):** receives app requests, authenticates gateway API keys, checks budgets/loop rules, scans with Presidio, redacts/blocks/fails closed, forwards to LLM provider, returns response + metadata.
- **Omitted:** SSO, RBAC UI, SIEM connectors, billing/subscriptions.

### Architecture / integration (with selected third-party providers)
```text
Developer/Admin browser
   -> Occludra Cloud Web App (Next.js on Vercel, app.yourdomain.com)
      -> Next.js route handlers (control-plane API)
      -> Auth.js (NextAuth, credentials email/password, server-side session)
      -> Neon Postgres (users, orgs, teams, projects, keys, policies, audit events, budgets, loop rules)
      -> Upstash Redis (dashboard/runtime counters read where needed)

Customer app/server
   -> POST https://api.yourdomain.com/v1/chat/completions (Bearer gateway key)
      -> Railway: Occludra Gateway (proxy-api Docker service)
         -> Redis/Upstash: budget + loop counters (distributed)
         -> Railway private network: Presidio Docker service (/process)
         -> LLM provider (OpenAI/Anthropic/Groq/etc.)
      -> Audit event stored (Postgres)
      -> Dashboard/logs/reports update
```

Integration examples (same base URL concept; key is dashboard-generated gateway key):
```bash
curl https://api.yourdomain.com/v1/chat/completions \
  -H "Authorization: Bearer <GATEWAY_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"model":"llama-3.3-70b-versatile","messages":[{"role":"user","content":"Hello"}]}'
```
```python
from aisg import AISG
client = AISG(api_key="<GATEWAY_KEY>", base_url="https://api.yourdomain.com/v1")
```

### 1. Landing / entry
- **Landing page:** message “Secure every LLM request…” CTA `Sign up` / `Log in`. Shows architecture (App -> Occludra -> Provider) and features (PII redaction, injection blocking, fail-closed, audit reports, budgets, loop protection).
- **Sign up (`/signup`):** fields name, email, password, optional org name. States: invalid email, weak password, existing account, loading, success. Optional email verification via Resend.
- **Log in (`/login`):** email/password, forgot password link. Generic invalid-credentials error. Success redirects to onboarding or last project.
- **Forgot/reset password:** neutral confirmation response; reset link sets new password.
- **Session entry:** no org -> `/onboarding`; has org -> last project overview; session expired -> `/login?next=...`.

### 2. Onboarding (first-run wizard)
Stepper left, form right.
1. **Create organization:** org name (optional region display). Result: org created.
2. **Create team + project:** team name, project name, environment (`dev/staging/prod`). Result: team/project created; default DLP policy/budget/loop settings created.
3. **Connect provider:** choose provider card (Groq/OpenAI/Anthropic/Gemini/Together/Mistral/DeepInfra/xAI), enter provider API key + default model, `Test connection`, `Save`. Result: masked key stored, provider connected.
4. **Configure DLP policy:** action `Redact`/`Block` (default Redact), threshold slider (default 0.4), entity toggles (PII/secrets/threats). Prompt injection toggle visible but locked ON. Copy: “Prompt injection is always blocked, even in Redact mode.”
5. **Create gateway API key:** key name. Result: full key shown once (`oc_live_...` style or project prefix), copy button, “will only be shown once”.
6. **Test request (Playground):** prefilled PII prompt. Result shows `200`, `pii_detected`, entity types, DLP action, request ID, DLP/upstream latency, sanitized preview. Errors map to real gateway states.
7. **Integrate:** code tabs (cURL, OpenAI SDK, Occludra SDK) using `https://api.yourdomain.com/v1` + generated key. CTA `Go to dashboard`.

### 3. App shell
- **Left nav:** Overview, Playground, API Keys, Providers, DLP Policy, Budgets, Loop Protection, Audit Logs, Reports, Projects, Team, Settings.
- **Top bar:** org switcher, project/environment switcher, time range (24h/7d/30d/custom), search (request ID/key/project), health indicator, user menu.
- **Context:** all data scoped to selected org/project; URLs include IDs.

### 4. Dashboard (Overview)
- **Health banner:** Gateway healthy/degraded, Presidio healthy/unreachable, provider configured state. If Presidio unreachable: “DLP protection unavailable. Gateway is in fail-closed mode; requests will be blocked...”
- **KPI cards:** total requests, allowed, redacted, blocked (PII), blocked (prompt injection), blocked (budget), blocked (loop), errors, avg total latency, avg DLP latency.
- **Charts:** outcomes over time; detections by entity type; provider/model usage; budget/loop incidents over time.
- **Recent events table:** time, request ID, API key, provider/model, outcome, detected entities, status, total latency. Row click opens audit detail drawer.
- **Empty states:** no provider/key/traffic CTAs.

### 5. Organizations / teams / projects
- **Organization settings:** name, projects/teams counts, audit retention setting.
- **Teams:** create team, add members by email, assign projects; team detail shows members/projects/activity links (organizational only, no RBAC UI).
- **Projects list:** name, env, provider status, DLP mode, 7d requests, block rate, budget status, loop protection status, last activity.
- **Project settings:** rename/env/delete (danger confirmation).
- **Members (basic):** invite/remove/view invited/active status. No role permission matrix.

### 6. API keys
- **Table:** name, masked prefix, status, created by/at, last used, requests (7d).
- **Create:** name -> show-once key modal -> copy -> confirm saved.
- **Rotate:** new key shown once; old key revoked/disabled.
- **Revoke:** confirmation; future requests fail 403. All actions recorded as audit events.

### 7. Providers
- **Cards:** connected state, default model, masked key, last tested/used.
- **Actions:** add/update key, test connection, set default, disable, allow model override toggle.
- **Errors:** missing key -> clear config error; invalid key -> test failure.

### 8. DLP policy
- **Editor:** mode redact/block, confidence threshold, entity toggles (PII/secrets; prompt injection locked ON).
- **Preview panel:** explains redact/block/fail-closed/injection-always-block behavior.
- **Version history:** version list with actor/time/diff summary; view/restore.

### 9. Playground
- **Input:** provider/model/messages/JSON editor/stream toggle/headers/key selection.
- **Output tabs:** Response, Security (PII/injection/entities/action), Metadata (request ID, latencies, tokens), Raw JSON.
- **Result badges:** Allowed, Redacted, Blocked - PII, Blocked - Prompt injection, Blocked - Budget limit, Blocked - Loop detected, Error.

### 10. Audit logs (persistent DB)
- **Filter bar:** date range, outcome, provider, model, API key, request ID, entity type, status code, policy version, budget/loop toggles.
- **Table:** time, request ID, project/env, key, provider/model, outcome, detections, status, total latency, tokens, policy v.
- **Detail drawer:** summary, request context, security decision, policy version, budget/loop snapshot, performance, safe error. Actions: copy JSON metadata, view related events, create report from filter.
- **Privacy:** no raw prompt/response/PII values by default.

### 11. Audit reports
- **Builder:** name, type (security summary/PII/prompt injection/blocked/budget/loop/full export), scope, date range, filters, format CSV/JSON/PDF, preview/generate.
- **Preview:** totals, outcome counts, top entities/providers/models/keys, latency summary, detail preview, metadata footer.
- **Saved reports/schedules:** list, status queued/generating/ready/failed, download; schedules daily/weekly/monthly with recipients (internal users/emails; no SIEM).

### 12. Distributed budget enforcement
- **Settings:** scope (project/key/provider-model), period (hourly/daily/monthly), limit type (requests/tokens/spend), warning thresholds (50/80/90), hard-limit action block, enabled toggle.
- **Runtime:** gateway checks shared Upstash Redis counters atomically before provider call; over limit -> block with `budget_exhausted` style error and audit event.
- **Dashboard:** budget cards (used/remaining/forecast), near-limit/exceeded banners, budget-blocked KPI/chart.
- **Audit/report:** outcome `blocked_budget` with budget snapshot.

### 13. Recursive loop protection
- **Settings:** enable toggle, window, repeat threshold, fingerprint dimensions (key/provider/model/normalized prompt hash/tool signature), action (`block` or temporary cooldown), cooldown duration, allowlist.
- **Runtime:** gateway computes fingerprint and increments Redis counter in window; threshold exceeded -> block/cooldown before provider call; record incident.
- **Dashboard:** loop-blocked KPI, incident panel (affected key/model/repetitions/first-last seen/fingerprint).
- **Audit/report:** outcome `blocked_loop` with loop snapshot.

### 14. Request outcome mapping (must match UX)
- Allowed: 200, `pii_detected:false`.
- Redacted: 200, PII detected, sanitized forwarded, metadata includes entities/action.
- Blocked PII: 400 DLP block.
- Blocked prompt injection: 400 (always).
- DLP unavailable: 500 fail-closed, not forwarded.
- Budget exceeded: blocked before provider; budget outcome.
- Loop detected: blocked before provider; loop outcome.
- Provider/upstream error: mapped 4xx/5xx with safe message.

## Implementation requirements
1. **Phase 1 — Foundation:** scaffold `web/` Next.js app; Neon/Postgres Prisma schema for users/orgs/teams/memberships/projects; Auth.js credentials login/signup/logout; protected routes; onboarding creating org/team/project.
2. **Phase 2 — Project security config:** gateway API keys (show once, hash at rest), provider credentials (encrypt at rest, masked), DLP policy CRUD/versioning with prompt-injection locked on; project-scoped pages and APIs.
3. **Phase 3 — Audit + reports:** append-only audit_events table/indexes; ingestion path from gateway (feature-flagged) and/or internal API; audit log explorer/filter/detail drawer; server-side CSV/JSON/PDF report generation and saved report records.
4. **Phase 4 — Dashboard/playground:** overview metrics from audit data, health card, recent events, playground calling gateway and rendering security/metadata.
5. **Phase 5 — Budget enforcement:** budget settings UI/API; Redis-backed atomic counters in gateway; enforce before upstream call; emit audit outcome/snapshot.
6. **Phase 6 — Loop protection:** loop settings UI/API; Redis fingerprint counters/window in gateway; block/cooldown action; emit audit outcome/snapshot.
7. **Phase 7 — Deployment wiring:** Vercel config for `web/`; Railway/Docker deploy config/docs for `proxy-api` and `presidio`; env var docs for Neon/Upstash/Auth secrets/encryption key; domain split (`app.*` / `api.*`).
8. **Compatibility:** all gateway changes behind env flags; no behavior change for existing self-hosted config mode.

## Security requirements
- Never expose provider keys, DB/Redis credentials, Auth secrets, encryption keys, or raw gateway keys after creation.
- Hash gateway keys server-side; constant-time comparison; store only hash/prefix/masked metadata.
- Encrypt provider credentials at rest (AES-GCM or equivalent) with server-side `APP_ENCRYPTION_KEY`.
- Auth + project membership checks on every control-plane API route (except auth/public endpoints). No RBAC UI, but still enforce authenticated project scope.
- Validate all inputs (Zod in web, Pydantic in Python). No raw SQL from user input.
- Preserve fail-closed DLP behavior and always-block prompt injection.
- Audit logs metadata-only by default; never store raw prompt/response/PII values.
- Rate limiting/payload guard remain enabled; budget/loop checks happen before provider forwarding.
- Verify webhook-like/internal ingestion endpoints with server-only secret/HMAC if used.

## Acceptance criteria
- User can sign up/log in, create org/team/project, and reach dashboard.
- User can connect provider, save DLP policy, create gateway key (shown once), and run playground test.
- Gateway accepts valid generated key in cloud mode and rejects invalid/revoked keys.
- DLP redact/block and prompt-injection-always-block behavior works as before; Presidio outage blocks requests.
- Audit events are stored for requests and visible in Audit Logs with filters/detail drawer (metadata only).
- Reports can be generated (CSV/JSON at minimum) from filtered audit data.
- Budget limits block requests when exceeded and create budget-blocked audit events.
- Loop protection blocks/cools down repeated fingerprinted requests and creates loop-blocked audit events.
- Existing self-hosted docker-compose flow still works without cloud env vars.

## Checks to run
- `cd web && npm run lint`
- `cd web && npx tsc --noEmit`
- `cd web && npm run test` (if configured)
- `cd web && npm run build`
- `cd /home/ctech/code/gateway/proxy-api && pytest -q`
- `cd /home/ctech/code/gateway && docker compose config` (sanity)
- Any new tests added for budget/loop/auth/audit gateway modules

## How to verify it
1. **Local control plane:** set `web/.env` (Neon/local Postgres, Auth secret, encryption key), run Prisma migrate, start `web`, sign up/login, complete onboarding.
2. **Project config:** create API key (confirm shown once), save provider key (masked after refresh), save DLP policy (confirm prompt injection locked).
3. **Data plane local/cloud mode:** run gateway+presidio; send `/v1/chat/completions` with generated key; confirm normal, redacted, blocked-PII, blocked-injection, and fail-closed (stop Presidio) behaviors.
4. **Audit:** confirm request appears in Audit Logs with correct outcome/entity types/latency/request ID; no raw prompt/PII stored.
5. **Reports:** generate CSV/JSON report for a filtered range and confirm contents.
6. **Budgets:** set low request budget, send requests until exceeded, confirm block response + dashboard/audit budget outcome.
7. **Loop protection:** set low threshold/window, send repeated identical requests, confirm loop block/cooldown + audit outcome.
8. **Self-hosted regression:** run original `docker compose up --build` flow without cloud env vars and confirm existing README quickstart still works.
