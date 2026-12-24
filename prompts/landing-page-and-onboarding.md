# Landing page, product explainer, and in-app guidance

## Problem
`https://ladon-cloud.vercel.app/` currently redirects every visitor to `/login`
(`web/src/app/page.tsx`). A first-time visitor sees only a sign-in form and has
no way to understand what Ladon Cloud is, how it works, or what to do after
signing up. The root metadata description is also too narrow ("Hosted control
plane for the Ladon AI Security Gateway") and there is no OpenGraph preview
for shared links.

## Goal
Make the public site self-explanatory for Linkedin/Huawei judges and new users
while keeping the authenticated dashboard unchanged.

## Scope (web/ only; no API/DB/schema changes)
1. **Public landing page at `/`**
   - If signed in, keep redirecting to `/overview`.
   - If not signed in, render a real landing page instead of redirecting to
     `/login`.
   - Sections:
     - Hero: product name + one-line definition (Ladon Cloud is an AI security
       gateway that sits between an app and LLM providers, plus the cloud
       dashboard that controls it). Primary CTAs: "Try it free" -> `/signup`,
       "Sign in" -> `/login`.
     - "How it works" flow: App -> Ladon gateway (auth -> loop/budget ->
       DLP scan -> provider routing) -> LLM provider; metadata-only audit and
       usage to the dashboard. Include a short note that the gateway is the
       runtime enforcement point, not just a dashboard.
     - Feature cards: PII/secret detection and redact/block policy, always-on
       prompt-injection blocking, OpenAI-compatible endpoint + supported
       providers, encrypted provider credentials and one-time gateway keys,
       metadata-only audit explorer/export, usage + budget + loop protection.
     - "Try it in 2 minutes" quickstart steps + a request snippet with
       placeholders only (`gate_live_YOUR_KEY`, `YOUR_GROQ_KEY` never committed).
     - Footer with links to sign in/sign up; note self-hosted data plane vs
       managed cloud.
   - Use the existing dark Tailwind style; no new dependencies.

2. **Public pitch page `/pitch`**
   - A clean, shareable one-page pitch for competition/judges: problem,
     solution, how it works, what exists today (live MVP), security/trust
     design, tech stack, team/status, next steps/roadmap.
   - Link to it from the landing page footer/nav.

3. **Metadata / link previews**
   - Update `web/src/app/layout.tsx` default description and add OpenGraph +
     Twitter metadata for `/` and `/pitch` so Linkedin shares show the pitch.

4. **In-app guidance (small, targeted)**
   - Add a small reusable accessible `HelpTip` component (hover/focus,
     keyboard accessible, no external library).
   - Add tips/wording to the highest-friction fields/screens:
     - Project overview empty state: explain the 3-step setup and link to a
       "How it works" explainer.
     - Providers: what the API key is (upstream provider key) vs gateway key,
       and why the default model matters.
     - Keys: gateway key `gate_live_...` is shown once and used as
       `Authorization: Bearer`.
     - DLP policy: what action / confidence threshold / entities mean, and
       that prompt injection is always blocked.
     - Budget and loop-protection forms: one-line explanations of period and
       window/threshold.
   - Keep copy short; do not hide critical behavior behind hover only.

5. **Docs**
   - Update `README.md` only if the root URL behavior is described; add a short
     landing/pitch note if useful.
   - Do not change auth flows, API contracts, env vars, Prisma schema, or
     gateway behavior.

## Verification
- `cd web; npm test; npm run lint; npm run typecheck; npm run build`
- Unauthenticated `GET /` -> 200 landing page (no redirect to `/login`),
  contains product explanation and `/signup` + `/login` links.
- Authenticated `/` still redirects to `/overview`.
- Unauthenticated `GET /pitch` -> 200.
- `/login` and `/signup` still work; dashboard pages unchanged.
- No secrets or real tokens in copy/tests.
