# Prompt 00 — Cloud Foundation (Next.js control plane, Auth, Orgs/Projects)

## Goal
Create the initial `web/` control-plane app with authentication and an organization/project workspace foundation, so later prompts can add API keys, policies, audit logs, and a simple dashboard on top of a real multi-tenant base.

## What it read
- `AGENTS.md` (project rules / scope / security boundaries)
- `README.md` (product positioning; cloud features are separate from self-hosted core)
- `docker-compose.yml` (existing self-hosted data plane services: `gateway`, `presidio`)
- `proxy-api/app/main.py`, `proxy-api/app/routers/proxy.py`, `proxy-api/app/auth.py` (current gateway auth is static config keys; request metadata includes request IDs/latency/DLP flags)
- `config/gateway.yaml` (self-hosted config shape for keys/providers/DLP)
- `The Vibe Engineering Guide` workflow (plan -> prompt -> approve -> implement)

## Assumptions
- This repo remains the source of truth for the gateway data plane (`proxy-api/`, `presidio/`); this prompt only adds the cloud control plane foundation in `web/`.
- "Login" for v1 means email/password with server-side sessions (Auth.js/NextAuth credentials or equivalent). SSO is out of scope.
- Postgres + Prisma are used for control-plane data. Local dev can run Postgres via Docker (add a dev compose file or document a command) without changing existing `docker-compose.yml` behavior.
- First signed-up user can create an organization and becomes `owner`; invites can be deferred to a later prompt if needed (but schema should support memberships/roles now).
- No billing/subscription work in this prompt.
- No gateway request-path behavior changes in this prompt.

## Files that will change
- Create: `web/` Next.js App Router TypeScript app (scaffold)
- Create: `web/package.json`, `web/tsconfig.json`, `web/next.config.*`, `web/tailwind.config.*`, `web/postcss.config.*`, `web/src/app/*`
- Create: `web/prisma/schema.prisma`, `web/prisma/migrations/*` (initial migration)
- Create: `web/src/lib/db.ts` (Prisma client singleton)
- Create: `web/src/lib/auth.ts` (auth config/helpers), `web/src/lib/rbac.ts` (role checks)
- Create: `web/src/lib/validators/*.ts` (Zod schemas)
- Create: `web/src/app/api/orgs/route.ts`, `web/src/app/api/projects/route.ts`, `web/src/app/api/session/route.ts` (or equivalent)
- Create: `web/src/app/(auth)/login/page.tsx`, `web/src/app/(auth)/signup/page.tsx`
- Create: `web/src/app/(app)/onboarding/page.tsx` or `web/src/app/(app)/overview/page.tsx` (minimal post-login shell)
- Create: `web/.env.example` (control-plane env vars)
- Create: `web/README.md` (local setup/run instructions)
- Create (optional, if needed): `docker-compose.cloud.yml` (Postgres for control plane dev) — do not alter existing `docker-compose.yml`
- Modify: root `.gitignore` only if needed for `web/node_modules`, `web/.next`, `web/.env`

## Implementation requirements
1. **Scaffold `web/` app**
   - Next.js App Router + TypeScript + Tailwind.
   - App structure separates auth pages and authenticated app pages.
   - Add a minimal layout/shell (top bar + nav placeholder) for authenticated area.
2. **Database schema (Prisma/Postgres)**
   - Implement minimum control-plane models: `User`, `Organization`, `Membership`, `Project`.
   - Roles: `owner`, `admin`, `member`, `viewer`.
   - Project environment enum: `dev`, `staging`, `prod`.
   - Constraints: unique user email; unique membership `(org_id, user_id)`; project belongs to org.
   - Add timestamps and UUID/cuid IDs consistently.
3. **Auth**
   - Email/password signup and login.
   - Passwords hashed server-side (bcrypt/argon2); never stored plaintext.
   - Server-side session (Auth.js/JWT or DB session) with secure cookie settings.
   - Protected routes redirect unauthenticated users to `/login`.
   - Sign out action.
4. **Tenant bootstrap flow**
   - After signup, user creates an org (and optionally first project) via onboarding UI.
   - Creator membership is `owner`.
   - Project list/create API is org-scoped and RBAC-checked.
5. **Control-plane API routes (initial)**
   - `GET/POST /api/orgs` (list/create for current user).
   - `GET/POST /api/projects` (scoped by org; create requires owner/admin).
   - `GET /api/session` (current user + memberships/org context for UI).
   - Validate inputs with Zod; return clear JSON errors.
6. **UI pages (minimal but functional)**
   - `/signup`, `/login`.
   - Authenticated onboarding or overview page showing current org/projects and a "Create project" form.
   - Empty/loading/error states.
7. **Dev ergonomics**
   - `web/.env.example` includes `DATABASE_URL`, `AUTH_SECRET/NEXTAUTH_SECRET`, `NEXTAUTH_URL` (as applicable).
   - Document commands to run Prisma migrate/generate and start web app.

## Security requirements
- Never expose password hashes, session secrets, or DB credentials to client code.
- Hash passwords server-side only; use constant-time verification via library.
- Enforce auth on all control-plane `/api/*` routes except auth/signup endpoints.
- Enforce RBAC server-side for org/project mutations (do not trust client role).
- Validate all request bodies with Zod; reject unknown/invalid payloads with 4xx.
- Use HTTP-only secure cookies for sessions in production config.
- Do not log passwords or secrets.

## Acceptance criteria
- A user can sign up, log in, sign out, and access a protected app page.
- A logged-in user can create an org and create a project in that org.
- Unauthorized requests to protected APIs return 401/403 as appropriate.
- Data model supports multi-org memberships and role-based access.
- Existing `proxy-api` and `presidio` services/builds remain unchanged and still run as before.
- No secrets or password hashes appear in UI responses.

## Checks to run
- `cd web && npm run lint` (or project lint script)
- `cd web && npm run typecheck` (add script if missing) or `npx tsc --noEmit`
- `cd web && npm run test` if tests are added
- `cd web && npm run build`
- `cd /home/ctech/code/gateway/proxy-api && pytest -q` (sanity check: no regressions in existing Python tests)

## How to verify it
1. Start Postgres (documented command) and set `web/.env`.
2. Run `cd web && npm install && npx prisma migrate dev && npm run dev`.
3. Open `/signup`, create a user, then confirm redirect to authenticated page.
4. Create an organization and a project; refresh and confirm they persist.
5. Log out and confirm protected pages redirect to `/login`.
6. Call `GET /api/projects` while logged out and confirm 401/403.
7. (Regression) Run `proxy-api` tests and confirm they still pass.
