# Ladon — AI Security Gateway

Ladon is an OpenAI-compatible AI security gateway that sits between your application and LLM providers. It scans requests for PII, secrets, and prompt-injection attempts before anything reaches the model, then redacts or blocks according to policy.

The repository contains both:

- **Self-hosted data plane** (`proxy-api/` + `presidio/`) — the gateway and DLP service, runnable with Docker Compose and configured from `config/`.
- **Cloud control plane** (`web/`) — a Next.js + Prisma/Postgres dashboard and API for organizations, teams, projects, gateway keys, provider credentials, DLP policies, audit events, usage metrics, budgets, and loop protection.

## Architecture

```text
                    ┌─────────────────────────────────────┐
                    │           Ladon Gateway             │
Client ──POST /v1──▶│ auth → loop → budget → DLP → route  │──▶ LLM provider
                    └──────────────┬──────────────────────┘
                                   │
                          ┌────────▼────────┐
                          │ Presidio (/process)│
                          └─────────────────┘

Cloud mode only:
Gateway ──▶ Postgres (keys, credentials, policies, budgets, loops)
Gateway ──▶ Redis (budget and loop counters)
Gateway ──▶ Control plane audit ingestion
```

| Component | Path | Role |
| --- | --- | --- |
| Gateway | `proxy-api/` | FastAPI/LiteLLM OpenAI-compatible proxy: auth, rate limit, DLP enforcement, provider routing, cloud-mode budgets/loops, audit emission |
| DLP service | `presidio/` | FastAPI wrapper around Microsoft Presidio + spaCy for PII/secret/injection detection and redaction |
| Control plane | `web/` | Next.js App Router UI and route handlers backed by Prisma + PostgreSQL |
| Shared config | `config/` | Self-hosted `gateway.yaml` (providers, API keys, DLP defaults) and `providers.json` |
| Python SDK | `sdk/python/` | Typed `aisg` Python client for the gateway API |

## Current Capabilities

### Data plane

- OpenAI-compatible `POST /v1/chat/completions` endpoint with streaming support.
- Eight provider integrations: Groq, OpenAI, Anthropic, Together, Gemini, Mistral, DeepInfra, and xAI.
- PII and secret detection via Presidio plus custom recognizers for API keys, AWS access keys, private keys, GitHub tokens, and Slack webhooks.
- `redact` or `block` DLP actions with a configurable confidence threshold and entity list.
- Prompt-injection detection is always enforced, even when the project policy excludes `PROMPT_INJECTION`.
- Fail-closed security: a Presidio failure blocks the request rather than forwarding it unscanned.
- Per-key in-memory rate limiting, request body size limits, structured logs with secret scrubbing, and metadata-only responses.
- Cloud mode adds database-backed API-key auth, per-project provider credentials and DLP policy, request budgets, recursive loop protection, and audit-event emission.

### Cloud control plane

- Email/password signup and login using Auth.js credentials + server-side sessions.
- Organizations, teams, and projects with Owner / Admin / Member / Viewer RBAC.
- Gateway API key creation, rotation, and revocation. Raw keys are shown once and only hashes/masked previews are stored.
- Per-project provider credentials encrypted at rest with AES-256-GCM; masked previews only in the UI; optional default model per provider.
- Per-project DLP policy management with validation and forced prompt-injection enforcement.
- Audit explorer with metadata-only events, filtering, pagination, and CSV/JSON export.
- Dashboard usage metrics and service health visibility.
- Per-project request budgets (hourly/daily/monthly) enforced in the gateway using Redis counters.
- Per-project recursive loop protection with configurable windows, thresholds, fingerprints, cooldowns, and model allowlists.

### Current scope

The current implementation does **not** include billing/subscriptions/payment processing, SSO/SAML/SCIM, SIEM connectors, hybrid VPC agents, semantic caching, or a distributed enterprise routing layer. Billing has a design prompt under `prompts/` but is not implemented. Historical implementation prompts are retained under `prompts/`.

## Quickstart — Self-Hosted

### Prerequisites

- Docker and Docker Compose

### 1. Configure

```bash
cp .env.example .env
```

Edit `.env` and add at least one provider key plus a gateway API key:

```dotenv
GROQ_API_KEY=gsk_your_key_here
OPENAI_API_KEY=sk-your_key_here
ANTHROPIC_API_KEY=sk-ant-your_key_here
AISG_API_KEY=change-me-to-a-real-secret
```

Self-hosted provider routing and default DLP policy live in `config/gateway.yaml`; provider LiteLLM mappings live in `config/providers.json`.

### 2. Start the gateway and Presidio

```bash
docker compose up --build
```

The first build downloads the spaCy model used by Presidio and can take several minutes. The gateway waits for Presidio to become healthy before accepting requests.

### 3. Send a request

```bash
curl http://localhost:8000/v1/chat/completions \
  -H "Authorization: Bearer change-me-to-a-real-secret" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "llama-3.3-70b-versatile",
    "messages": [
      {"role": "user", "content": "Summarize this: my email is alice@acme.com"}
    ]
  }'
```

Optional headers:

- `x-provider` — override the default provider (`groq`, `openai`, `anthropic`, `together`, `gemini`, `mistral`, `deepinfra`, `xai`).
- `x-model` — override the request model.

Responses include `aisg_metadata` with provider/model routing, DLP action, latency, and detected entity metadata. Raw prompts and PII values are not stored by the control plane.

### 4. Check health

```bash
curl http://localhost:8000/health
```

`200` is healthy; `207` indicates a degraded dependency (for example, Presidio is unreachable).

### 5. Use the Python SDK

```bash
pip install aisg
```

```python
from aisg import AISG

client = AISG(
    api_key="change-me-to-a-real-secret",
    base_url="http://localhost:8000/v1",
)

response = client.chat.create(
    model="llama-3.3-70b-versatile",
    messages=[{"role": "user", "content": "My email is alice@acme.com"}],
)

print(response.aisg_metadata.pii_detected)
```

See [`sdk/python/README.md`](sdk/python/README.md) for the full SDK documentation.

## Local Cloud Mode

`docker-compose.cloud.yml` starts the local development Postgres and Redis used by the control plane and gateway cloud mode. It does not modify the self-hosted `docker-compose.yml`.

### 1. Start Postgres and Redis

```bash
docker compose -f docker-compose.cloud.yml up -d
```

Local defaults match `web/.env.example`:

- Postgres: `postgresql://occludra:occludra_dev_password@localhost:5432/occludra_cloud`
- Redis: `redis://localhost:6379/0`

### 2. Start the control plane

```bash
cd web
cp .env.example .env
# Generate server-only secrets:
#   openssl rand -base64 32   # AUTH_SECRET
#   openssl rand -base64 32   # APP_ENCRYPTION_KEY (must decode to 32 bytes)
#   openssl rand -hex 32      # GATEWAY_KEY_PEPPER
#   openssl rand -hex 32      # AUDIT_INGEST_SECRET
npm install
npm run db:migrate
npm run dev
```

Open `http://localhost:3000/signup`, create an account, then create an organization, a project, a provider credential, a DLP policy, and a gateway key (`gate_live_…`).

### 3. Run the gateway in cloud mode

Set these on the gateway (matching `web/.env` values for the shared secrets):

```dotenv
CLOUD_MODE_ENABLED=true
CLOUD_DATABASE_URL=postgresql://occludra:occludra_dev_password@localhost:5432/occludra_cloud
REDIS_URL=redis://localhost:6379/0
GATEWAY_KEY_PEPPER=<same as web>
APP_ENCRYPTION_KEY=<same as web>
AUDIT_INGEST_SECRET=<same as web>
CONTROL_PLANE_URL=http://localhost:3000
PRESIDIO_URL=http://localhost:3000
```

Cloud-mode behavior:

- Gateway keys, provider credentials, and DLP policy are loaded per project from Postgres.
- The gateway does **not** fall back to `gateway.yaml` provider keys. A project with no active credential returns `402 no_credentials`.
- DLP policy changes and credential updates take effect within the config cache TTL (default 30 seconds).
- If a project has no stored DLP policy row, the gateway uses the YAML default policy.
- Prompt injection remains enforced regardless of the project's redact/block setting.
- Budget and loop-protection state lives in Redis. Redis outages fail open for those checks with visible headers; Postgres auth failures remain fail-closed.
- With `CLOUD_MODE_ENABLED` unset or false, self-hosted behavior is unchanged and the gateway never opens Postgres/Redis connections.

## API Surface

### Gateway

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/v1/chat/completions` | OpenAI-compatible chat completions endpoint. Bearer auth. |
| `GET` | `/health` | Gateway health plus Presidio connectivity and enabled providers. |

Presidio is an internal service in production:

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/process` | DLP detection/redaction/anonymization. |
| `GET` | `/health` | Presidio health. |

Common gateway error codes: `invalid_request` (`400`), `blocked_pii` / `blocked_prompt_injection` (`400`), `no_credentials` (`402`), `invalid_api_key` (`403`), `budget_exhausted` / `loop_detected` (`429`), `config_unavailable` (`503`), and `security_processing_error` (`500`).

Machine-readable API artifacts live under [`docs/api/`](docs/api/).

### Control plane

The Next.js control plane exposes authenticated server routes under `web/src/app/api/`:

- Auth/session: `/api/auth/*`, `/api/auth/signup`, `/api/session`
- Organizations/teams/projects: `/api/orgs`, `/api/teams`, `/api/projects`
- Project keys: `/api/projects/:projectId/keys`, key rotate/revoke routes
- Provider credentials: `/api/projects/:projectId/providers`
- DLP policy: `/api/projects/:projectId/policy`
- Audit: `/api/projects/:projectId/audit-events`, `/audit-events/export`
- Usage: `/api/projects/:projectId/usage`
- Budget: `/api/projects/:projectId/budget`
- Loop protection: `/api/projects/:projectId/loop`
- Internal audit ingestion: `/api/internal/audit-events` (bearer `AUDIT_INGEST_SECRET`)

See [`web/README.md`](web/README.md) for route details, permissions, and data-model notes.

## Security Model

- **Fail-closed DLP:** Presidio errors block the request with `security_processing_error`; requests are never forwarded unscanned.
- **Prompt injection always blocked:** the control plane and gateway force `PROMPT_INJECTION` into the entity set.
- **Metadata-only audit by default:** audit records contain IDs, outcomes, status codes, counts, entity types, and latencies — no raw prompts, responses, or PII values.
- **Secrets stay server-side:** provider API keys are encrypted at rest with AES-256-GCM and only masked previews are returned to the browser.
- **Gateway key hashing:** gateway API keys are stored as HMAC-SHA256 hashes with `GATEWAY_KEY_PEPPER`; the raw `gate_live_…` key is shown once at creation.
- **Rate limiting and payload guards:** per-key request limiting and a maximum request body size are enforced by the gateway.
- **Log scrubbing:** structured logs mask API keys and tokens.

Never commit `.env` files or secrets. Use the production templates (`web/.env.production.example`, `proxy-api/.env.production.example`) as references only.

## Cloud Deployment

The deployment runbook lives in [`docs/deployment.md`](docs/deployment.md). Recommended hosting shape:

| Component | Platform |
| --- | --- |
| Control plane (`web/`) | Vercel |
| PostgreSQL | Neon |
| Redis counters | Upstash |
| Presidio | Railway private service (Docker) |
| Gateway (`proxy-api/`) | Railway public service via `Dockerfile.gateway` |

Key deployment rules:

- Apply Prisma migrations with the **direct** Postgres URL before deploying new web code: `cd web && npm run db:deploy`.
- Use the pooled Postgres URL for Vercel serverless functions and the direct URL for migrations and the long-lived gateway pool.
- `APP_ENCRYPTION_KEY`, `GATEWAY_KEY_PEPPER`, and `AUDIT_INGEST_SECRET` must match between Vercel and the Railway gateway where applicable.
- `AUTH_URL` must exactly match the dashboard's public origin.
- Keep Presidio private; set `PRESIDIO_URL` to its private network address on the gateway.

## Project Structure

```text
.
├── proxy-api/                 # FastAPI gateway (data plane)
│   ├── app/                   # Routers, auth, DLP, providers, cloud runtime, audit, budget, loops
│   └── tests/                 # Gateway test suite
├── presidio/                  # Presidio DLP service + custom recognizers
├── config/                    # Self-hosted gateway.yaml + providers.json
├── web/                       # Next.js control plane (UI + API route handlers)
│   ├── prisma/                # Schema and migrations
│   └── src/                   # App Router pages, components, libs, API routes
├── sdk/python/                # Python SDK package (`aisg`)
├── docs/
│   ├── deployment.md          # Cloud deployment runbook
│   └── api/                   # OpenAPI and Postman artifacts
├── prompts/                   # Implementation history and design notes
├── Dockerfile.gateway         # Root-context production gateway image
├── docker-compose.yml         # Self-hosted gateway + Presidio
├── docker-compose.cloud.yml   # Local Postgres + Redis for cloud mode
├── .env.example               # Self-hosted / gateway environment template
└── railway.json               # Railway gateway config
```

## Development and Checks

### Gateway / Python

```bash
python -m pytest proxy-api/tests -q
```

### Web / Control Plane

```bash
cd web
npm run lint
npm run typecheck
npm run test
npm run build
```

### SDK

```bash
cd sdk/python
pytest -q
```

## Compatibility Identifiers

To avoid breaking existing clients, deployments, and stored data, some technical identifiers retain the legacy `occludra` name even though the product is branded **Ladon**:

- Response headers `x-occludra-budget*` and `x-occludra-loop*` (plus CORS exposure configuration)
- Redis key prefixes `occludra:budget` and `occludra:loop`
- Local/control-plane database and container identifiers such as `occludra_cloud`, `occludra`, `occludra-cloud-postgres`, and `occludra-cloud-redis`
- npm package name `occludra-cloud-web`
- Existing Docker image tag examples (`occludra-gateway`, `occludra-presidio`) and historical prompts

Do not rename these identifiers without a dedicated backward-compatible migration.

## Documentation

- [Deployment runbook](docs/deployment.md)
- [Control plane documentation](web/README.md)
- [Python SDK documentation](sdk/python/README.md)
- [Contributing guide](CONTRIBUTING.md)
- [Security policy](SECURITY.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)

## License

Apache 2.0 — see [LICENSE](LICENSE).
