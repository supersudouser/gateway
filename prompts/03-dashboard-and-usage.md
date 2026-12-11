# Prompt 03 — Basic Dashboard and Usage Visibility

## Goal
Add a basic authenticated dashboard that shows project usage and security outcomes (requests, redactions/blocks, recent audit activity, and basic latency/health visibility) without any billing or subscription features.

## What it read
- `AGENTS.md`
- `prompts/00-cloud-foundation-auth-orgs.md`
- `prompts/01-gateway-keys-provider-config-and-policy.md`
- `prompts/02-audit-events-explorer-and-reports.md`
- `proxy-api/app/routers/proxy.py` (request metadata/latency/DLP outcome fields)
- `proxy-api/app/routers/health.py` and `README.md` (health semantics)

## Assumptions
- Prompts 00-02 are implemented (auth, projects, policies/keys, audit events and explorer exist).
- No billing, Stripe, plans, invoices, or budget enforcement in this implementation.
- Usage metrics are computed from stored audit events (and/or a simple `usage_counters` table if already added); DB aggregation is acceptable for MVP.
- Gateway/Presidio health can be shown as a simple status card using a server-side fetch to configured gateway health endpoint (or "Not configured" state if unavailable).

## Files that will change
- Modify: `web/prisma/schema.prisma` only if a simple `usage_counters` table is needed (optional)
- Create: `web/prisma/migrations/*` (only if schema changes)
- Create: `web/src/lib/usage.ts` (aggregation queries/helpers)
- Create: `web/src/lib/validators/usage.ts` (query/range validation)
- Create: `web/src/app/api/projects/[projectId]/usage/route.ts`
- Create: `web/src/app/(app)/overview/page.tsx` (or project dashboard page)
- Create: `web/src/app/(app)/projects/[projectId]/overview/page.tsx` (if project-scoped dashboard is preferred)
- Create: `web/src/components/dashboard/metric-cards.tsx`
- Create: `web/src/components/dashboard/recent-events-table.tsx`
- Create: `web/src/components/dashboard/outcome-chart.tsx` (simple chart/table; no heavy viz dependency required)
- Create: `web/src/components/dashboard/health-card.tsx`
- Modify: authenticated nav/layout to link Dashboard/Overview
- Modify: `web/README.md` (dashboard/usage endpoint notes)

## Implementation requirements
1. **Overview dashboard UI**
   - Show key metrics for a selected project and time range (default last 24h or 7d): total requests, allowed, redacted, blocked (PII), blocked (prompt injection), errors.
   - Show average latency (and DLP latency if available).
   - Show recent audit events table (latest 10-20) with links to audit detail/page.
   - Show basic health card (gateway status / Presidio status when available).
   - Empty/loading/error states.
2. **Usage API**
   - `GET /api/projects/:projectId/usage?range=24h|7d|30d` (or equivalent) returns aggregated metrics and timeseries buckets.
   - Response includes totals and counts by outcome; no raw prompt/PII content.
   - Validate query params with Zod.
3. **Data source**
   - Aggregate from `audit_events` by `project_id` and time window.
   - Use indexes added in Prompt 02 where possible; keep queries simple and bounded.
4. **UX behavior**
   - Dashboard is read-only.
   - If no data exists, show onboarding CTA (create key, configure provider/policy, send test request).
   - If health endpoint is unreachable/misconfigured, show a non-blocking warning card (not a crash).

## Security requirements
- Usage/dashboard routes require authenticated session and project membership (RBAC).
- Server-side only for DB aggregation and any health fetch; no secrets exposed to client.
- Do not include raw prompts/responses/PII in metrics responses.
- Validate all query params and enforce project scoping in DB queries.

## Acceptance criteria
- Authenticated user can open a dashboard and see project metrics for a selected time range.
- Metrics match audit events (counts by outcome/total requests/latency averages).
- Recent events section shows metadata-only rows and links to audit explorer.
- Dashboard handles empty state and health-fetch failure gracefully.
- No billing/subscription UI or Stripe code is introduced.

## Checks to run
- `cd web && npm run lint`
- `cd web && npx tsc --noEmit`
- `cd web && npm run test` (add tests for usage aggregation/query param validation)
- `cd web && npm run build`
- `cd /home/ctech/code/gateway/proxy-api && pytest -q`

## How to verify it
1. Run web app and ensure audit events exist (seed or generate via integration flow).
2. Open dashboard/overview page for a project.
3. Switch time range (24h/7d/30d) and confirm metrics change accordingly.
4. Confirm recent events match Audit page entries.
5. Simulate no-data project and confirm empty-state CTA appears.
6. Simulate health endpoint unavailable and confirm dashboard still renders with warning card.
7. Confirm there are no billing settings/pages/endpoints added.
