# 07B — DB-backed provider credentials and DLP policy (cloud mode)

Status: **implemented** (gateway reads provider credentials and DLP policy from Postgres in cloud mode)
Depends on: Phase 7 deployment wiring (committed), Phases 1–6 (committed)

## Problem

The dashboard lets a tenant store provider API keys and a per-project DLP policy,
and both are persisted in Postgres (`provider_credentials`, `dlp_policies`). The
gateway, however, still resolves provider keys and DLP policy from
`config/gateway.yaml` (`get_provider_keys()`, `get_dlp_policy()`).

Consequences today:

- Hosted traffic ignores dashboard settings — a tenant cannot bring its own
  provider key, and every tenant shares the keys in the bundled YAML.
- DLP policy changes in the dashboard have no effect on enforcement.
- `docs/deployment.md` documents this as a known limitation of the MVP.

This is the last functional gap between the control plane and the data plane.

## Goal

In cloud mode, resolve **provider credentials** and **DLP policy** per request
from the control-plane database for the authenticated project. Self-hosted mode
(cloud mode off) keeps reading `gateway.yaml` exactly as it does today.

## Non-goals

- No web/control-plane changes (schema already exists; no new API routes).
- No usage-counter changes, audit schema changes, or billing work.
- No secret rotation UI, no provider allowlists, no policy version history UI.
- No change to Presidio's detection logic or `/process` contract.

## Decisions (assumed unless overridden)

1. **No YAML fallback for provider keys in cloud mode.** If the project has no
   active credential row, the request fails with `402 no_credentials`. Shared
   YAML keys must never fund tenant traffic. No env escape hatch in this phase.
2. **DLP falls back to `gateway.yaml` defaults when a project has no policy row.**
   The YAML policy is the security floor, so an unconfigured project still gets
   redaction + prompt-injection blocking. A row, when present, fully replaces
   action/threshold/entities.
3. **`PROMPT_INJECTION` is always enforced**, even if a stored entity list omits
   it. The handler appends it before calling Presidio, mirroring
   `updateDlpPolicyForUser`.
4. **`provider_credentials.default_model` is used** when the request supplies no
   `model` and no `x-model` header, before falling back to
   `settings.default_model`.
5. **Credential status must be `active`.** Disabled rows are treated as absent
   (`402`). Rows whose encrypted secret is empty or fails to decrypt are also
   treated as absent, but decryption failure is logged (without secret material).
6. **Cache TTL** is a new setting `cloud_config_cache_ttl_seconds` (default 30s),
   matching the key/budget cache behaviour. Dashboard changes apply within one
   TTL; no explicit invalidation channel.
7. **Add `cryptography` as a dependency** (`cryptography~=44.0`). It is not
   currently installed in the gateway image, and AES-GCM decryption is not
   practical without it.

## Implementation

### 1. New module `proxy-api/app/project_config.py`

Mirror the structure of `budget.py` / `cloud_auth.py` (small, typed, cached).

```python
class ProjectConfigUnavailable(Exception):
    """Raised when provider/policy lookup or decryption cannot complete."""


@dataclass(frozen=True)
class ProviderCredential:
    provider: str
    api_key: str          # decrypted, never logged
    default_model: str | None
    status: str


@dataclass(frozen=True)
class ProjectDlpPolicy:
    action: str            # "redact" | "block"
    confidence_threshold: float
    entities: tuple[str, ...]
    version: int
```

- `decrypt_secret(payload: str, key: bytes) -> str`
  Mirror `web/src/lib/crypto.ts` exactly: payload `v1:<iv b64>:<tag b64>:<ct b64>`,
  AES-256-GCM, 12-byte IV, key = base64 or 64-char hex decoding to 32 bytes.
  Reject unknown versions / wrong IV length / bad tag (raise, never return
  partial plaintext).
- `load_encryption_key(raw: str) -> bytes` — same parsing rules as the web
  helper (regex for 64-hex, else base64); raise on wrong length.
- `PostgresProviderCredentialLoader(pool, *, cache_ttl_seconds=30, clock=...)`
  with:

```sql
SELECT provider, encrypted_api_key, default_model, status
FROM provider_credentials
WHERE project_id = $1 AND provider = $2 AND status = 'active'
```

  Cache both hits and misses per `(project_id, provider)` for the TTL.
- `PostgresDlpPolicyLoader(pool, *, cache_ttl_seconds=30, clock=...)` with:

```sql
SELECT action::text AS action, confidence_threshold, entities_json, version
FROM dlp_policies
WHERE project_id = $1
```

  `entities_json` is a JSON array of strings; tolerate malformed values by
  falling back to `None` (defaults apply).
- `ProjectConfigService(credential_loader, policy_loader, encryption_key)`:
  - `async credential(project_id, provider) -> ProviderCredential | None`
  - `async dlp_policy(project_id) -> ProjectDlpPolicy | None`
  Decrypt inside the loader/service, not in the router, so plaintext never
  reaches logs or audit state.
- Use `cryptography.hazmat.primitives.ciphers.aead.AESGCM`.

### 2. Settings (`proxy-api/app/config.py`)

Add:

```python
app_encryption_key: str = ""              # APP_ENCRYPTION_KEY, shared with web
cloud_config_cache_ttl_seconds: int = 30  # provider/DLP cache TTL
```

Both optional; empty key disables DB-backed credentials with a startup warning.

### 3. Runtime (`proxy-api/app/cloud_runtime.py`)

- Build `ProjectConfigService` when `pool` and `app_encryption_key` are present.
- Add it to `CloudRuntime` (`project_config: ProjectConfigService | None`).
- Log `cloud_project_config_ready` / `cloud_project_config_disabled` (reason:
  no encryption key). Never log the key.

### 4. Proxy handler (`proxy-api/app/routers/proxy.py`)

Step 5 (provider credentials):

- Cloud mode + service configured → `await runtime.project_config.credential(project_id, provider_name)`.
  - `None` → `402 no_credentials` (message points at the dashboard, not YAML).
  - `ProjectConfigUnavailable` → `503 config_unavailable` (fail closed, emit audit
    with `error_code="config_unavailable"`).
- Cloud mode + service **not** configured (no encryption key) → `503` with a
  clear message, instead of silently using YAML keys.
- Self-hosted mode → unchanged `get_provider_keys()` path.
- `model_name` resolution: `x-model` → `body.model` → credential `default_model`
  → `settings.default_model`. Note `provider_name` is still resolved before the
  credential lookup, so `default_model` applies only to the resolved provider.

Step 6 (DLP):

- Cloud mode + policy row → `action`, `confidence_threshold`, `entities`.
- Cloud mode, no row → `gateway.yaml` defaults (decision 2).
- Always append `PROMPT_INJECTION` to the entity list (dedup) before calling
  `dlp.process_messages`, so injection blocking cannot be disabled by data.
- Keep the existing `has_injection → block` logic untouched.
- `ProjectConfigUnavailable` during policy lookup → `503`, same as step 5.

### 5. Dependency

- `proxy-api/requirements.txt`: add `cryptography~=44.0` under the cloud-mode
  section with a comment (needed to decrypt tenant provider keys).
- No change to `presidio/`.

### 6. Tests (`proxy-api/tests/`)

New `test_project_config.py`:

- `decrypt_secret` round-trip against a **fixed fixture** produced by the web
  format (`v1:...`), plus rejection of: wrong version, wrong IV length, bad tag,
  non-32-byte key, malformed payload.
- Loader caching (hit, miss cached, TTL expiry via fake clock) and status filter.
- `ProjectConfigService` returns `None` for empty/undecryptable secrets and for
  missing rows; raises `ProjectConfigUnavailable` on pool errors.
- Entity normalization: `PROMPT_INJECTION` appended once, order preserved.

Update `test_proxy.py` / new `test_proxy_cloud_config.py` with a fake runtime:

- Cloud request uses the DB credential (assert the decrypted key reaches the
  upstream call, YAML key ignored).
- Missing credential → `402`; disabled credential → `402`.
- Lookup raises → `503` and audit event `config_unavailable`.
- Cloud mode with service absent → `503`.
- DLP row `block` → `400 blocked_pii`; `redact` → redacted messages forwarded;
  stored entities without `PROMPT_INJECTION` still block injection.
- `default_model` used when the request omits `model`.
- Self-hosted path unchanged (existing tests must keep passing).

### 7. Docs / env

- `docs/deployment.md`: delete the "provider/DLP still read from YAML" known
  limitation; document that the gateway needs `APP_ENCRYPTION_KEY` (same value as
  Vercel) and that rotating it requires re-saving every tenant credential.
- `proxy-api/.env.production.example` and `.env.example`: add
  `APP_ENCRYPTION_KEY=` (commented, cloud mode only).
- `README.md`: one line in the cloud section noting DB-backed provider/DLP.
- `web/.env.production.example`: note the key must match the gateway.

## Security rules

- Decrypted keys stay in request scope; never logged, never in audit events,
  never in exceptions that reach the client.
- Decrypt/lookup failures fail closed (`503`), never fall back to YAML keys.
- Audit events remain metadata-only (no raw prompt, no PII, no secrets).
- Prompt-injection blocking stays unconditional.
- Cap credential cache entries per project/provider; no unbounded growth beyond
  the project × provider matrix (bounded by design).

## Verification

1. `python -m pytest proxy-api/tests -q` — all green (existing + new).
2. `docker build -f Dockerfile.gateway -t occludra-gateway:deploy .` and
   `docker run --rm occludra-gateway:deploy python -c "import cryptography; print(cryptography.__version__)"`.
3. Local end-to-end (manual, documented in the PR notes):
   - `docker compose -f docker-compose.cloud.yml up -d`
   - seed a project, API key, provider credential (encrypted with the same key)
     and a `block` policy
   - run the gateway with `CLOUD_MODE_ENABLED=true`, `APP_ENCRYPTION_KEY=...`
   - send a PII prompt with the project key → expect `400 blocked_pii`
   - delete the policy row → expect redaction with the YAML default policy
   - remove the credential → expect `402 no_credentials`
4. `cmd /c "cd web && npm run lint && npm run typecheck && npm run test"`
   (only env-example docs change; run to be safe).

## Risks

- **Key mismatch between Vercel and Railway** breaks provider credentials; the
  gateway surfaces `503` and logs `provider_credential_decrypt_failed`. Documented.
- **30s staleness** after a dashboard change; acceptable for the MVP and
  consistent with key revocation behaviour.
- **`cryptography` wheel** adds ~10MB to the gateway image; prebuilt wheels exist
  for `linux/amd64` and `linux/arm64`.

## Estimated size

~1 new module (~200 lines), ~120 lines of router changes, ~250 lines of tests,
docs/env updates. No schema changes, no web code changes.
