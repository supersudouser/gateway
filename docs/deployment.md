# Deploying Occludra Cloud

Operator runbook for the hosted MVP:

| Component | Platform | Public URL |
| --- | --- | --- |
| Control plane (`web/`) | Vercel (Next.js) | `https://app.<domain>` |
| Postgres | Neon | private |
| Redis counters | Upstash | private (`rediss://`) |
| Presidio DLP | Railway (Docker, private) | none |
| Gateway (`proxy-api`) | Railway (Docker) | `https://api.<domain>` |

Clients call the gateway (`https://api.<domain>/v1/...`) with a `gate_live_…`
key. The dashboard (`app.<domain>`) is only for people.

> **Tenant configuration lives in Postgres.** Provider API keys and the DLP
> policy are read per project from the control-plane database, so dashboard
> edits take effect on hosted traffic within ~30s (the config cache TTL).
> In cloud mode the gateway never falls back to the shared `gateway.yaml`
> provider keys: a project without an active credential returns HTTP 402.
> The gateway must receive `APP_ENCRYPTION_KEY` with the **same value as
> Vercel**, or credentials cannot be decrypted (503, fail closed). Rotating
> that key requires re-saving every tenant credential afterwards.

---

## 1. Prerequisites

- Accounts: Vercel, Neon, Upstash, Railway, and DNS control for your domain.
- Repo access (Vercel and Railway deploy from GitHub).
- Local Docker only if you want to build images yourself; both platforms build
  from the repo.
- Node 20+ and Python 3.12 for local checks.

Pick a region once (e.g. Neon `eu-central-1`, Vercel `fra1`, Railway EU West) so
the web app, database, and gateway are co-located.

---

## 2. Generate secrets once

```bash
openssl rand -base64 32   # AUTH_SECRET
openssl rand -base64 32   # APP_ENCRYPTION_KEY (must decode to 32 bytes)
openssl rand -hex 32      # GATEWAY_KEY_PEPPER
openssl rand -hex 32      # AUDIT_INGEST_SECRET
```

Store them in a password manager before pasting into Vercel/Railway.

| Secret | Vercel | Railway gateway | Notes |
| --- | --- | --- | --- |
| `AUTH_SECRET` | yes | no | Rotating it logs everyone out. |
| `APP_ENCRYPTION_KEY` | yes | yes | Encrypts provider credentials at rest; must match exactly. Rotating it requires re-saving every tenant credential. |
| `GATEWAY_KEY_PEPPER` | yes | yes | Must match exactly; rotating invalidates all gateway keys. |
| `AUDIT_INGEST_SECRET` | yes | yes | Must match exactly. |

Never commit these values. `.env.example`, `.env.production.example`, and the
platform dashboards are the only places they should appear.

---

## 3. Neon Postgres

1. Create a project and database (`occludra_cloud`).
2. Copy two connection strings:
   - **Pooled** (`...-pooler...`) for Vercel → `DATABASE_URL`. Append
     `?sslmode=require&pgbouncer=true&connection_limit=1` for Prisma in
     serverless functions.
   - **Direct** (no `-pooler`) for migrations and for the gateway →
     `CLOUD_DATABASE_URL`. Keep `?sslmode=require`.
3. Note the region; Vercel should use the same one.

---

## 4. Apply migrations (before deploying new web code)

Migrations are explicit, not part of the Vercel build, to avoid build-time DB
coupling and concurrent deploys racing on the schema.

```bash
cd web
DATABASE_URL="postgresql://...direct..." npm run db:deploy
```

- Use the **direct** URL; remove `pgbouncer`/`connection_limit` params if present.
- Run this whenever `web/prisma/migrations/` changes, before promoting the web
  deployment that requires the new schema.
- Never use `prisma db push` or `migrate dev` against production.
- Migrations are forward-only; take a Neon branch/snapshot before risky changes.

---

## 5. Vercel (control plane)

1. Import the repository. Set **Root Directory** to `web`.
2. Framework preset: Next.js. Build command: `npm run build` (includes
   `prisma generate`). Install command: `npm ci`.
3. Add environment variables from `web/.env.production.example`:
   `DATABASE_URL`, `AUTH_SECRET`, `AUTH_URL`, `APP_ENCRYPTION_KEY`,
   `GATEWAY_KEY_PEPPER`, `AUDIT_INGEST_SECRET`. Optionally
   `GATEWAY_HEALTH_URL=https://api.<domain>/health`.
4. Deploy, then attach the custom domain `app.<domain>` and confirm HTTPS.
5. Set `AUTH_URL=https://app.<domain>` exactly (no trailing slash), then redeploy
   if you changed it. `web/vercel.json` adds conservative security headers.

`PRESIDIO_HEALTH_URL` normally stays unset: Presidio is private and Vercel
cannot reach Railway's private network.

---

## 6. Upstash Redis

1. Create a Redis database in the same region as the gateway.
2. Copy the TLS URL (`rediss://default:...@host:6379`).
3. Set it as `REDIS_URL` on the **gateway** service only.
4. Counters are ephemeral by design: budget/loop keys expire at UTC period
   boundaries. Losing them resets the current period's counters.

---

## 7. Railway — Presidio (private)

1. Create a service from the repo. Set **Root Directory** to `presidio`
   (Railway reads `presidio/railway.json`, which builds `Dockerfile`).
2. Variables: `PORT=3000` (predictable private port), `WEB_CONCURRENCY=1`,
   optionally `LOG_LEVEL=info`.
3. Do **not** generate a public domain. Enable private networking.
4. Healthcheck: `/health` (allow up to 300s; the spaCy model loads at startup).
5. Give the service at least ~1 GB RAM; `en_core_web_lg` plus Presidio is
   memory-hungry. Watch the first deploy's logs.

---

## 8. Railway — Gateway (public)

1. Create a service from the repo. **Root Directory** = repository root so
   `railway.json` and `Dockerfile.gateway` are used. The image bundles
   `proxy-api/` and `config/`.
2. Variables (see `proxy-api/.env.production.example`):
   - `PORT=8000`, `LOG_LEVEL=info`
   - `PRESIDIO_URL=http://presidio.railway.internal:3000` (copy the private
     domain from the Presidio service; Railway variable references like
     `http://${{Presidio.RAILWAY_PRIVATE_DOMAIN}}:3000` also work)
   - `CONFIG_PATH=/app/config/gateway.yaml`,
     `PROVIDERS_CONFIG_PATH=/app/config/providers.json`
   - `CORS_ORIGINS=https://app.<domain>`
   - `CLOUD_MODE_ENABLED=true`
   - `CLOUD_DATABASE_URL=<Neon direct URL>`
   - `REDIS_URL=<Upstash rediss:// URL>`
   - `GATEWAY_KEY_PEPPER`, `AUDIT_INGEST_SECRET`
   - `APP_ENCRYPTION_KEY` (same value as Vercel; required to decrypt tenant
     provider credentials)
   - `CONTROL_PLANE_URL=https://app.<domain>`
   - `CLOUD_CONFIG_CACHE_TTL_SECONDS=30` (optional; provider/DLP cache TTL)
3. Healthcheck: `/health` (200 healthy, 207 degraded while Presidio warms up).
4. Generate a public domain and attach `api.<domain>`; target container port
   8000. Railway terminates TLS.
5. Keep exactly one replica unless you review the in-process caches/audit queue:
   budgets/loops are Redis-authoritative, but the audit sink buffers per process.

---

## 9. DNS

- `app.<domain>` → CNAME to Vercel (or Vercel's recommended records).
- `api.<domain>` → CNAME to Railway.
- Wait for certificates, then re-check `AUTH_URL` and `CONTROL_PLANE_URL`.

---

## 10. Smoke tests

```bash
# Gateway health and provider registry
curl -s https://api.<domain>/health

# Dashboard reachable
curl -s -o /dev/null -w '%{http_code}\n' https://app.<domain>/login

# CORS preflight from the dashboard origin
curl -s -D - -o /dev/null -X OPTIONS https://api.<domain>/v1/chat/completions \
  -H 'Origin: https://app.<domain>' \
  -H 'Access-Control-Request-Method: POST'
# expect access-control-allow-origin: https://app.<domain>
```

In the dashboard:

1. Sign up, create an org and a project.
2. Create a gateway key (`gate_live_…`, shown once).
3. Send a request:

```bash
curl -sS -D - -X POST https://api.<domain>/v1/chat/completions \
  -H "Authorization: Bearer gate_live_..." \
  -H "Content-Type: application/json" \
  -d '{"model":"llama-3.3-70b-versatile","messages":[{"role":"user","content":"hello"}]}'
```

4. Confirm an audit event appears in the project's Audit tab and the dashboard
   counters update.
5. Set an hourly budget of 3 and confirm the 4th request returns `429
   budget_exhausted` with `x-occludra-budget-*` headers.
6. Enable loop protection, repeat the same request past the threshold, and
   confirm `429 loop_detected`.
7. Stop Presidio: the next request must fail closed with `500
   security_processing_error` (never forwarded unscanned).
8. Switch the project policy to `block` and send a PII prompt: expect `400
   blocked_pii` within the config cache TTL.
9. Disable the project's provider credential (or delete it): requests return
   `402 no_credentials`. The gateway must not fall back to `gateway.yaml` keys.

---

## 11. Operations

- **Deploy order:** migrations → web → gateway. The gateway tolerates a
  momentarily old schema only if the columns it reads already exist, so do not
  deploy it before a migration that adds audit/budget/loop columns.
- **Rollback:** redeploy the previous Vercel/Railway deployment. The database is
  forward-only; write a compensating migration instead of rolling back.
- **Secret rotation:** `GATEWAY_KEY_PEPPER` invalidates every gateway key (users
  must rotate keys); rotate `AUDIT_INGEST_SECRET` on both services together;
  `AUTH_SECRET` logs users out; `APP_ENCRYPTION_KEY` rotation requires
  re-encrypting provider credentials and is not automated in the MVP.
- **Backups:** Neon PITR/branches for control-plane data. Redis counters are
  disposable.
- **Logs:** Vercel function logs and Railway service logs (structlog JSON on the
  gateway). Audit events are in Postgres, not logs.
- **Scaling:** start with one gateway replica; revisit the audit sink's
  per-process queue and uvicorn workers before scaling out.
- **Costs to watch:** Neon compute/hour, Railway RAM for Presidio, Upstash
  command counts.

---

## 12. Client integration

Use the gateway origin, never the dashboard:

```bash
curl https://api.<domain>/v1/chat/completions \
  -H "Authorization: Bearer gate_live_..." \
  -H "Content-Type: application/json" \
  -d '{"model":"gpt-4.1-mini","messages":[{"role":"user","content":"hi"}]}'
```

Python SDK:

```python
from aisg import AISG

client = AISG(api_key="gate_live_...", base_url="https://api.<domain>/v1")
# or: export AISG_BASE_URL=https://api.<domain>/v1
```

The SDK's built-in default is the vendor cloud URL; always pass `base_url` (or
`AISG_BASE_URL`) for your deployment.

---

## 13. Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| `/health` returns `207 degraded` | Presidio unreachable: check `PRESIDIO_URL`, that Presidio has no public domain but is on the same Railway project/network, and its `PORT`. |
| `503 auth_unavailable` | Neon unreachable or `CLOUD_DATABASE_URL` wrong. The gateway fails closed; it never falls back to YAML auth in cloud mode. |
| `403` for a valid-looking key | `GATEWAY_KEY_PEPPER` differs between Vercel and Railway, or the key was revoked. |
| `x-occludra-budget: unavailable` | Redis/Upstash unreachable. Budgets/loops fail open by design; check `REDIS_URL` (`rediss://`) and Upstash status. |
| Browser CORS error | `CORS_ORIGINS` must be the exact `https://app.<domain>` origin (no trailing slash, no `*`). |
| Redirect loop or Auth.js `UntrustedHost`/cookie issues | `AUTH_URL` must exactly match the public HTTPS origin. |
| Prisma `P1001` / too many connections | Use the pooled Neon URL for `web`, direct for migrations/gateway; keep `connection_limit=1` in serverless. |
| `prisma migrate deploy` fails on the pooler | Use the direct Neon URL and remove `pgbouncer`/`connection_limit`. |
| Presidio restart/OOM | Increase Railway memory; the spaCy `en_core_web_lg` model is baked into the image at build time and loaded into RAM at startup (~500MB+). |
| Gateway starts with no providers | Image built without `config/` (use `Dockerfile.gateway` from the repo root, not `proxy-api/Dockerfile`). |
| Requests `502 upstream_auth_error` | The project provider key was rejected by the provider. Re-save it in the dashboard. |
| Audit page stays empty | `CONTROL_PLANE_URL` / `AUDIT_INGEST_SECRET` mismatch; ingestion returns `401`, or `503` when the secret is unset in Vercel. |

---

## 14. Self-hosted mode

`docker-compose.yml`, `config/gateway.yaml`, and `proxy-api/Dockerfile` are
unchanged by this runbook. With `CLOUD_MODE_ENABLED` unset/false, the gateway
authenticates from YAML and never touches Postgres or Redis. See the root
`README.md` for the self-hosted quickstart.
