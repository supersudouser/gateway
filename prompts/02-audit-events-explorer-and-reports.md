# Prompt 02 — Audit Events, Explorer, and Compliance Reports

## Goal
Implement audit event storage and a project audit-log explorer with filters and exportable reports, so security/compliance users can see what was allowed, redacted, or blocked (metadata-only by default).

## What it read
- `AGENTS.md`
- `prompts/00-cloud-foundation-auth-orgs.md`
- `prompts/01-gateway-keys-provider-config-and-policy.md`
- `proxy-api/app/routers/proxy.py` (emits request IDs, DLP outcome metadata, status paths; key runtime events)
- `proxy-api/app/models.py` (`DLPViolation`, response shapes)
- `proxy-api/app/log_utils.py` (secret scrubbing; logs currently metadata-oriented)
- `README.md` (PII/injection/blocking claims; cloud vs OSS scope)

## Assumptions
- Prompts 00-01 are implemented (auth/org/project/RBAC, keys, policies exist).
- For this prompt, audit events can be created via control-plane API ingestion endpoint(s) and/or seeded test events for UI development; full gateway runtime emission wiring is handled in Prompt 05.
- Audit events are metadata-only by default. Raw prompt/response content capture is out of scope and must not be added.
- Exports can be CSV/JSON in v1 (PDF optional later); export is generated server-side.

## Files that will change
- Modify: `web/prisma/schema.prisma` (add `AuditEvent`, optional `AuditExport`/report metadata model if needed)
- Create: `web/prisma/migrations/*`
- Create: `web/src/lib/validators/audit.ts`
- Create: `web/src/lib/audit.ts` (query builders, redaction-safe serialization, CSV export helper)
- Create: `web/src/app/api/projects/[projectId]/audit-events/route.ts` (GET list/filter; POST internal-ingest only if explicitly protected)
- Create: `web/src/app/api/projects/[projectId]/audit-events/export/route.ts` (GET/POST export)
- Create: `web/src/app/(app)/projects/[projectId]/audit/page.tsx`
- Create: `web/src/components/audit/audit-filters.tsx`
- Create: `web/src/components/audit/audit-table.tsx`
- Create: `web/src/components/audit/audit-detail-drawer.tsx`
- Modify: `web/src/app/(app)/projects/[projectId]/layout.tsx` or nav (add Audit link)
- Create/modify: tests under `web/src/**/__tests__` or `web/tests/*`

## Implementation requirements
1. **Audit event schema/storage**
   - Store: request_id, org/project, api_key_id (nullable), provider, model, outcome, status_code, `pii_detected`, `dlp_action`, `violation_count`, `entity_types` (string[]/JSON), latencies (`total`, `dlp`, `upstream`), error_code/message-safe summary, timestamp.
   - Outcomes should support at least: `allowed`, `redacted`, `blocked_pii`, `blocked_prompt_injection`, `blocked_dlp_unavailable`, `error`.
   - Append-only behavior in application code (no update/delete endpoints).
2. **Audit explorer UI**
   - Filter bar: date range, outcome, provider, model, request_id, entity type, status code.
   - Table columns: time, request_id, key (masked/prefix), provider/model, outcome badge, detections, total latency, status.
   - Detail drawer shows full metadata for selected event (no raw content).
   - Pagination (cursor or page-based) and empty/loading/error states.
3. **Exports / report download**
   - Server-side export endpoint for filtered results (CSV and/or JSON).
   - Filename includes project and date range.
   - Export includes filter metadata and generation timestamp.
   - RBAC: viewer/auditor can view/export; only authorized roles can trigger if restricted by design.
4. **Safety in UI/API**
   - Never display raw prompts/responses/PII values.
   - Entity types/counts are allowed; raw matched strings are not stored or rendered.
5. **Performance/indexing**
   - Add DB indexes for common filters: `(project_id, created_at desc)`, `(project_id, outcome)`, `(project_id, request_id)`, `(project_id, provider)`.

## Security requirements
- All audit routes require auth + project membership + RBAC server-side.
- No raw prompt/response/secret/PII value fields in schema or API responses.
- Export endpoints must not leak data across org/project boundaries (enforce project scoping in query).
- If an ingestion endpoint is added, protect it with a server-only secret/HMAC (not browser-accessible) and validate payload schema.
- Log errors without sensitive payload bodies.

## Acceptance criteria
- A project member can open Audit page and see audit events for that project only.
- Filters return correct results and detail drawer shows event metadata.
- Export downloads filtered audit data (CSV/JSON) with metadata header/columns.
- No UI/API exposes raw prompt/response content or raw PII values.
- User from another org/project cannot read or export audit events.

## Checks to run
- `cd web && npm run lint`
- `cd web && npx tsc --noEmit`
- `cd web && npm run test` (add tests for filter/query serialization and CSV/export safety)
- `cd web && npm run build`
- `cd /home/ctech/code/gateway/proxy-api && pytest -q`

## How to verify it
1. Run migrations and start web app.
2. Seed a few audit events (script or protected dev endpoint) covering allowed/redacted/blocked/injection/error outcomes.
3. Open `/projects/:projectId/audit` and confirm table renders.
4. Apply filters (outcome=`blocked_prompt_injection`, date range, request_id) and confirm results.
5. Open event detail drawer and confirm metadata fields are present.
6. Export filtered results and confirm file contents match filters and contain no raw prompt/PII content.
7. Attempt cross-project access as unauthorized user and confirm 403/404.
