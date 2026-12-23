# Rebrand user-facing Occludra branding to Ladon

Status: **implemented**

## Goal

Rename visible product branding from "Occludra" to "Ladon" before deployment
without changing runtime behavior, APIs, storage identifiers, or integrations.

## Scope

Change only user-facing branding and documentation prose:

- Next.js metadata (titles, templates, descriptions) and visible UI labels on
  auth, overview, and app shell pages.
- Audit CSV export title, with its unit test updated.
- README, web README, deployment runbook title, contributing, security policy,
  SDK README/description, GitHub profile README text, and inline config/schema
  comments.
- Active repository guidance in `AGENTS.md`.

## Preserve

Do not change technical identifiers or external references:

- Response headers `x-occludra-budget*` and `x-occludra-loop*`, and CORS
  exposure lists.
- Redis key prefixes `occludra:budget` / `occludra:loop` and their tests.
- Database names, users, passwords, volumes, and container names in local
  compose/env examples (`occludra_cloud`, `occludra-cloud-postgres`, etc.).
- npm package name `occludra-cloud-web` and lockfile entries.
- External URLs/domains, emails, social handles, GitHub repository paths, and
  badge image URLs containing `occludra`.
- Docker image tag examples (`occludra-gateway`, `occludra-presidio`).
- Historical implementation prompt files under `prompts/`.

## Verification

- `python -m pytest proxy-api/tests -q`
- `cd web && npm run lint && npm run typecheck && npm run test && npm run build`
- Confirm remaining occurrences are only intentionally preserved identifiers,
  URLs, or historical records.
