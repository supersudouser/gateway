# Prompt 05 — Billing and Plans (Post-MVP)

## Status

**Design-only draft.** This is not part of MVP phases 1–7 (phase 7 = deployment
wiring). Do not implement until:

1. `prompts/07-deployment-wiring.md` (or equivalent) is completed and approved, and
2. this prompt is explicitly approved.

On approval, the first implementation step is to move billing from "out of scope"
to "in scope" in `AGENTS.md` and update the omitted list in
`prompts/cloud-mvp-complete.md`, so the project rules stay honest. Until then,
billing remains out of scope per `AGENTS.md` lines 30 and 74.

## Goal

Add organization-level plans and paid subscriptions to Occludra Cloud:

- A database-backed plan catalog with per-org entitlements.
- Stripe-hosted Checkout and Customer Portal for payment and subscription
  management (no card data ever touches this app).
- Webhook-authoritative subscription state (`/api/webhooks/stripe`), with
  signature verification and idempotent processing.
- A billing settings page showing plan, status, renewal date, entitlements, and
  usage, with upgrade/manage actions.
- Enforcement of workspace entitlements (projects, members) and visibility of
  request allowance.

The gateway request-security path (auth → loop → budget → DLP → upstream) is
**unchanged in the base scope**. An optional monthly request-allowance gate in
the data plane is a separate sub-phase (5C) that only ships if explicitly
approved.

## What it read

- `AGENTS.md` (scope, security, data-model rules; billing currently out of scope)
- `prompts/cloud-mvp-complete.md` (providers: Neon, Vercel, Stripe omitted, phases)
- `prompts/04-budget-enforcement.md` (project settings, Redis counters,
  fail-open/fail-closed patterns, audit snapshot)
- `prompts/06-loop-protection.md` (settings/incident patterns, RBAC)
- `web/prisma/schema.prisma` (`User`, `Organization`, `Membership`, `Project`,
  `AuditEvent`, budgets, loop protection)
- `web/src/lib/services/organizations.ts`, `project-access.ts`, `teams.ts`
- `web/src/lib/rbac.ts`, `auth.ts`, `errors.ts`, `api.ts`
- `web/src/app/api/orgs/route.ts`, `projects/route.ts`,
  `projects/[projectId]/budget/route.ts`
- `web/src/app/(app)/overview/page.tsx`, `projects/[projectId]/budget/page.tsx`
- `web/src/components/app/project-tabs.tsx`, `budget-form.tsx`
- `web/.env.example`, `web/README.md`, `docker-compose.cloud.yml`
- `proxy-api/app/routers/proxy.py`, `cloud_auth.py`, `budget.py` (for the
  optional 5C gateway sub-phase)

## Scope decisions (proposed — confirm or overrule)

1. **Billing subject is the organization.** One subscription per organization;
   projects inherit the org plan. `Organization` stays the tenant boundary, so
   existing membership/project scoping is reused. Billing lives at
   `/orgs/:orgId/billing` (org settings), not a global settings page.
2. **Plan catalog lives in Postgres, not in code.** `Plan` rows are seeded from a
   seed script and map to Stripe Price IDs. A plan's entitlements are data, so
   pricing changes do not require a deploy. Unknown plan keys are rejected.
3. **Metered quantity = monthly gateway requests, derived from `audit_events`.**
   Consistent with phase 4/5 reporting; no new usage table in v1. Seats/projects
   are entitlements (counted), not metered quantities.
4. **No usage-based invoicing or overage charges in v1.** Request allowances are
   soft limits: show usage, warn at 80/100%, never auto-charge. Hard gates apply
   only to workspace entitlements (project and member counts).
5. **Stripe-hosted surfaces only.** Checkout for purchase, Customer Portal for
   plan changes/cancellation/payment method/invoices. No custom card form, no
   Stripe.js in the browser, no invoice rendering in this app.
6. **Webhooks are the only source of subscription truth.** A success redirect is
   never treated as proof of payment; entitlement changes happen only after a
   verified, idempotent webhook.
7. **Fallback plan is Free.** Organizations without a Stripe subscription (new or
   pre-existing) resolve to the seeded Free plan. Backfill existing orgs during
   migration/seed.
8. **Billing RBAC:** owner can start Checkout, open the Customer Portal, and
   change plans; owner + admin can read billing; member/viewer get `403`
   (billing routes return `404` for non-members, matching project scoping).
9. **Downgrades never delete data.** If an org exceeds its new limits after a
   downgrade/cancellation, existing projects/members remain; creating more is
   blocked and a banner explains why. Enforcement is creation-time, not deletion.
10. **Billing events are stored separately from request-security audit events.**
    A minimal `billing_events` table records webhook id/type/org/status for
    idempotency and troubleshooting — no request metadata mixed into it.
11. **Deferred Stripe features:** trials, coupons/promo codes, tax automation
    (Stripe Tax), custom dunning, multi-currency, annual billing. Use Stripe
    defaults; add later only if requested.
12. **Optional 5C gateway allowance gate** (not in base scope): a monthly Redis
    counter in the `occludra:plan:` namespace, checked after auth and before loop
    protection, with `x-occludra-plan` headers, `429 plan_limit_exhausted`,
    fail-open on Redis outage, fail-closed on Postgres. Reuses the phase-5 Redis
    client and config cache. Ship only with explicit approval.

## Plan catalog (proposed defaults — placeholders to confirm)

| Plan key | Monthly | Projects | Members | Requests / month | Audit retention |
| --- | --- | --- | --- | --- | --- |
| `free` | $0 | 1 | 2 | 5,000 | 7 days |
| `pro` | $49 | 10 | 10 | 100,000 | 30 days |
| `scale` | $199 | 50 | 50 | 1,000,000 | 90 days |
| `enterprise` | custom | custom | custom | custom | custom |

- USD, monthly, exclusive of tax; Stripe Price IDs live in `Plan.stripePriceId`.
- `enterprise` is not self-serve: `isPublic=false`, no Stripe price; sales-led
  and set manually (seed/admin, no billing UI purchase path).
- Features JSON can gate budgets/loop/providers later; v1 includes all security
  features on every plan (they are core product, not upsells).
- Placeholder numbers are for wiring and copy; confirm before implementation.

## Data model

### Prisma (`web/prisma/schema.prisma`)

```prisma
enum PlanTier {
  free
  pro
  scale
  enterprise
}

enum SubscriptionStatus {
  incomplete
  incomplete_expired
  trialing
  active
  past_due
  canceled
  unpaid
  paused
}

model Plan {
  id                      String         @id @default(cuid())
  key                     String         @unique
  name                    String
  tier                    PlanTier
  description             String?
  stripePriceId           String?        @unique @map("stripe_price_id")
  monthlyRequestAllowance Int?           @map("monthly_request_allowance")
  maxProjects             Int?           @map("max_projects")
  maxMembers              Int?           @map("max_members")
  auditRetentionDays      Int?           @map("audit_retention_days")
  featuresJson            Json           @default("[]") @map("features_json")
  isPublic                Boolean        @default(true) @map("is_public")
  sortOrder               Int            @default(0) @map("sort_order")
  createdAt               DateTime       @default(now()) @map("created_at")
  updatedAt               DateTime       @updatedAt @map("updated_at")
  subscriptions           Subscription[]

  @@map("plans")
}

model Subscription {
  id                     String             @id @default(cuid())
  orgId                  String             @unique @map("org_id")
  planId                 String             @map("plan_id")
  stripeCustomerId       String?            @unique @map("stripe_customer_id")
  stripeSubscriptionId   String?            @unique @map("stripe_subscription_id")
  status                 SubscriptionStatus @default(incomplete)
  currentPeriodStart     DateTime?          @map("current_period_start")
  currentPeriodEnd       DateTime?          @map("current_period_end")
  cancelAtPeriodEnd      Boolean            @default(false) @map("cancel_at_period_end")
  lastEventCreatedAt     DateTime?          @map("last_event_created_at")
  createdAt              DateTime           @default(now()) @map("created_at")
  updatedAt              DateTime           @updatedAt @map("updated_at")

  organization Organization @relation(fields: [orgId], references: [id], onDelete: Cascade)
  plan         Plan         @relation(fields: [planId], references: [id])

  @@index([status])
  @@map("subscriptions")
}

enum BillingEventStatus {
  processing
  processed
  ignored
  failed
}

model BillingEvent {
  id             String             @id @default(cuid())
  stripeEventId  String             @unique @map("stripe_event_id")
  type           String
  orgId          String?            @map("org_id")
  status         BillingEventStatus @default(processing)
  errorCode      String?            @map("error_code")
  createdAt      DateTime           @default(now()) @map("created_at")
  processedAt    DateTime?          @map("processed_at")

  @@index([orgId])
  @@index([type])
  @@map("billing_events")
}
```

Add to `Organization`: `subscription Subscription?`.

Notes:

- No card data, billing address, tax ID, or invoice contents are stored here.
  Stripe holds those; this schema stores IDs, statuses, periods, and metadata.
- `lastEventCreatedAt` makes out-of-order webhook delivery safe: ignore an event
  whose `created` timestamp is older than the last applied update.
- `BillingEvent` stores no raw webhook payload (avoids PII and payload drift).

### Seed and backfill

- `web/prisma/seed.ts` (or an idempotent seed script wired to `prisma db seed`)
  upserts the four plans by `key`, reading Stripe Price IDs from env
  (`STRIPE_PRICE_FREE`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_SCALE`; free/enterprise
  may be null).
- Migration/backfill: every existing organization gets a `Subscription` row
  pointing at `free` with `status=active`, `stripeCustomerId=null`,
  `stripeSubscriptionId=null`. New orgs get the same row in
  `createOrganizationForUser` inside the existing transaction.
- Re-running the seed must be safe (upsert by `key`, no duplicate org rows).

## Entitlements

`web/src/lib/plans.ts` (pure, unit-tested):

```ts
export type Entitlements = {
  planKey: string;
  monthlyRequestAllowance: number | null;
  maxProjects: number | null;
  maxMembers: number | null;
  auditRetentionDays: number | null;
  features: string[];
};

export function resolveEntitlements(plan: Plan): Entitlements;
export function isEntitledForProjectCount(ent: Entitlements, count: number): boolean;
export function isEntitledForMemberCount(ent: Entitlements, count: number): boolean;
export function usagePercent(used: number, limit: number | null): number | null;
```

Status rules (recommended):

- `trialing`, `active`, `past_due` → plan entitlements honored. `past_due` keeps
  the plan during Stripe's retry window so a transient card failure does not lock
  a workspace out; billing UI shows a payment warning.
- `canceled` → Free, unless `currentPeriodEnd` is still in the future (a
  cancel-at-period-end keeps the paid plan until the paid period ends).
- `unpaid`, `incomplete`, `incomplete_expired`, `paused` → Free.
- No subscription row → Free.
- `enterprise` → entitlements come from the plan row; no Stripe purchase flow.

Enforcement points (base scope):

- `POST /api/projects` → reject with `403 plan_limit_reached` when
  `projectCount >= maxProjects` (message includes the plan name and limit).
- Membership creation (currently only org creation) → same check for
  `maxMembers`. Member invites do not exist yet; keep the helper ready and apply
  it when invite/accept lands.
- Project/member creation is the only hard gate in v1. Nothing is deleted on
  downgrade.

Usage for billing display:

- Monthly requests = count of `audit_events` for the org's projects in the
  current UTC calendar month (all outcomes; same "every gateway request counts"
  semantics as budgets).
- Projects/members = current counts.
- No usage table, no cron. If 5C ships, Redis becomes the enforcement counter and
  Postgres/audit remains the display source, exactly like budgets.

## Stripe integration

### Client

- Server-only `stripe` Node SDK, instantiated in `web/src/lib/stripe.ts` with
  `STRIPE_SECRET_KEY`, `apiVersion` pinned, `maxNetworkRetries: 1`.
- Never import Stripe into a client component; no `NEXT_PUBLIC_STRIPE_*`.

### Checkout (purchase / upgrade)

`POST /api/orgs/:orgId/billing/checkout` — owner only.

Request: `{ "planKey": "pro" }` (Zod strict; no price IDs or amounts accepted).

Server:

1. Resolve org membership (owner) and the plan row by `key`; require
   `isPublic=true` and a non-null `stripePriceId`.
2. Reject when the org already has an active paid subscription (`409`, use the
   portal to change plans). Free → paid is the only Checkout path in v1.
3. Reuse `subscription.stripeCustomerId` or create a Stripe customer with
   `metadata.orgId` (and no email unless the session user's email is appropriate;
   prefer `customer_email` from the session).
4. Create a Checkout Session: `mode=subscription`, single line item with the
   plan's price ID, `client_reference_id=orgId`, `metadata.orgId`,
   `subscription_data.metadata.orgId`, `success_url`/`cancel_url` built from
   `AUTH_URL` + `/orgs/:orgId/billing?checkout=success|cancelled`.
5. Persist the Stripe customer ID on the subscription row **before** redirecting
   (idempotent, no plan change yet).
6. Return `{ url }`; the client redirects with `window.location.assign(url)`.

### Customer Portal (manage / cancel / payment method / invoices)

`POST /api/orgs/:orgId/billing/portal` — owner only.

- Require an existing `stripeCustomerId`; otherwise `409` with a "start a
  subscription first" message.
- Create a Billing Portal session with `return_url` =
  `/orgs/:orgId/billing`; return `{ url }`.
- Portal configuration (allowed plan changes, cancellation, invoice history) is
  managed in the Stripe dashboard, not hardcoded here.

### Webhook (`POST /api/webhooks/stripe`)

- `export const runtime = "nodejs"`; no session auth; verified by signature only.
- Read the **raw** body (`await request.text()`), verify with
  `stripe.webhooks.constructEvent(rawBody, signature, STRIPE_WEBHOOK_SECRET)`
  and the default timestamp tolerance. Invalid/missing signature → `400` and no
  DB write; log event type only, never the payload.
- Idempotency: insert `BillingEvent` by unique `stripeEventId`; on duplicate
  return `200` immediately. Process known events; unknown types are stored as
  `ignored` and return `200` (Stripe must not retry forever on irrelevant types).
- Resolve the org from `metadata.orgId` / `client_reference_id`, then verify the
  subscription/price belongs to that org's records. Never trust an org id sent
  outside the signed event.
- Ignore events older than `subscription.lastEventCreatedAt`
  (`ignored` + `200`) to make out-of-order delivery safe.
- On processing errors: mark `failed` with an `errorCode`, return `500` so
  Stripe retries; the handler must be safe to replay.

Events to handle:

| Event | Action |
| --- | --- |
| `checkout.session.completed` | Link `stripeCustomerId`/`stripeSubscriptionId`; fetch the subscription; upsert plan/status/periods |
| `customer.subscription.created` | Upsert subscription state from the Stripe object |
| `customer.subscription.updated` | Update plan/status/periods/`cancelAtPeriodEnd` (handles upgrades, downgrades, cancel-at-period-end, pauses) |
| `customer.subscription.deleted` | Set `canceled`, resolve to Free at/after period end |
| `invoice.paid` | Optional: record `status` refresh only; no invoice storage |
| `invoice.payment_failed` | Mark `past_due` (or rely on `subscription.updated`); show billing warning |

Mapping Stripe price → plan: look up `Plan.stripePriceId`; unknown price → keep
the current plan, mark `failed` with `unknown_price`, return `500` so it is
visible and retried after a seed/config fix.

## API contracts

| Route | Access | Purpose |
| --- | --- | --- |
| `GET /api/orgs/:orgId/billing` | owner/admin | Plan, status, periods, entitlements, counts, monthly request usage, `hasCustomer` |
| `POST /api/orgs/:orgId/billing/checkout` | owner | Create Checkout Session → `{ url }` |
| `POST /api/orgs/:orgId/billing/portal` | owner | Create Portal session → `{ url }` |
| `POST /api/webhooks/stripe` | Stripe signature | Subscription lifecycle |

Rules:

- All billing reads/mutations require an authenticated session and org
  membership; non-members get `404` (no existence leak), insufficient role `403`.
- `Cache-Control: no-store` on billing reads.
- Responses expose plan key/name/status/period/limits/usage and booleans — never
  Stripe secret keys, webhook secrets, or raw webhook payloads. Stripe object IDs
  may be omitted; `hasCustomer` is enough for the UI.
- Mutations accept strict Zod bodies; checkout accepts only `planKey`.
- Rate-limit checkout/portal attempts per user+org (e.g. 5/minute) using a small
  in-process limiter consistent with existing app patterns; never a hard
  dependency.

## UI

- New org settings route `/orgs/:orgId/billing` (server component + small client
  actions), linked from the org header/overview org card. Owner/admin only;
  others get `notFound()`.
- Sections:
  - **Current plan** card: plan name, status badge (`Active`, `Trialing`,
    `Past due`, `Canceled`, `Free`), renewal/cancel date, `cancelAtPeriodEnd`
    note, payment-warning banner for `past_due`/`unpaid`.
  - **Usage**: monthly requests vs allowance (progress bar + 80/100% warning,
    "soft limit — never auto-charged" copy), projects vs limit, members vs
    limit, audit retention.
  - **Plans**: public plan cards (Free/Pro/Scale) with limits, current-plan
    marker, and one action: `Upgrade` (checkout) for paid plans, `Manage billing`
    (portal) for the active paid plan, `Contact us` for enterprise.
  - **Invoices / payment method**: buttons that open the Customer Portal; no
    inline card forms or invoice tables.
  - Empty/loading/error states; `checkout=success|cancelled` query handling with
    a "provisioning may take a few seconds" note (webhook is async).
- Downgrade/limit banner on `/overview` and project creation forms when a limit
  is reached, with a link to billing.
- No billing UI for member/viewer; no prices or plan data fetched client-side
  from Stripe.

## Files that will change

**Create**

- `web/src/lib/plans.ts`, `web/src/lib/plans.test.ts`
- `web/src/lib/stripe.ts` (server-only client + env guards)
- `web/src/lib/validators/billing.ts`
- `web/src/lib/services/billing.ts` (entitlements, usage, checkout/portal)
- `web/src/lib/services/stripe-webhooks.ts` (event routing/upserts)
- `web/src/app/api/orgs/[orgId]/billing/route.ts`
- `web/src/app/api/orgs/[orgId]/billing/checkout/route.ts`
- `web/src/app/api/orgs/[orgId]/billing/portal/route.ts`
- `web/src/app/api/webhooks/stripe/route.ts`
- `web/src/app/(app)/orgs/[orgId]/billing/page.tsx` (+ `loading.tsx`)
- `web/src/components/billing/plan-cards.tsx`,
  `web/src/components/billing/entitlement-usage.tsx`,
  `web/src/components/billing/billing-actions.tsx`
- `web/prisma/seed.ts`
- `web/prisma/migrations/<timestamp>_add_billing_and_plans/migration.sql`

**Modify**

- `web/prisma/schema.prisma` (models/enums/relations)
- `web/src/lib/services/organizations.ts` (Free subscription on org creation)
- `web/src/app/api/projects/route.ts` (project entitlement check)
- `web/src/app/(app)/overview/page.tsx` (billing link, limit banner)
- `web/src/app/(app)/layout.tsx` (org billing navigation entry)
- `web/src/lib/errors.ts` if a typed `PlanLimitError` is useful
- `web/.env.example`, `web/README.md` (Stripe env, routes, data model, test mode)
- `AGENTS.md`, `prompts/cloud-mvp-complete.md` (scope change on approval)

**Optional 5C only**

- `proxy-api/app/plan_limits.py`, `proxy-api/app/cloud_runtime.py`,
  `proxy-api/app/routers/proxy.py`, `proxy-api/tests/test_plan_limits.py`

## Security requirements

- No card data, CVC, bank details, tax IDs, or billing addresses in this app or
  DB; Stripe-hosted Checkout/Portal only (PCI SAQ-A posture).
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and price IDs are server-only;
  never `NEXT_PUBLIC_*`. `.env.example` uses placeholders only.
- Verify every webhook signature against the raw body; reject invalid/missing
  signatures with `400` before any DB access. Enforce the SDK's replay tolerance.
- Idempotency by `stripe_event_id` and monotonic `lastEventCreatedAt`; handlers
  must be replay-safe and never double-apply a plan change.
- Plan/price is always resolved server-side from the DB; never accept amounts,
  price IDs, or entitlement overrides from the client.
- Never grant entitlements from `success_url`, query params, or client state.
- Enforce RBAC on every billing route; owner-only mutations, owner/admin reads.
- Validate org ids and plan keys (Zod) and keep non-member responses `404`.
- Do not log webhook payloads, customer emails, card metadata, or secrets; log
  event id/type/org id/status only.
- Rate-limit checkout/portal; keep auth/session cookie settings unchanged.
- If 5C ships: fail open on Redis outage with `x-occludra-plan: unavailable`,
  fail closed (`503`) on Postgres/auth outage, and never bypass loop/budget/DLP
  ordering or prompt-injection blocking.

## Out of scope

- Usage-based metering/overage invoices, per-seat proration logic, prepaid
  credits, coupons/trials, tax automation, multi-currency, annual plans.
- Custom invoice PDFs, receipts, tax documents, refunds, dunning emails.
- SSO, SIEM, RBAC UI/permission matrix (still omitted).
- Gateway plan enforcement (5C) unless separately approved.
- Data deletion or automatic downgrade of existing resources.

## Implementation phases

**5A — Catalog, entitlements, billing read UI (no Stripe yet)**

- Schema/migration, plan seed, Free subscription backfill, entitlement helpers.
- `GET /api/orgs/:orgId/billing`, org billing page, usage meters, limit banners.
- Checks: unit tests, lint/typecheck/test/build, existing orgs resolve to Free.

**5B — Stripe Checkout, Portal, webhooks**

- Stripe client/env guards, checkout/portal routes, webhook handler + event log,
  plan/status updates, UI actions, docs.
- Checks: mocked Stripe unit tests, signature/idempotency/out-of-order tests,
  Stripe CLI test-mode E2E, RBAC/cross-tenant tests.

**5C — Optional gateway request allowance (approval required)**

- Redis monthly counter, `x-occludra-plan` headers, `429 plan_limit_exhausted`,
  fail-open/fail-closed behavior, audit snapshot (if an outcome is added).
- Checks: Python + TS vectors, outage tests, self-hosted regression.

## Acceptance criteria

- A new organization resolves to Free with its entitlements and a billing page
  that renders for owner/admin only; member/viewer receive `403` from APIs and
  `404` from the page (non-members).
- Existing organizations are backfilled to Free exactly once; seeding is
  idempotent.
- Owner can start Checkout for Pro, complete a test-mode payment, and see the org
  move to Pro **only after** the webhook is processed; a cancelled Checkout
  changes nothing.
- Customer Portal opens for an org with a Stripe customer and can cancel/change
  plan; state converges via webhooks.
- Duplicate webhook delivery does not double-apply; a stale event is ignored; an
  invalid signature returns `400`; unknown event types return `200` and are
  recorded as `ignored`.
- `past_due` keeps entitlements with a visible warning; cancellation at period end
  keeps the plan until the period ends, then falls back to Free.
- Creating a project beyond `maxProjects` returns `403 plan_limit_reached` and the
  UI shows an upgrade banner; existing projects are never deleted on downgrade.
- Monthly request usage matches `audit_events` counts for the current UTC month;
  the UI warns at 80/100% and never auto-charges.
- No Stripe secret, webhook payload, card data, or customer PII appears in
  responses, logs, or the database.
- Self-hosted gateway behavior is untouched (no data-plane changes in 5A/5B).

## Checks to run

```bash
cd web && npm run lint
cd web && npm run typecheck
cd web && npm run test
cd web && npm run build
cd /home/ctech/code/gateway && python3 -m pytest -q proxy-api/tests
```

New tests:

- TS: entitlement resolution and status transitions; usage month window; validator
  bounds (plan key, org id); RBAC matrix; billing service checkout/portal guards
  with a mocked Stripe client; webhook routing for the six events; signature
  failure; idempotency; out-of-order events; unknown price handling.
- 5C (if approved): monthly bucket/TTL vectors shared with TS, Redis outage
  fail-open, Postgres outage `503`, flag-off regression.

## How to verify (Stripe test mode)

1. Set `STRIPE_SECRET_KEY=sk_test_…`, `STRIPE_WEBHOOK_SECRET=whsec_…` (from the
   CLI), and `STRIPE_PRICE_PRO`/`STRIPE_PRICE_SCALE` in `web/.env`; run the seed
   and `npx prisma migrate dev`.
2. `stripe listen --forward-to localhost:3000/api/webhooks/stripe` and keep it
   running.
3. `npm run dev`; log in as an org owner → `/orgs/<id>/billing` → confirm Free
   plan and usage meters.
4. Upgrade to Pro → Stripe Checkout → pay with `4242 4242 4242 4242` → return to
   the app → confirm the webhook flips the org to Pro and entitlements update.
5. Open the Customer Portal → change plan/cancel → confirm the app converges and
   `past_due`/`canceled` copy appears as expected.
6. Re-send a webhook event from the Stripe dashboard → confirm it is ignored as a
   duplicate; send a bad signature with `curl` → `400`.
7. Create projects until the limit → `403 plan_limit_reached` + banner; existing
   projects remain after a downgrade.
8. Confirm logs/DB contain no payloads, secrets, card data, or customer PII.
9. If 5C ships: exhaust the monthly allowance → `429 plan_limit_exhausted` with
   headers; stop Redis → `x-occludra-plan: unavailable` and traffic continues;
   stop Postgres → `503`.

## Open questions

1. Plan catalog and prices: are the placeholder Free/Pro/Scale numbers above
   acceptable, or do you have target limits/prices?
2. Metered dimension: monthly requests only (recommended), or also seats/projects
   as billable quantities?
3. Allowance enforcement: soft warn (recommended) or hard block at the monthly
   allowance?
4. Trials/coupons/tax: keep all deferred (recommended), or include any in v1?
5. Gateway enforcement: ship 5C in the same effort, or keep the data plane
   untouched and enforce only workspace entitlements first?
6. Billing location: org settings `/orgs/:orgId/billing` (recommended) or a
   global `/settings/billing` that lists orgs?
