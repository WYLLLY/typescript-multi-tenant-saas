# Local implementation progress and evidence

Authorization: local M0–M7 only; no push, merge or deployment.
Branch: `feature/project-setup`; initial commit `074a05a` preserved.
All examples and test identities are synthetic. Status is evidence-based.

| Milestone | Status             | Evidence / dependency                                                                                                                                      |
| --------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M0        | PASS — documentary | BFF and M0 independent APPROVE; seven skills PASS pre-install; 14 files copied with SHA-256 integrity PASS; reference plan/AGENTS recorded                 |
| M1        | PASS — local       | Independent final APPROVE;31 PG integration/38 BFF unit/3 HTTPS browser PASS after fixes; typecheck/lint/format/API+web build PASS; remote CI not executed |
| M2        | NOT STARTED        | Depends M1                                                                                                                                                 |
| M3        | NOT STARTED        | Depends M2                                                                                                                                                 |
| M4        | NOT STARTED        | Depends M3                                                                                                                                                 |
| M5        | NOT STARTED        | Depends work foundations; real Stripe TEST access not requested/read; not verified                                                                         |
| M6        | NOT STARTED        | Depends relevant feature paths; may progress independently of provider access                                                                              |
| M7        | NOT STARTED        | Final completion requires all mandatory gates                                                                                                              |

## Baseline — 2026-12-03

- Git status: clean `feature/project-setup`, only initial README, origin preserved.
- Node24.22.3, pnpm11.25.0, Docker29.5.2 accessible with explicit context
  `colima-apiqa`; no global Docker context change. Existing containers untouched.
- Registry inspection: Next16.5.0, Prisma7.10.1, Nest11.2.12, Playwright1.65.2.
- Design review initially BLOCKed IP propagation and identity navigation caches;
  revised specification was independently APPROVEd before any code was written.
- Tests executed: none. M0 is documentary only, never runtime approval.

## Evidence format

For each implementation increment append: acceptance case; exact RED command,
test name and missing-behavior failure; GREEN command/result; refactor; full
relevant regression result; review findings/resolution; any FAIL/SKIPPED/BLOCKED
with reason and follow-up. Never replace historical RED evidence with invented
output or treat infrastructure setup errors as a test of missing behavior.

## M1 — RED evidence (before protection implementation)

- Environment setup: dependencies first failed on unapproved optional builds,
  then ESLint10 peers inherited from unused eslint-config-next. These are NOT
  RED. Scarf telemetry explicitly disabled; Prisma build explicitly allowed;
  unused Next ESLint config replaced by compatible React Hooks plugin.
- Native modules failed under the app-bundled hardened Node (different TeamID).
  Existing standalone runtime Node24.22.3 loads them; use that binary per command,
  without altering global config. This is NOT a product failure or RED.
- Actual RED: `pnpm test:integration` against isolated PG18 after foundation
  migration, before RLS migration: **6 failed / 4 passed**, exit1. Active Alpha
  query returned Alpha+Beta; no-context/forged-context returned2rows; crossed
  insert succeeded; update/delete crossed boundary; reused no-context leaked.
  Composite FK, non-owner/DDL privilege, audit append-only and worker-denial
  checks already passed. Tests use random synthetic fixtures, cleaned by owner.
- BFF author actual RED: standalone Node `node_modules/vitest/vitest.mjs run
tests/unit/bff.test.ts -t 'forwards a permitted API read'`: **1failed**, expected
  200 received404 from executable deny-all baseline. Other38-case suite filters
  were not counted as passes. Author captured before GREEN implementation.
- PostgreSQL RLS GREEN: all10 isolation tests passed after policy migration.
- Prisma UoW additional RED: focused two tests failed before implementation;
  same-connection context returned[] instead of own project; forged membership
  executed callback instead of404. These observed failures preceded its context,
  organization locking and post-lock membership checks.
- API boundary/readiness RED: two tests failed200instead401/503 before BFF
  middleware and catalog checks; then all16 integration tests PASS. Full BFF
  38tests PASS; TypeScript API/web PASS; API build and lint PASS.
- Actual entry curl: HTTPS Caddy -> Next -> Nest readiness200 with PG18 security
  checks, local self-signed fixture certificate (no global trust-store change).
  Previous tsx tsconfig startup failure corrected before claiming this boundary.
- Tooling: Next's automatic generated app-local agent instructions were inspected
  and disabled via documented agentRules/agentUpgrade options to preserve project
  instructions; only generated task-owned file removed. No global setting changed.
- Browser GREEN: `pnpm test:e2e` **3passed** against actual HTTPS Caddy/BFF/Nest,
  including forbidden route/method/origin, streaming body bound and direct API
  refusal. Local screenshot `.local/m1-foundation.png` is ignored, not published.
- Full checks before review: unit38PASS, integration16PASS, typecheckPASS,
  lintPASS, APIbuildPASS, webbuildPASS (BFF author), formattingPASS. Skills formatted
  with trusted formatter and source copy identically; all14file SHA-256 matches
  and seven YAML manifests PASS (Ruby). No official Python-validator claim.
- CI definition added locally with verified official action SHAs/read-only token;
  no remote run, push or deployment performed. Production/all-container profile,
  provider verification and release hardening remain future milestones.
- Additional readiness RED observed: revoking Membership SELECT still returned200
  instead503. GREEN checks each privilege individually (PostgreSQL ACL lists mean
  ANY privilege, not ALL) plus twelve tenant policy entries. Organization INSERT/
  DELETE removed from runtime: bootstrap helper owns creation, no deletion V1.
- Independent M1 review: BLOCK on helper ACL/owner readiness and missing helper/
  malformed-context/wrapper-pool proofs. Regression RED reproduced: three helper
  prerequisites returned200instead503, malformed 36hyphens threw invalidUUID.
  Fixes check security-definer ACLs/NOLOGIN/BYPASS owners and their table/column
  privileges, and strict context UUID shape. Added actual-PG helper/bootstrap,
  directory/invite, ownerFK, publicEXEC/SETROLE and same-Prisma-backend tests.
- Targeted re-review requested runtime context_org/context_user EXECUTE and schema
  USAGE. New RED reproduced200instead503 on context_org EXECUTE revocation;
  explicit prerequisites added. Runtime API also receives filtered env (auth/
  tenant only, no migrator/worker credentials), without auto-loading .env itself.
