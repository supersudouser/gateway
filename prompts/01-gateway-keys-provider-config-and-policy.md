# Prompt 01 — Project Gateway Keys, Provider Credentials, and DLP Policy (Control Plane)

## Goal
Add project-scoped security configuration management in the cloud control plane: gateway API keys, upstream provider credentials, and DLP policy settings, with secure storage and RBAC-protected UI/API flows.

## What it read
- `AGENTS.md`
- `prompts/00-cloud-foundation-auth-orgs.md` (foundation dependency)
- `proxy-api/app/auth.py` (current static key auth behavior)
- `proxy-api/app/config.py` (`get_provider_keys`, `get_api_keys`, `get_dlp_policy`, YAML env substitution)
- `proxy-api/app/routers/proxy.py` (uses provider keys and DLP policy; prompt injection always blocked)
- `proxy-api/app/dlp.py` (redact/block flow, fail-closed semantics)
- `config/gateway.yaml` and `config/providers.json` (self-hosted config shapes)
- `sdk/python/aisg/client.py` and `README.md` (expected client-facing auth/usage model)

## Assumptions
- Prompt 00 is implemented (auth/org/project/membership/RBAC primitives exist).
- Gateway data plane will be integrated to read cloud config in a later prompt; this prompt focuses on control-plane CRUD/storage and UI.
- Provider credential "test connection" may be implemented as a minimal server-side validation (format/provider-known check) unless a safe live probe is added; no browser-side provider calls.
- Gateway keys are for customer apps calling the Occludra gateway (`Authorization: Bearer <key>`), distinct from user login sessions.

## Files that will change
- Modify: `web/prisma/schema.prisma` (add `GatewayApiKey`, `ProviderCredential`, `DlpPolicy` models; enums/relations)
- Create: `web/prisma/migrations/*` (migration for new tables)
- Create: `web/src/lib/crypto.ts` (encrypt/decrypt provider secrets using env key; server-only)
- Create: `web/src/lib/api-keys.ts` (generate key, hash/verify, prefix/mask helpers)
- Create: `web/src/lib/validators/keys.ts`, `providers.ts`, `policy.ts`
- Create: `web/src/app/api/projects/[projectId]/keys/route.ts`
- Create: `web/src/app/api/projects/[projectId]/keys/[keyId]/rotate/route.ts`
- Create: `web/src/app/api/projects/[projectId]/keys/[keyId]/revoke/route.ts`
- Create: `web/src/app/api/projects/[projectId]/providers/route.ts`
- Create: `web/src/app/api/projects/[projectId]/policy/route.ts`
- Create: `web/src/app/(app)/projects/[projectId]/keys/page.tsx`
- Create: `web/src/app/(app)/projects/[projectId]/providers/page.tsx`
- Create: `web/src/app/(app)/projects/[projectId]/policy/page.tsx`
- Create/modify shared UI components under `web/src/components/*` (tables/forms/dialogs/badges)
- Modify: `web/.env.example` (add encryption key / app secrets needed)
- Modify: `web/README.md` (new env vars and pages)

## Implementation requirements
1. **Gateway API keys (project-scoped)**
   - Create key endpoint generates a random key, returns plaintext only once in creation response.
   - Persist only `key_hash` + `key_prefix` (and optional last4/masked metadata); never persist raw key.
   - List endpoint returns masked metadata only (name, prefix, status, created by/at, last used).
   - Support revoke and rotate (rotate = create new + revoke old or equivalent atomic server-side flow).
   - Enforce RBAC: viewer cannot create/rotate/revoke; member/admin/owner can per policy chosen (document in code).
2. **Provider credentials**
   - Per project/provider record (unique on project+provider).
   - Store upstream provider API key encrypted at rest; UI receives masked value only.
   - Support upsert/update and disable/remove behavior (soft status preferred).
   - Provider list should be based on known providers from `config/providers.json` (copy a small shared constant into `web` or read a local JSON copy) to avoid free-text provider drift.
3. **DLP policy management**
   - Per-project policy with fields: `action` (`redact|block`), `confidence_threshold`, selected `entities`.
   - UI shows entity toggles grouped (PII, secrets, threat). `PROMPT_INJECTION` is visible but locked/enforced.
   - API/server must force `PROMPT_INJECTION` to remain enabled and cannot disable it.
   - Version policy changes (increment version on update) and store `updated_by`/timestamp.
4. **UI pages**
   - Keys page: table + "Create key" modal (copy-once secret display), rotate/revoke actions with confirmation.
   - Providers page: provider cards/forms for key entry/update, masked status display.
   - Policy page: redact/block selector, threshold control, entity toggles, save state, read-only note that prompt injection is always blocked.
   - All pages handle loading/empty/error/success states.
5. **Validation and error handling**
   - Zod schemas for all route inputs.
   - Consistent 400/401/403/404 responses.
   - Do not leak secrets in error messages/logs.

## Security requirements
- Never return raw provider secrets after save; never return raw gateway key except once at creation.
- Encrypt provider secrets at rest using a server-side key from env (e.g. `APP_ENCRYPTION_KEY`); fail startup/action clearly if missing.
- Hash gateway keys using a secure one-way method (Argon2/bcrypt/scrypt or HMAC-SHA256 with server pepper, documented) and compare constant-time.
- All routes require authenticated session; all project-scoped routes require org membership + RBAC.
- Server-side enforcement only for secret handling, hashing, encryption, and RBAC.
- Prompt injection blocking must remain always-on in stored policy and API responses.

## Acceptance criteria
- Admin/owner can create a gateway key and see the plaintext once; subsequent list calls show masked metadata only.
- Rotate/revoke flows work and revoked keys are clearly marked inactive.
- Provider credentials can be saved/updated per project and are displayed masked.
- DLP policy can be saved and reloaded; prompt injection cannot be disabled via UI or API.
- Unauthorized/forbidden users cannot access or mutate another project's config.
- No plaintext provider keys or gateway keys are stored in DB.

## Checks to run
- `cd web && npm run lint`
- `cd web && npx tsc --noEmit`
- `cd web && npm run test` (add unit tests for key hashing/masking/encryption helpers and policy validation)
- `cd web && npm run build`
- `cd /home/ctech/code/gateway/proxy-api && pytest -q`

## How to verify it
1. Run web app + DB migrations.
2. Create/login user, create org/project.
3. Open project Keys page, create a key, copy it, refresh page and confirm only masked prefix remains.
4. Revoke/rotate key and confirm status changes.
5. Open Providers page, save a provider key, refresh and confirm masked display only.
6. Open Policy page, set `redact`, threshold `0.6`, toggle entities, save, refresh and confirm persistence.
7. Attempt to disable `PROMPT_INJECTION` via UI/API payload and confirm server keeps it enabled.
8. Verify DB records contain hashed/encrypted secrets, not plaintext.
