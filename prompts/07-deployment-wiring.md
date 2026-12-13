# Prompt 07 — Deployment Wiring (Phase 7, final MVP phase)

## Goal

Make the completed Occludra Cloud MVP deployable on the chosen providers:
`web/` on Vercel + Neon Postgres, `proxy-api` and `presidio` as separate
Docker services on Railway, Redis/Upstash for budget and loop counters, with a
split `app.` / `api.` domain, production env templates, security hardening, and
a single operator runbook. Self-hosted mode (`docker-compose.yml`,
`config/gateway.yaml`) keeps working with no new required variables.

This phase wires deployment; it does not add billing or new product surfaces.

## What it read

- `AGENTS.md`
- `prompts/cloud-mvp-complete.md` (providers, domain split, phase 7, security)
- `prompts/04-budget-enforcement.md`, `prompts/06-loop-protection.md`
  (cloud-mode env, Redis, fail-open/fail-closed behavior)
- `docker-compose.yml`, `docker-compose.cloud.yml`
- `proxy-api/Dockerfile`, `presidio/Dockerfile`
- `proxy-api/app/config.py`, `main.py` (CORS, lifespan, health),
  `cloud_runtime.py` (`sanitize_dsn`, pool/Redis wiring), `audit_sink.py`
- `proxy-api/app/routers/proxy.py` (provider keys and DLP still come from YAML)
- `web/package.json`, `next.config.ts`, `.env.example`, `README.md`
- root `.env.example`, `.gitignore`
- `sdk/python/aisg/client.py` (`AISG_BASE_URL` / `base_url` override)
- `config/gateway.yaml`, `config/providers.json` (no real secrets committed)

## Deployment topology

| Component | Platform | Public URL | Build source |
| --- | --- | --- | --- |
| Control plane (`web/`) | Vercel (Next.js) | `https://app.<domain>` | `web/` root directory |
| Postgres | Neon | private | managed |
| Redis counters | Upstash | private (`rediss://`) | managed |
| Presidio DLP | Railway (Docker) | none (private network) | `presidio/` |
| Gateway (`proxy-api`) | Railway (Docker) | `https://api.<domain>` | `Dockerfile.gateway` (repo root) |

Browser/API clients use the gateway domain (`https://api.<domain>/v1`) with a
`gate_live_…` key. The dashboard origin is never used as the API base URL.

## Scope decisions (proposed — confirm or overrule)

1. **Single-region MVP.** One Vercel region co-located with Neon; one Railway
   region (e.g. EU/US West) for gateway + presidio. No multi-region, no
   Kubernetes, no Terraform.
2. **Gateway needs repo `config/` inside the image.** The current
   `proxy-api/Dockerfile` only copies `proxy-api/`, so a Railway build from that
   context has no `config/providers.json` and the provider registry is empty.
   Add a root-context **`Dockerfile.gateway`** that copies `proxy-api/` and
   `config/`. Leave the existing `proxy-api/Dockerfile` and
   `docker-compose.yml` untouched, so self-hosted builds are unchanged.
3. **Presidio uses its existing Dockerfile** with the service root set to
   `presidio/`; it needs no repo `config/`.
4. **Honor `$PORT`.** Railway injects `PORT`; both containers must bind it.
   `Dockerfile.gateway` uses `${PORT:-8000}` and `presidio/Dockerfile` changes
   its `CMD` to `${PORT:-3000}` (compose already sets `PORT=3000`, so behavior is
   identical there).
5. **Migrations are an explicit deploy step**, not part of the Vercel build:
   `DATABASE_URL=<Neon direct URL> npm run db:deploy` before promoting the web
   deployment. This avoids build-time DB coupling and concurrent migration
   races. Document the order (migrate → deploy) and the rollback expectation.
6. **Separate URLs serve different roles:** `DATABASE_URL` (web, Neon pooled) vs
   `CLOUD_DATABASE_URL` (gateway). For the gateway, recommend the **Neon direct
   (non-pooled) URL**; harden `sanitize_dsn` to strip Prisma/PgBouncer params
   (`pgbouncer`, `connect_timeout`, `pool_timeout`, `connection_limit`,
   `schema`) so a pooled URL does not crash asyncpg.
7. **Domains:** `app.<domain>` → Vercel, `api.<domain>` → Railway gateway.
   `AUTH_URL` and `CONTROL_PLANE_URL` use the app origin; `CORS_ORIGINS` is an
   explicit comma-separated allowlist (never `*` in production). Presidio stays
   on Railway private networking (`http://<presidio-private-domain>:3000`) and
   is not publicly exposed.
8. **Config-as-code where the platform supports it:** `web/vercel.json`,
   `railway.json` (gateway, repo root), `presidio/railway.json`, plus
   `.dockerignore` files. Service creation, env vars, and custom domains remain
   documented UI steps.
9. **No new secrets in the repo.** Production templates use placeholders only.
   Shared secrets (`GATEWAY_KEY_PEPPER`, `AUDIT_INGEST_SECRET`,
   `APP_ENCRYPTION_KEY` if 7B ships) must be identical between Vercel and
   Railway.
10. **No CI/CD pipeline, no preview environments, no monitoring vendor** in this
    phase. Health checks + platform logs + the dashboard health card are enough
    for MVP. A GitHub Action for migrations can come later.
11. **Self-hosted regression:** with cloud mode off, gateway behavior, compose
    flow, YAML auth, and DLP are unchanged; no new env var is required.
12. **Billing/plans remain out of scope** (`prompts/05-billing-and-plans.md` is
    drafted but unimplemented).

## Known gap — decision required (7B, recommended)

Cloud mode currently authenticates keys, enforces budgets/loops, and emits audit
events from Postgres, but the gateway still reads **provider API keys** from
`config/gateway.yaml` and the **DLP policy** from `config/gateway.yaml`
(`routers/proxy.py` calls `get_provider_keys()` / `get_dlp_policy()`). That means
the dashboard's Providers and DLP policy pages have no effect on hosted traffic.

Recommended small addition **behind `CLOUD_MODE_ENABLED` only**:

- `proxy-api/app/cloud_config.py`:
  - `PostgresProviderCredentialLoader`: select active credential for
    `(project_id, provider)`, decrypt AES-256-GCM
    `v1:iv:tag:ciphertext` with `APP_ENCRYPTION_KEY` (base64 or 64-char hex, 32
    bytes — must match `web/src/lib/crypto.ts`), TTL cache
    (`BUDGET_CACHE_TTL_SECONDS`), never log the plaintext key.
  - `PostgresDlpPolicyLoader`: select the project's policy, map
    `action`/`confidence_threshold`/`entities_json` to the existing DLP config
    shape, always force `PROMPT_INJECTION`, TTL cache.
  - Missing provider credential → keep the current `402 no_credentials` path.
  - Missing DLP row → code defaults (redact, 0.4, all entities) with
    `PROMPT_INJECTION`.
  - Policy/credential query failure → **fail closed** for DLP
    (`503 policy_unavailable`; never scan with a weaker fallback) and audit the
    failure; provider lookup failure → `503 cloud_config_unavailable` (or keep
    YAML key only if `CLOUD_MODE_ENABLED=false`).
- New env on Railway: `APP_ENCRYPTION_KEY` (same value as Vercel).
- Tests: decrypt vectors matching the TS `crypto.ts` output, cache TTL,
  disabled/absent credential, provider fallback rules, policy entity forcing,
  query-failure behavior, flag-off regression.

If this is deferred, deployment ships with a documented limitation: provider
credentials and DLP policy must be set through `gateway.yaml` env vars, not the
dashboard. Confirm which applies before implementing.

## Files to create

**Deployment**

- `Dockerfile.gateway` (repo root, root build context; non-root user, healthcheck,
  `PROVIDERS_CONFIG_PATH=/app/config/providers.json`,
  `CONFIG_PATH=/app/config/gateway.yaml`, `CMD` honoring `${PORT:-8000}`)
- `.dockerignore` (repo root, for the gateway build: exclude `.git`, `web/`,
  `sdk/`, `presidio/`, `docs/`, `prompts/`, `node_modules`, `__pycache__`,
  `.env`, caches — keep `proxy-api/` and `config/`)
- `presidio/.dockerignore` (tests, caches, `.env`, `__pycache__`)
- `railway.json` (gateway: `builder=DOCKERFILE`,
  `dockerfilePath=Dockerfile.gateway`, healthcheck `/health`)
- `presidio/railway.json` (builder `DOCKERFILE`, healthcheck `/health`,
  longer timeout for spaCy model load)
- `web/vercel.json` (framework `nextjs`, `installCommand: npm ci`,
  `buildCommand: npm run build`, conservative security headers:
  `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`,
  `Permissions-Policy`; no CSP/HSTS changes in this phase)
- `docs/deployment.md` (the runbook — structure below)
- `web/.env.production.example`
- `proxy-api/.env.production.example`

**7B only (if approved)**

- `proxy-api/app/cloud_config.py`
- `proxy-api/tests/test_cloud_config.py`
- extend `proxy-api/tests/test_proxy.py` for DB-backed provider/DLP cases

## Files to modify

- `presidio/Dockerfile` (PORT-aware `CMD` only)
- `proxy-api/app/cloud_runtime.py` (extend `_UNSUPPORTED_DSN_PARAMS`; wire 7B
  loaders if approved)
- `proxy-api/app/config.py` (optional `app_encryption_key` setting for 7B)
- `proxy-api/app/routers/proxy.py` (use cloud config loaders in cloud mode; keep
  YAML paths when cloud mode is off — 7B only)
- `proxy-api/requirements.txt` (no new dependency: use `cryptography`? Confirm
  it is present via another package; otherwise add `cryptography` for 7B only)
- `web/.env.example` (production notes: pooled Neon URL, `sslmode=require`,
  `AUTH_URL=https://…`; no new required vars)
- root `.env.example` (production notes: `CORS_ORIGINS`, `PRESIDIO_URL` private,
  `PROVIDERS_CONFIG_PATH`/`CONFIG_PATH`, `PORT`; cloud vars already documented)
- `web/README.md` (link to `docs/deployment.md`; production env table row for
  `AUTH_URL`)
- root `README.md` (short "Deploy to the cloud" section linking the runbook)
- `.gitignore` (only if new local artifacts appear, e.g. `.vercel`)

## `docs/deployment.md` outline

1. **Architecture and domains** — table above; request/response path from client
   → gateway → presidio → provider, and gateway → Vercel audit ingest.
2. **Prerequisites** — accounts (Vercel, Neon, Upstash, Railway, DNS), local
   Docker for image builds, Node/Python versions matching CI.
3. **Secrets to generate once** — `AUTH_SECRET`, `APP_ENCRYPTION_KEY`,
   `GATEWAY_KEY_PEPPER`, `AUDIT_INGEST_SECRET`; where each is stored and which
   services must share it; rotation notes (pepper rotation invalidates keys).
4. **Step 1 — Neon** — create project/database; copy pooled URL for `web`
   (`DATABASE_URL`) and direct URL for the gateway (`CLOUD_DATABASE_URL`) and for
   migrations; `sslmode=require`; note connection limits and region choice.
5. **Step 2 — migrate** — `cd web && DATABASE_URL=<direct> npm run db:deploy`;
   when to run relative to deploys; no `db push` in production.
6. **Step 3 — Vercel** — import repo, root directory `web/`, framework Next.js,
   `npm ci`, `npm run build`; env vars table; domain `app.<domain>`; function
   region near Neon; note Prisma client generation during install/build.
7. **Step 4 — Upstash** — create Redis, copy `rediss://` URL; note TLS, eviction
   behavior, free-tier limits; `REDIS_URL` only on the gateway.
8. **Step 5 — Railway presidio** — service from `presidio/`, Dockerfile build,
   no public domain, private networking, healthcheck `/health`, memory sizing
   (spaCy model), `PORT` handling, restart policy.
9. **Step 6 — Railway gateway** — service from repo root with
   `Dockerfile.gateway` (or `railway.json`), env table, `PRESIDIO_URL` private,
   `CONTROL_PLANE_URL=https://app.<domain>`, `CORS_ORIGINS=https://app.<domain>`,
   `CLOUD_MODE_ENABLED=true`, healthcheck `/health`, domain `api.<domain>`.
10. **Gateway env table** — `PORT`, `LOG_LEVEL`, `PRESIDIO_URL`, `CONFIG_PATH`,
    `PROVIDERS_CONFIG_PATH`, `CORS_ORIGINS`, `CLOUD_MODE_ENABLED`,
    `CLOUD_DATABASE_URL`, `REDIS_URL`, `GATEWAY_KEY_PEPPER`,
    `CONTROL_PLANE_URL`, `AUDIT_INGEST_SECRET`, `BUDGET_CACHE_TTL_SECONDS`,
    `BUDGET_KEY_PREFIX`, `LOOP_KEY_PREFIX`; mark secrets.
11. **Vercel env table** — `DATABASE_URL`, `AUTH_SECRET`, `AUTH_URL`,
    `APP_ENCRYPTION_KEY`, `GATEWAY_KEY_PEPPER`, `AUDIT_INGEST_SECRET`, optional
    `GATEWAY_HEALTH_URL` (`https://api.<domain>/health`),
    `PRESIDIO_HEALTH_URL` (usually unset — private network).
12. **DNS and TLS** — `app` CNAME to Vercel, `api` CNAME to Railway; verify
    HTTPS, exact `AUTH_URL`, no mixed origins; dashboard uses `app`, clients use
    `api`.
13. **Smoke tests** — health, signup/login, org/project/key/provider/policy,
    one proxied request with `gate_live_…`, audit row, budget 429, loop 429,
    presidio-down fail-closed `500 security_processing_error`, CORS preflight
    from the app origin.
14. **Operations** — deploy order, migrations, rollback (redeploy previous
    image; migrations are forward-only), secret rotation, Neon/Upstash backups,
    Railway logs, scaling knobs (uvicorn workers via `WEB_CONCURRENCY` if added),
    cost notes.
15. **Client integration** — `curl` and SDK examples using
    `https://api.<domain>/v1` + `gate_live_…`; SDK override via
    `base_url=` or `AISG_BASE_URL`; never the dashboard URL.
16. **Troubleshooting** — `207 degraded` health (presidio unreachable), `503`
    cloud auth, `x-occludra-budget: unavailable` (Redis), CORS errors, Prisma
    `P1001`/pool exhaustion, migration drift, presidio OOM/start timeout,
    Railway private DNS names, wrong `AUTH_URL` redirect loops.
17. **Self-hosted** — link back to the root README; confirm `docker compose up`
    is unaffected and cloud mode stays opt-in.

## Security requirements

- No secrets in images, repo, build logs, or client bundles. Gateway image
  contains `config/` only (no `.env`; enforced by `.dockerignore`).
- `CORS_ORIGINS` is an explicit origin list in production; never `*`.
- Presidio has no public domain; only the gateway can reach it over Railway
  private networking.
- Neon/Upstash URLs use TLS (`sslmode=require`, `rediss://`); never disable
  certificate verification.
- Keep Auth.js secure cookies/`trustHost` behavior; `AUTH_URL` must match the
  real HTTPS origin exactly.
- Health endpoints stay metadata-only (no keys, env values, or provider keys).
- Audit ingest stays bearer-secret authenticated over HTTPS; do not expose the
  ingest route to browsers.
- Do not weaken rate limiting, payload guards, DLP fail-closed behavior, or
  prompt-injection blocking when changing Docker/startup files.
- Platform env vars are the only secret store in this phase; no secret manager
  integration.

## Acceptance criteria

- `docker build -f Dockerfile.gateway .` succeeds and the image contains
  `config/providers.json` + `config/gateway.yaml` but no `.env`.
- `docker compose -f docker-compose.yml up` and
  `docker compose -f docker-compose.cloud.yml config` still work; self-hosted
  auth/DLP behavior is unchanged with cloud mode off.
- Vercel deploys `web/` from the `web` root with `npm ci`/`npm run build`;
  `DATABASE_URL`, `AUTH_SECRET`, `AUTH_URL`, `APP_ENCRYPTION_KEY`,
  `GATEWAY_KEY_PEPPER`, `AUDIT_INGEST_SECRET` are documented and consumed.
- `prisma migrate deploy` works against the Neon direct URL; the runbook states
  the migrate-before-deploy order.
- Railway builds and runs presidio (private, healthy) and gateway (public
  `api.<domain>`, healthy) with the documented env; gateway binds `$PORT`.
- End-to-end: dashboard signup → org/project → key → request through
  `https://api.<domain>/v1/chat/completions` → audit event in the dashboard;
  budget 429 and loop 429 still work; presidio down returns fail-closed 500.
- `CORS_ORIGINS` is the app origin; a preflight from another origin is rejected.
- No secret appears in git, images, logs, or API responses.
- `docs/deployment.md` is complete enough for a fresh operator to deploy without
  asking questions; templates contain placeholders only.
- 7B (if approved): dashboard provider credentials and DLP policy take effect in
  hosted traffic; decrypt/cache/failure tests pass; cloud-mode-off regression is
  clean.

## Checks to run

```bash
cd web && npm run lint
cd web && npm run typecheck
cd web && npm run test
cd web && npm run build
cd /home/ctech/code/gateway && python3 -m pytest -q proxy-api/tests
cd /home/ctech/code/gateway && docker compose -f docker-compose.yml config
cd /home/ctech/code/gateway && docker compose -f docker-compose.cloud.yml config
cd /home/ctech/code/gateway && docker build -f Dockerfile.gateway -t occludra-gateway:deploy .
cd /home/ctech/code/gateway && docker build -t occludra-presidio:deploy presidio
```

If Docker is unavailable in the working environment, say so explicitly, verify
the Dockerfiles/Compose files by inspection and `config`, and leave the image
builds as operator steps. Do not claim a container build that did not run.

New tests:

- TS: none required for 7A beyond existing suites; add a config test only if
  `vercel.json`/env parsing becomes code.
- Python (7B): AES-GCM decrypt vectors, provider credential selection/cache,
  policy mapping + forced `PROMPT_INJECTION`, query-failure 503, flag-off
  regression.
- Deployment: shell-level checks that `Dockerfile.gateway` copies `config/` and
  that both CMDs honor `PORT` (can be static assertions or a smoke script).

## How to verify (local dry run before deploying)

1. Generate production-like envs from the templates; never commit them.
2. Run `docker build -f Dockerfile.gateway .` and
   `docker build -t occludra-presidio:deploy presidio`.
3. Run the gateway image locally with `CLOUD_MODE_ENABLED=true`, a local
   Postgres/Redis (cloud compose), `CORS_ORIGINS=http://localhost:3000`, and a
   real `PORT`, e.g. `-e PORT=8080 -p 8080:8080`; confirm `/health` returns 200
   and the process listens on 8080.
4. Run the presidio image with `-e PORT=3101 -p 3101:3101`; confirm `/health`.
5. Start `web` locally with `AUTH_URL=http://localhost:3000`; sign up, create a
   project/key, send one request to the local gateway, and confirm the audit
   event and dashboard counters.
6. With cloud mode off, run the self-hosted compose stack and confirm YAML key
   auth + DLP still work.
7. Only then create the cloud services in the order in `docs/deployment.md` and
   run the smoke tests against `app.` / `api.` domains.

## Open questions

1. **7B scope:** include DB-backed provider credentials + DLP policy in this
   phase (recommended; otherwise dashboard settings are inert), or ship
   deployment-only and document the limitation?
2. **Regions:** which Railway region and Vercel region should the docs assume
   (default: same continent as the Neon project)?
3. **Domains:** keep the generic `app.<domain>` / `api.<domain>` placeholders, or
   use concrete production domains in the templates?
4. **Migrations:** explicit `prisma migrate deploy` step (recommended) or run it
   in the Vercel build command?
5. **Presidio health card:** leave `PRESIDIO_HEALTH_URL` unset (private network),
   or expose a minimal public `/health` for it?
