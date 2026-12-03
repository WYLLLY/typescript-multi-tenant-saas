---
name: saas-verification
description: "Execute and report this repository's actual TypeScript, PostgreSQL, BFF/browser and milestone acceptance checks, preserving RED/GREEN evidence and honest blocked-provider status."
---

# SaaS Verification

Read ../../../docs/progress.md and actual package scripts before running checks; do not invent commands or import a Python project's verification matrix. Establish scope and prior RED evidence. Use the existing project branch and isolated Compose project/context, never stop unrelated containers or change global settings.

Run targeted tests then relevant full regression: typecheck/lint/format, unit/contracts, actual PostgreSQL migrations/grants/RLS/races, builds, and browser journeys through HTTPS Caddy/BFF. Inspect effects in DB and rendered response. A service healthcheck does not verify a user story. Apply the relevant isolation/identity/billing/frontend review skill for its affected boundary.

Capture exact command, exit result, test count, RED cause and GREEN proof. Distinguish application/test/infra failure and PASS/FAIL/BLOCKED/SKIPPED. Do not delete assertions or reduce coverage to get green. Real Stripe provider validation, container scans, restore drills and remote CI are distinct surfaces; local mocks/builds cannot certify them.

Independent read-only review is a completion gate. After confirmed fixes rerun focused and full relevant checks, then update progress. Deliver limitations and reproducible commands. No push, merge, external scan, deployment, global config edits or broad secret discovery is authorized by this verification skill.
