# Fix retired Groq default model (`llama-3.3-70b-versatile`)

## Problem
Groq shut down `llama-3.3-70b-versatile` for free/developer tiers on 2026-08-16.
Cloud gateway requests with the repo default model fail upstream with HTTP 404
`model_not_found`, which the proxy surfaces as `502 upstream_error`.

Recommended replacement from Groq's deprecation page: `openai/gpt-oss-120b`.

## Changes (scoped)
- `config/providers.json`: set `providers.groq.default_model` to `openai/gpt-oss-120b`.
- `proxy-api/app/config.py`: set `Settings.default_model` to `openai/gpt-oss-120b`.
- `web/src/lib/providers.ts`: set Groq `defaultModel` to `openai/gpt-oss-120b`.
- Update user-facing examples/docs that still show `llama-3.3-70b-versatile`:
  `README.md`, `docs/deployment.md`, `.github/profile/README.md`,
  `web/src/components/app/loop-protection-form.tsx` placeholder.
- Leave provider ids, API contracts, DB schema/migrations, env var names, and
  self-hosted behavior unchanged.
- Do not add a data migration; existing project credentials keep their stored
  `default_model` until updated in the dashboard.

## Verification
- Run Python tests, web tests, web lint, web typecheck, web build.
- Confirm no remaining code default references `llama-3.3-70b-versatile`.
- After push, verify Railway gateway redeploy `/health` 200 and Vercel redeploy READY.
