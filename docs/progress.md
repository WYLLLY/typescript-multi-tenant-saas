# Local implementation progress and evidence

Current delivery authorization: M7 ONLY, local release gate; no push, PR, merge, publication or deployment.
Current branch: `codex/m7-local-release-hardening`; initial `feature/project-setup` and
commit `074a05a` preserved. Historical milestone authorizations remain below.
All examples and test identities are synthetic. Status is evidence-based.

| Milestone | Status             | Evidence / dependency                                                                                                                                      |
| --------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M0        | PASS — documentary | BFF and M0 independent APPROVE; seven skills PASS pre-install; 14 files copied with SHA-256 integrity PASS; reference plan/AGENTS recorded                 |
| M1        | PASS — local       | Independent final APPROVE;31 PG integration/38 BFF unit/3 HTTPS browser PASS after fixes; typecheck/lint/format/API+web build PASS; remote CI not executed |
| M2        | PASS — local       | Independent APPROVE; final 48unit/59PG/14browser PASS on built local runtimes, Mailpit real, build/typecheck/lint/format PASS                              |
| M3        | PASS — local       | Independent APPROVE; final 51unit/81PG/24browser PASS on built local API/worker/Next; four-role Mailpit journey; build/typecheck/lint/format/secrets PASS  |
| M4        | PASS — local       | Independent APPROVE;59unit/contract,102PG,42Chromium PASS on isolated production snapshot; source hashes match; no M5 or remote action                     |
| M5        | PASS — simulation  | Independent exact-SHA APPROVE;72unit/137PG/59Chromium, isolated build/hash/secret checks PASS; real provider NOT RUN                                       |
| M6        | PASS — local       | Independent exact-SHA APPROVE;81unit/150PG/81Chromium, isolated build/hash/secrets PASS; no external provider or M7                                        |
| M7        | PASS — local       | Exact-C APPROVE;162unit/156PG/81native+81container; restart/restore/images PASS;2 scoped Caddy exceptions; remote/provider NOT RUN                         |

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

## M2 — evidence and quota-resume checkpoint

- Resumed after author subagents stopped on usage quota; commit d54d043 and all
  local M2 files preserved. Nothing pushed, merged or deployed. M2 not complete.
- Backend author observed RED GET /me with actual seeded PG session:200expected,
  404received. Subsequent reported GREEN expanded to14HTTP-PG+5unit tests. Stale
  cookie recovery had its own RED csrfGET200expected/401received, then GREEN.
  These author reports will be replayed by parent in the full regression.
- Frontend author observed RED missing Sign in heading at /login through actual
  Caddy HTTPS before UI creation. Shell test file has six cases; final GREEN and
  full real-provider-free browser journey still pending after the quota stop.
- Parent crypto RED: three failures/one pass before AES-GCM job implementation;
  GREEN four unit tests. Ciphertext authenticates, nonces differ, no plaintext
  fallback or payload in errors.
- Parent worker RED: claims-once expectedtrue receivedfalse from executable
  baseline. GREEN five actual-PG tests: durable claim/send outside DB transaction,
  concurrent SKIPLOCKED, bounded retry/failure with error redaction, expired link
  suppressed and stale worker fenced after another claim. SMTP is injected in
  these tests; actual Mailpit delivery remains a separate required verification.
- Parent tenant-session RED: revoked principal still ran callback; runtime could
  read global identity columns (LIMIT0 only, no secret rows read/output). GREEN
  after fixed lock_session security-definer helper, User->Session locks in same
  tenant tx and revoked global User/Session SELECT. Three tests plus nine health
  tests PASS after migration0006. Runtime gets no identity UPDATE privilege.
- API contract follow-up RED after resume: logout-all200expected/404received and
  validation422expected/400received. Author correcting routes/DTO status without
  weakening negative tests. Business-invalid one-time tokens remain400.
- Contract GREEN: logout-all route and422validation aligned; root replay observed
  102unit/integration PASS before last saturation/race additions (not guessed).
- Real Mailpit journey observed **1PASS4.9s**: browserHTTPS/BFF/API/PG/encrypted
  outbox/SMTP worker, explicit verify, secure cookie flags,2browser sessions,
  reset delivery,old cookie401,old password refusal,new password login,logout-all.
- Independent review BLOCKed an orphaned dummy-hash promise under Argon saturation.
  Child-process RED observed1unhandled rejection; corrected existing-user path
  avoids dummy and unknown-user path always awaits it. Six identity unit tests
  PASS, including429cap and zero orphaned rejections after saturation.
- Review-required concurrency proofs added without changing already-correct lock
  mechanisms: observed PostgreSQL wait states/barriers, two resets[200,400] with
  exactlyoneversionincrement; queued logout-all/revoke[200,401]0actives; tenant
  principal blocked on User then revoked=>401; touch blocked behind revocation
  cannot change lastSeen/idle or restore session. Author full59PG/48unitPASS.
- Frontend race was reproduced (11PASS1FAIL) and fixed without weakening cases:
  await query cancellation before revalidation and Login hydration rechecks /me
  to recover an auth event missed while scripts load. Final9UI+3foundation12PASS,
  transport38PASS,axe/keyboard/360px PASS; UI auth responses are explicitly mocked.
- Independent M2 targeted review APPROVE after these fixes, conditional on final
  full regression/build. Actual built-runtime browser replay is being prepared;
  no whole-platform completion or remote-provider validation claimed.
- Final parent replay: **48unitPASS,59PGintegrationPASS,14browserPASS**. All14
  browser cases ran on built API/worker/Next standalone behind HTTPS Caddy,
  including actual Mailpit and forged network-header rejection. API/web/worker
  build, TypeScript,lint,format PASS. Seven prerequisite/table/helper policy
  migrations not implied: currently six applied migrations, all recorded.
- M2 independent APPROVE and final regression recorded in docs/reviews/m2-review.md.
  No remote action. Compiled local launch is `pnpm build` then `pnpm start`;
  runtime environments remain filtered, Mailpit-only worker, no copied envfiles.

## M3 — delivered locally

- Resume boundary: user now authorizes M3 ONLY through an immutable local commit,
  then stop. M4 must not start; coordinator owns publication/main verification.
  Existing M0–M2 acceptance is preserved. No push, PR, merge or deployment here.
- Interruption checkpoint: real-browser author and independent reviewer hit
  usage limits during this M3-only resumption. Reviewer had requested explicit
  invitation-expiry-during-lock-wait coverage and Prisma assignee RESTRICT;
  both are now addressed, focused real-PG expiry test PASS, Prisma validate/
  generate PASS. Final independent verdict is still REQUIRED, not implied.
  Full real-network/browser replay and production build/regression remain open.
- Interruption recovered: independent reviewer and backend author resumed after
  quota reset. Reviewer BLOCKed direct Prisma SQL in OrganizationsService, an
  architectural deviation from the accepted service/repository boundary.
  Behavior-preserving repository extraction is in progress before final gate.
- Root replay before that refactor: `pnpm build` PASS (API/worker/Next standalone),
  `pnpm test:integration` 80 PASS/7files. New actual browser journey
  `pnpm exec playwright test tests/e2e/organizations-real.spec.ts` PASS (5.2s)
  against those compiled runtimes through Caddy, with four real identities and
  no route mocks: organization/team creation, encrypted-outbox Mailpit invitation,
  explicit acceptance, member/viewer 403, admin privilege limits, email redaction,
  foreign/nested IDs404, per-tab Alpha/Beta switching, Free quota, team archive,
  explicit password reauth and ownership transfer with old-owner authority loss.
  First attempt correctly failed REAUTH_REQUIRED because the new test omitted
  that prerequisite; the test now proves the403 then uses the real Account form.
  No production guard was weakened, and this fixture issue is not a TDD RED.
- Review clarifications added to the reference plan and PG acceptance: team
  names/lifecycle/ID+displayName roster are organization directory metadata;
  they expose no email/work content or aggregates. Future work content stays
  team-scoped. Removing access remains a structural exception on archived teams,
  with unassignment/version/audit; additions and ordinary edits stay forbidden.
- UI author replay: nine organization UI contract cases PASS (7.8s), with
  explicitly mocked API organization responses; selectors match the actual
  error message rather than Next's empty route announcer. API-real journey and
  built-runtime final regression remain required. Root typecheck/lint PASS and
  51 unit tests PASS before independent-review follow-ups.

- Checkpoint M2: local commit f9cdd28; no push, merge or deployment.
- Backend actual RED GET/me/organizations with valid synthetic PG session:
  expected200received404 before implementation. UI actual RED: authenticated
  /organizations heading absent through CaddyHTTPS before route creation (identity
  mocked solely for UI scope). No setup failure counted as RED.
- Migration0007 applied: Membership versioning, scoped directory projection,
  creation idempotency helper/private keys and verified-email invitation helper.
  Runtime global User/Session SELECT remains revoked. Readiness prerequisites
  updated; nine readiness integration cases PASS after migration.
- API author reports14HTTP-PG GREEN including deterministic Org-lock barriers:
  lastteam/seat[201,409], permissionrevocation[200,404], ownershiprace[200,403],
  accept/revoke bothorders, duplicateaccept and replay after permissions removed.
  Parent full replay/browser and independent review remain pending.
- Completed all21 Prisma structural models by metadata introspection, without
  reading business rows. Prisma's one-to-one composite owner relation required
  an explicit compound unique even though id is already PK; migration0008 adds
  that redundant unique, preserving the deferred owner FK. Temporary schema
  validation PASS before replacing the incomplete four-model foundation schema.
  RLS/checks/expression+partial indexes/deferral remain authoritative reviewedSQL;
  the partial index is deliberately not represented through a Prisma preview
  feature. This tooling compatibility issue was not claimed as business RED.

- Independent final verdict: **APPROVE for M3**, read-only reviewer
  `m1_independent_review`, after real repository extraction and contract/coverage
  follow-ups. No unresolved blocking M3 finding. Review details in
  [m3-review](reviews/m3-review.md). M4 remains NOT STARTED and outside current
  authorization. No remote action is part of this checkpoint.
- Final parent replay AFTER the refactor and all source/test changes:
  - `pnpm test:unit`: **51 PASS**, four files, 1.85s.
  - `pnpm test:integration`: **81 PASS**, seven files, actual PG18, 13.23s.
  - `pnpm build`: PASS, compiled API/worker and Next standalone.
  - `pnpm start` then `pnpm test:e2e`: **24 PASS**, Chromium, 16.1s, through
    actual local HTTPS Caddy and compiled runtimes; real four-role story4.8s.
    Browser distribution:18 UI contract cases with selected mocked responses,
    three real transport cases and three actual identity/network/workspace cases.
  - `pnpm typecheck`, `pnpm lint`, `pnpm format:check`: PASS.
  - `pnpm exec prisma validate`, `pnpm db:generate`: PASS; eight applied
    migrations preserved, including0007 organizations and0008 owner-model unique.
  - `git diff --check`: PASS. Gitleaks redacted local scan of123 Git-eligible
    files,502010bytes: PASS/no leaks; ignored credentials/artifacts excluded.
    Commands use the existing standalone Node24.22.3 PATH workaround, never a
    global runtime/config change. No Stripe, image scan, restore drill or remote-CI
    claim is implied; these remain outside M3. The coordinator reported M1/M2
    published on main at f9cdd28 (CI47045279074); this chat did not reverify that
    remote run and performs no publication. Stop at the next immutable local M3
    commit and hand its SHA to the coordinator. Do not start M4.

## M4 — delivered locally

- New authorization: M4 ONLY, preserving clean branch feature/project-setup at
  4ddfd44c77982d9e3b9aaea737c434dd6b17d4f6. Stop at final immutable local commit;
  no push/PR/merge/deployment or M5. Coordinator reports M3 main verified with
  CI47146765922 SUCCESS; this chat does not reverify that remote execution.
- Acceptance: project/task/comment CRUD and parent archive/read-only semantics;
  team content scope for direct/nested IDs, searches and assignees; three active
  Free projects; logical task/comment deletion with redacted tombstones; required
  optimistic versions; atomic audit; idempotent creates; bounded literal search,
  filters and signed keyset cursors. Every ordinary write uses parent/resource
  locks after fresh identity/org/membership checks. Structural creation/lifecycle
  and task number allocation take Org UPDATE at entry, with no lock upgrade.
- Required gates: behavioral RED before implementation; unit validation/cursor/
  permissions; actual PG constraints/scope/ETags/idempotency and deterministic
  create/archive/edit/delete/comment races; Chromium HTTPS real work journey and
  keyboard UI contracts; compiled API/worker/Next isolated local build; complete
  regression; independent read-only APPROVE. No provider/M5 claim.
- Parent actual BFF RED: `pnpm exec vitest run tests/unit/bff.test.ts -t 'M4
read-only'` =>2 FAIL/38 filtered: new organization task search and project
  assignees reads returned404 instead200. Only two GET allowlist entries added;
  tests also require POST405 without another upstream request.
- API author actual RED before module: `pnpm exec vitest run
tests/integration/work.test.ts --maxWorkers=1` =>1 FAIL, actual seeded PG
  principal/project GET organizations/:org/projects returned404 instead200.
  No new migration expected; existing work tables/indexes already cover M4.
- Parent BFF GREEN: full40 unit transport cases PASS, including both new GETs
  and POST405 deny-without-forwarding. UI author RED before pages: actual HTTPS
  `/organizations/:org/projects` heading Projects absent,1 FAIL5.9s (only
  identity/directory responses mocked). UI implementation then began.
- Independent contract review requested concurrent same-key comment creation
  serialization under Org SHARE and live-resource/deletion checks on creation
  replay. Contract clarified: no cached body resurrection after logical removal;
  replay resolves current authorized live DTO or404, with no new allocation.
- Interruption/resumption: subagents reached a usage limit on Dec3 and resumed
  Dec4 under explicit M4-only instruction. All files preserved; no M4 completion
  or commit was claimed. Remaining gates include Unicode fixes, full regression,
  actual work browser story, isolated production build and final independent review.
- Review identified a real text-validation discrepancy: validator Length ignores
  some presentation selectors but PostgreSQL length counts code points. API author
  captured focused behavioral RED after resumption:320-code-point title returned
  500 instead422 (one failure/20 filtered) before the validation fix. UI manual
  UTF-16 counts/native maxlength also require a long-emoji edit regression.
- Parent public-contract regression RED: two tests failed on generated request
  schemas missing additionalProperties:false and nonempty-patch minProperties.
  A shared-parser policy pass derives these from request-body schema references;
  backend field metadata remains the authority. GREEN four public-artifact tests,
  including mutation headers, integer limits, error responses and ETags.
- Generator runs without dotenv or actual credentials, with unreachable local
  connection placeholders, and produces OpenAPI plus TypeScript consumed by UI.
  Protocol metadata now includes CSRF/Origin, idempotency/version headers and
  Problem Details. Final artifact regeneration/check awaits frozen source.
- Unicode fixes GREEN after captured RED: SQL-aligned code-point validation for
  titles/descriptions/comments/q; valid160-emoji titles and10000-emoji comments
  accepted, presentation-selector overflow rejected422 before storage. UI5001-
  emoji edit RED then GREEN; native UTF-16 caps doubled with code-point domain
  validation retained. Emoji boundary/overlength cases are explicitly verified.
- Literal-search PG test exposed an actual JavaScript/SQL escape mismatch; fixed
  with a literal `!` escape for `!%_` without weakening backslash/wildcard tests.
  Metadata error response media type now application/problem+json; one public
  artifact regression failed before that correction and four pass afterward.
- Parent frozen-backend regression:59unit PASS/6files (1.90s),102 actualPG PASS/
  8files (16.27s), contracts:check PASS; typecheck/lint/format PASS. No M4 migration:
  eight existing migrations remain authoritative and unchanged.
- First isolated source/dependency/output snapshot built successfully. Pnpm
  initially refreshed relocated workspace metadata automatically (already up to
  date); builder now scopes offline mode plus warning-only dependency verification
  to prevent build-time auto-install. No global setting changed. Final rebuilt
  snapshot with these settings remains required. Dependencies are reused/copied
  locally, not a clean dependency installation claim. No source .env/.next/dist
  copied; runtime launch reads original local settings only through the filtered
  orchestrator. SHA256 receipt records every copied Git-eligible source file.
- Real work Chromium story PASS4.2s against the first isolated compiled API/
  worker/Next behind actual Caddy/BFF/PG. A test synchronization issue initially
  matched textarea draft text before comment commit; assertions now await the
  rendered comment article and closed editor. Page counts also use web-first
  assertions before copying texts. No production assertion or guard weakened.
- UI final author replay:17 contracts PASS7.3s against compiled snapshot. A
  proposed pagination-button finding was corrected by reviewer: frozen code
  already had type=button; additional test proves picker pagination cannot submit
  task filters. This coverage test passed initially; no invented RED claimed.
- Independent frozen-source review APPROVE, conditional on final complete
  production replay and source-snapshot integrity check. M5 remains untouched.
- Final isolated build: first copy attempt hid absolute symlink relocation behind
  pnpm's automatic metadata refresh; the next warning-only build exposed a
  Next package-resolution failure. These were build infrastructure failures,
  not behavioral RED. Builder now preserves symlinks verbatim and checks critical
  dependency realpaths stay inside the snapshot. No package install is allowed
  during the final offline/warning-only build; no global setting was changed.
  Final `pnpm build:isolated` PASS in `.local/production-build-iI9PFm` with fresh
  API/worker/dist and Next standalone output. Local pinned dependencies were
  copied, not freshly installed. Expected relocated-workspace warning retained.
- Final production launch used exactly the receipt's snapshot cwd, with original
  ignored `.env` read only by the filtered launcher (never copied into snapshot).
  Parent verified116 runtime/config/test source SHA256 hashes matched that build,
  critical dependencies resolve inside it and snapshot has no `.env`.
- Final actual `pnpm test:e2e`: **42 PASS / Chromium /28.1s** through HTTPS Caddy,
  BFF and the isolated compiled runtimes. M4 real story4.0s; no network response
  mocks in that story. It proves project/task/comment CRUD, calendar date and
  assignee, inert markup as text, comment tombstone, real412/reload, six-row keyset
  traversal, status action with keyboard, scoped search and404/403 refusals,
  project archive/read-only/restore, task removal hiding its comments, and audit.
  Distribution:35 UI contract cases with selected mocked responses, three real
  transport cases and four actual identity/network/workspace/work cases.
- Final `pnpm typecheck`, `pnpm lint`, `pnpm format:check`,
  `pnpm contracts:check`, `git diff --check`: PASS. Backend source unchanged since
  parent59unit/102PG replay. No M4 migration, remote CI execution or provider test.
  Independent final APPROVE and exact limits are recorded in
  [m4-review](reviews/m4-review.md). Only documentation advances after the recorded
  source snapshot. Final commit must preserve these runtime/config/test bytes;
  stop at publication gate.
- Final redacted Gitleaks scan PASS/no leaks across152 Git-eligible project files;
  ignored credentials, dependencies and build/test artifacts excluded. Commit
  includes M4-owned files only. After commit, compare immutable Git blob hashes
  with the tested runtime/config/test snapshot and replay the suites on that HEAD;
  retain the ignored receipt rather than rewriting the immutable commit.

## M5 — delivered locally, simulation only

- Explicit new scope: M5 only, local/CI simulation and synthetic fixtures; no real
  Stripe/other provider service, live payments, purchase, deployment or exploit
  reproduction. No push, merge or M6. Real-provider acceptance is deferred by
  user instruction, never claimed PASS. Preserve previous branch and commits.
- Git verified clean before switch; fetched origin/main and confirmed exact
  3fedf8db7d2a0161f1fc976c4e18c296e8df2338. Created isolated local branch
  codex/m5-simulated-billing at that SHA. Existing feature/project-setup preserved.
  Coordinator reports main CI47250904646 SUCCESS; not re-executed in this chat.
- Acceptance to preserve: owner/recent-reauth billing intent, durable reservation
  across unknown outcomes, local synthetic provider truth separate from billing
  projection, signature-verified idempotent inbox, generation/lease/fence worker,
  fresh canonical fetch outside DB locks, clock-based entitlements and every
  allocation/restore/invitation acceptance, downgrade preserving existing work,
  user-visible pending/confirmed/simulated state through BFF. No browser return
  grants Pro. Final unit/PG/HTTPS E2E/full regression/isolated build/review required.
- Parent policy actual RED: known active Pro resolvedFREE insteadPRO, then full
  clock matrix3FAIL/1PASS (grace/stale deadlines unimplemented). Shared pure
  resolver GREEN4unit with exact deadline-epsilon/deadline/deadline+epsilon cases.
- Parent actual PG allocation RED before binding: stale known-customer Free
  account below quota still created a team201 instead409 BILLING_STALE. Shared
  gate now bound to team/project create+restore and invitation create/accept;
  required schema migration0009 not yet applied, so full GREEN is pending schema.
- API author actual RED GETbilling expected200/received404; UI author actual HTTPS
  RED headingBilling absent1FAIL5.7s before page. No setup failures counted.
- Local environment supplement appended only missing synthetic billing settings;
  prior values preserved, none printed. New constrained webhook/simulator roles
  provisioned. Migration0010 replaces applied helper Free5 duplication with a
  post-consumption shared resolver check in the same Org-locked transaction;
  stale/overquota rejection must roll back membership, invitation and audit.
- Morning resumption after quota interruption: existing authors resumed their
  owned files; branch/base/WIP preserved. Migrations0009+0010 applied successfully
  (ten total), then frozen; later SQL changes must use a new migration.
- Parent admission/BFF GREEN:50 focused cases (41BFF unit,4policy unit,5actualPG)
  PASS after fixing two test-harness mistakes (preconstructed Supertest requests
  reused a closed ephemeral listener; a broad test edit called a Promise). These
  were not production RED. Direct cases cover Pro sixth-member acceptance, all
  six growth/restore/acceptance paths stale, rollback, preserved work, downgrade/
  stale replay and observed Org-lock wait followed by committed downgrade.
- Parent BFF actual RED simulation-events POST404instead202; one explicit POST
  route added, GET405stilldenied. No mutation retries or BFF domain authority.
- Parent readiness actual RED: four prerequisite changes still returned200instead
  503 (customer-helper EXECUTE, simulator RLS, simulator SELECT, excess billing
  work-read grant). GREEN full17health cases after role/RLS/policy/ACL/helper
  checks; temporary privileges restored in finally. No external targets.
- UI author reports14 explicit mock-response contracts PASS9.2s, TS/lint/format
  and mobile accessibility targeted checks PASS. Actual billing flow not yet run.
- Independent preliminary review found a lost-sync race: current-generation job
  could be discarded behind an older live lease, then old worker rejected by
  generation. Backend author is correcting and adding controlled fetch-barrier
  PG proof. This is not a final APPROVE; exact candidate review remains required.
- Explicit coordinator resumption: M5 only on codex/m5-simulated-billing above
  exact main3fedf8d; keep WIP, simulation/synthetic defensive tests only, no real
  provider, push, deployment or M6. A setup-verification interruption preserved
  all files; backend's latest fixes had not been replayed at that checkpoint.
- Migration0012 applied after backend confirmed a safe DDL window. Eleven
  migrations total;0009/0010 unchanged. Prisma schema includes separate simulator
  truth, composite reservation relation and an explicit redundant compound unique
  required for its1:1 model (organization PK already enforces cardinality).
  Prisma format/validate/generate PASS. Introspection/validator scaffolding errors
  are tooling failures, never behavioral RED.
- Preliminary review also found incomplete expiry, multiplied reconcile chains,
  missing retry/exhausted-lease recovery, non-atomic queue fencing and ambiguous
  duplicate signature timestamps. Author preserved actual lease/expiry/coalescing
  REDs and is expanding controlled PG regressions; no final approval inferred.
- Backend Swagger metadata now generates billing OpenAPI and UI TypeScript,
  including nullable expiry and principal-dependent state fields. Three artifact
  consistency cases PASS; complete current unit replay70PASS/9files/2.44s.
  Contracts:check, TypeScript and lint PASS at this checkpoint. Later changes
  still require the final full replay. No external credentials/services used.
- Parent added mail/billing polling with independent error boundaries in the
  existing worker process, without launching background billing during focused
  PG tests. Actual HTTPS billing journey is written but not yet executed.
- Backend resumed focused baseline:7 actualPG+3unit PASS (2.63s). Parent's six
  additional actualPG billing-role/constraint cases PASS390ms: webhook INSERT-only
  plus live/org WCO refusal, runtime work/identity denial, simulator/projection
  separation, org-local worker context and mail invisibility, minimal queue mapping,
  tenant projection denial and deferred cross-org reservation FK rejection.
- UI final author freeze:16 mock-response UI cases PASS10.3s, web TypeScript,
  lint/format PASS. Two actual scheduled-cancellation REDs preceded its notice;
  confirmed server period renders semantic time or an explicit unknown-date
  fallback. Generated DTO aliases now exclusively define billing client types.
- Backend expanded focused replay:14 actualPG+3unit PASS17total/4.31s. Controlled
  fetch-generation, same-generation busy requeue, lease-only reclaim, apply-stage
  lease-expiry rollback, historical checkout, delinquency episode, provider fetch
  retry, tenth-attempt crash sweep and both scoped local replay paths pass.
  Authorization and remaining recovery cases are being finalized before freeze.
- Parent early actual billing Chromium journey PASS1case/21.4s (22.2s command),
  no response interception, against source API/Next and running mail+billing
  worker through HTTPS Caddy/BFF. Pro requires202 intent, OPEN stillFree, then
  signed inbox/canonical projection. Pro third team succeeds; portal failures do
  not extend grace, invoice recovers, scheduled cancellation keepsPro, immediate
  cancellation returnsFree with3teams preserved and next allocation409. Member
  usage/operation redaction and direct mutation403 pass. Public Caddy webhook
  valid/duplicate200, bad signature/live/malformed400, durable one-event count
  and old-event canonicalFree pass. Services stopped afterward before PG races.
  Final isolated production build and complete browser replay remain required.
- Final backend freeze:20 actualPG billing cases and5 offline unit cases PASS.
  Provenance: original missing GET, lost generation, incomplete expiry and
  sequential reconcile multiplication were observed REDs; added owner-transfer,
  busy-lock/coalescing, apply rollback, retries/replay and old-subscription cases
  first ran GREEN after fixes and are regression evidence, not retroactive TDD.
  Local CLI query-override guard has an additional observed offline RED: a
  loopback URL with override parameters reached simulation-mode validation
  instead of local-target refusal. APP_MODE production prevented DB-client
  construction, so no remote connection attempt occurred. GREEN5unit/327ms.
- Frozen-source final replay: `pnpm test:integration`137PASS/11files/24.68s;
  `pnpm test:unit`72PASS/9files/2.37s; `pnpm typecheck`, `pnpm lint`,
  `pnpm format:check`, `pnpm contracts:check` and `git diff --check` PASS.
  No background worker ran during the PG suite. API/worker/UI/runtime source is
  frozen for the isolated production build and exact-SHA review; documentation
  may record subsequent evidence without changing those tested bytes.
- Isolated production `pnpm build:isolated` PASS: snapshot
  `.local/production-build-a5biGG`; locked local dependencies copied with verbatim
  relative links, no fresh installation, network fetch, original .next/dist or
  .env copied. Expected pnpm relocated-workspace warnings are retained; launch
  also forces warning-only dependency verification and offline mode per child.
- Production runtime launched from that exact snapshot, with original ignored
  local settings read by the filtered launcher only.173 non-documentation
  source/config/test hashes match current source and copied snapshot, no .env.
  Receipt: ignored `.local/m5-runtime-integrity.json` and last-production-build.
- Final actual `pnpm test:e2e`:59PASS/Chromium/51.2s against isolated compiled
  API/worker/Next behind HTTPS Caddy/BFF/PG/Mailpit. Distribution:51 UI contract
  cases with selected mocked responses and8 real network/transport/identity/
  organization/work/billing cases. Actual M5 billing story19.5s, no response
  mocks. All original M0–M4 browser cases also pass. No provider, remote CI,
  fresh-install, image-scan, restore-drill or deployment claim is implied.
- Redacted Gitleaks source scan PASS/no leaks across186 Git-eligible project
  files/1.21MB. Ignored credentials/dependencies/builds excluded. Candidate
  commit and exact-SHA independent review are the remaining delivery gates;
  tests alone are not final approval. Compiled task services stopped cleanly
  after browser verification; pre-existing Compose dependencies preserved.

- Independent exact-candidate review APPROVE for
  a96bc0ead29add4b17227b9fe87f83f946a59e39 (base3fedf8d). Reviewer independently
  verified the clean checkout,173 immutable source/config/test hashes and2 public
  OpenAPI artifacts against the compiled snapshot, and examined the parent's
  complete executed evidence. Reviewer did not execute tests or edit files.
- This final documentation record changes no implementation, migration, contract,
  runtime configuration or test byte. Its own immutable follow-up SHA also needs
  independent confirmation before handoff; the final binding and evidence are
  retained in ignored .local/m5-commit-proof.json, without rewriting commits.
  Stop at the approved local M5 candidate. No push, merge, deployment or M6.

## M6 — delivered locally

- Explicit new coordinator authorization: M6 ONLY, from exact main
  2ccba48ffe70d1273e9365593bab208226eba3c5. Fetch verified that origin/main SHA
  and tree af7a8dee9f71c3c18c56a6acc3bf5329a6b1bf5b equal the approved M5 tree.
  Clean dedicated branch codex/m6-dashboards-audit created; prior M5 and project
  setup branches preserved. Coordinator reports CI47336526446 SUCCESS; not
  independently re-executed here. No push, deployment, external Stripe or M7.
- Acceptance and API/UI ownership defined in docs/m6-contract.md. All dashboard
  aggregates reuse work authorization before counting, single SQL snapshot and
  current server UTC clock. Admin/audit require fresh OWNER/ADMIN; audit projects
  an allowlist without raw summary/PII, strict normalized filters, microsecond
  keyset and user/public-session/org/filter-bound expiring cursors. No schema or
  role expansion expected. Modern responsive semantic UI remains read-only.
- Independent read-only design pass found no blocker. Clarified500000-byte
  audit page limit including cursor,503 for an individually oversized legacy
  row, and live keyset semantics without a snapshot promise. Contract updated.
- Backend actual HTTP/PG RED: current synthetic member GET /dashboard expected
  200 received404,1FAIL/869ms before implementation. This is behavioral RED;
  no environment/setup failure is counted. Final source/build/real HTTPS/full
  regression and exact-SHA independent APPROVE remain required.
- Parent transport coverage:44BFF unit PASS; three M6 GET paths remain read-only
  and uncached, with no BFF domain permission logic added. Metadata consistency
  actual RED:1FAIL/2PASS from undefined sessionCookie security scheme in generated
  insights contract; backend declaration aligned to session, regeneration and
  three contract tests GREEN. No runtime authorization weakening.
- UI author captured actual missing dashboard heading RED1FAIL/5.7s through HTTPS
  with explicit identity/org mocks. Parent separate plan-label RED1FAIL/5.8s
  found unconditional Free plan text outside billing. Neutral workspace label and
  links to confirmed Billing limits replace hardcoded Free quotas; focused2UI
  GREEN2.6s, including current-plan quota conflict/recovery wording.
- Backend focused13actualPG+3unit GREEN16cases/3.57s; role/team/org scope,
  active-state exclusions, UTC/deadline policy, top5 vs full assignment count,
  audit redaction/strict normalized filters/session-bound microsecond pagination,
  observed Org waits then permission changes,500000-byte full JSON+cursor budget,
  oversized-row503 and real lock-timeout503/retry. Read-only review no blocker;
  SQL materialization width refinement is being replayed before source freeze.
- Parent early actual M6 Chromium journey PASS1case/9.0s (9.6s command), no
  response mocks. Through real Caddy/BFF/Nest/PG:4roles, active/archived/deleted
  state exclusions and cross-team/org count differences, current assignments,
  admin audit redaction/date/filter/keyset5+2/First/empty, an actual versioned
  project edit appearing in audit, org switch, confirmed simulation billing,
  keyboard and axe360/768/1440 without serious/critical findings. Source API and
  web only, no worker or external service. Final isolated production replay is
  still required. Extra event-ID uniqueness assertions will be replayed there.
- Explicit quota-resumption instruction preserves the branch/base and all WIP.
  Parent took over final verification after author quota stops; no source was
  recreated or discarded. The intended narrow SQL projection refinement was
  present (unused task descriptions no longer materialized) and is included in
  final real-PG regression. UI principal/back/old-tab cases were also preserved.
- Resumption infrastructure: local web/API processes had stopped; initial browser
  invocation saw502 and was terminated, NOT a behavioral RED or successful test.
  The existing filtered local launchers were restarted without workers. One
  last UI file needed formatting; initial format FAIL corrected without changing
  assertions. Contracts/format then PASS. Source unit81PASS/11files/2.74s,
  typecheck and lint PASS.
- Focused resumed Chromium:31PASS/33.7s (20 insight UI contracts,10 organization
  UI contracts,1 actual insight journey). Actual M6 journey10.0s now verifies
  event-ID union has7 distinct records across5+2 pages and First page restores
  the original IDs. Delayed org/principal, back and old-tab cases pass. Review of
  mobile audit and desktop dashboard screenshots found readable, bounded layouts.
- Final frozen-source full PostgreSQL regression150PASS/12files/28.55s, all
  prior M0–M5 cases included; no worker/server active. Final TypeScript, lint,
  formatting, three generated contracts and whitespace checks PASS. Independent
  complete source review no blocking finding, no tests run by reviewer. Isolated
  production build and complete Chromium replay are next, then exact-SHA review.
- First isolated build PASS at .local/production-build-cdVdHW. Full Chromium
  initially79PASS/2FAIL: two older quota-message assertions still expected
  Free plan limit, while both captured rendered alerts correctly said current
  plan limit. Updated only those exact text assertions in organizations-real
  and work-ui; quota/role/idempotency checks remain intact. Focused2PASS5.8s
  afterward, lint/format/whitespace PASS. This is test maintenance, not a new
  missing-business-behavior RED. No production implementation changed.
- Rebuilt isolated final snapshot .local/production-build-1Fun5G successfully so
  corrected test inputs are also bound to the same receipt.193 source/config/
  test hashes plus3 public OpenAPI artifacts match current source and the final
  snapshot; no .env copied. Dependencies copied locally, no fresh-install or
  provider verification claim. No residual insights-browser fixtures remained
  after the interrupted/focused runs (checked count0, no secrets read).
- The second full browser replay on the final snapshot produced76PASS/5FAIL:
  actual edge requests hit the unchanged15-minute IP budget after accumulated
  prior runs (429), including CSRF and subsequent login entries. This is NOT a
  dashboard authorization failure or PASS. Read-only rate metadata identified
  the isolated Docker source172.18.0.1: csrf30/login29, natural reset17:31:32UTC.
  No counters, thresholds, production config or assertions changed. Wait for
  natural renewal, then execute one complete replay in a fresh window. README
  records this local repeatability boundary. Snapshot source remains unchanged.

- Final single full `pnpm test:e2e` after natural renewal: **81PASS/Chromium/1.0m**
  on .local/production-build-1Fun5G. Distribution72 UI contract cases with selected
  mocked responses and9 actual network/transport/identity/org/work/billing/insight
  cases; actual M6 journey4.4s. All M0–M5 flows included. No rate counters reset,
  allowances raised, checks bypassed or assertions weakened. The previously
  failing cases pass in this complete run; prior failures remain recorded.
- Redacted Gitleaks source scan PASS209 Git-eligible files/1.38MB/no leaks; ignored
  credentials/dependencies/builds excluded. Source193+public OpenAPI3 hashes match
  the tested isolated snapshot. Stopped the compiled task services after testing;
  pre-existing Compose dependencies and all prior work/branches preserved.
- Remaining gate: immutable local candidate commit and independent exact-SHA
  APPROVE. No external provider/remote-CI/fresh-install/deployment or M7 claim.

- Independent exact-implementation review **APPROVE** for
  8fb8849af52e3532f7be79beefa42eb496159afe, based on2ccba48ffe70d1273e9365593bab208226eba3c5.
  Reviewer independently verified the clean checkout and196 Git/snapshot hashes
  (193 source/config/test plus3 public OpenAPI artifacts), and examined the
  executed81unit/150PG/81Chromium and static/secret evidence. Reviewer did not
  execute tests or change files. No blocking finding remains.
- This evidence record changes only documentation. Its immutable follow-up SHA
  must also receive separate independent confirmation; final binding is stored
  in ignored .local/m6-commit-proof.json. Implementation/config/contracts/tests
  remain byte-identical to the approved tested candidate. Stop at local M6;
  no push, PR, merge, deployment, external provider or M7.

## M7 — preserved local implementation and acceptance gates

- Exact base `1c9b023717f17e362b197fc1a3c22dd5ad5d5aa4`; its tree equals approved
  M6 `b4851c321360eb0034e113b1facdaf17dd40f314`. Existing branches and changes
  preserved. See [M7 acceptance contract](m7-contract.md); all mandatory gates
  remain required. No M7 completion or immutable-candidate approval yet.
- Behavioral runtime RED before configuration/instrumentation: insecure HTTP public
  origin accepted and private requests emitted no safe operational records;
  two failures. Initial focused GREEN: two tests PASS.
- Telemetry follow-up RED: a throwing log sink escaped the business boundary.
  The initial missing flush method was a test/API setup issue, not behavioral RED.
  GREEN guards log/export failures, uses actual manual OpenTelemetry spans and
  allowlists fields. No ambient OTEL_* configuration or external exporter.
- Independent runtime review found unknown endpoint ports, obvious weak key
  patterns, predictable worker heartbeat temp paths and an unbounded BFF
  configuration exception. Actual runtime-profile RED: four failures/12 passes;
  BFF adapter RED: one RUNTIME_CONFIG_INVALID exception. Corrections pin known
  local profile ports, reject short/repetitive key patterns (not an entropy
  measurement), use private profile-specific heartbeat directories and exclusive
  random temporary files, and return a bounded private no-store503.
- API/worker reject invalid configuration before serving. Next may serve public
  static HTML; invalid BFF configuration refuses all private forwarding. This
  narrower distinction is deliberate and accepted by the independent reviewer;
  builds require no runtime secrets and Next has no database/domain authority.
- Backup author behavioral RED: missing local guard; later policy fingerprint
  failed to detect a changed disposable-DB policy. GREEN expands policies,
  column ACLs and helper full definitions; records stable fixtures before and
  after historical migration upgrade. Latest focused six unit/five actual-PG
  cases PASS and actual CLI restore drill exit0. All11 migrations/checksums,
  idempotent deploy, pre/post upgrade data, restored schema/data, real A/B/no-context
  RLS and readiness verified. Example measurement:108397bytes,145ms dump,
  216ms restore,262ms verify,3374ms total. These are local measurements, no SLA.
- Baseline fresh Linux install/build succeeded but correctly reports INPUTS_CHANGED
  during concurrent authorship; final immutable provenance remains required.
- First fresh advisory database scan: FAIL on High/Critical findings in application,
  migration and dependency images. No blanket exception or ignore added. Effect
  tooling dependency3.20.0 requires3.22.1; vendor advisory GHSA-7589-6fvf-x4pw
  verified. OS/dependency-image remediation is ongoing. Source secret scan was
  clean; this does not turn the vulnerability gate into PASS.
- Full regression/build/native and container browser, restart persistence,
  clean-checkout installation, final scans and exact-SHA review: NOT RUN on the
  final candidate. Remote CI and external Stripe: NOT RUN, outside local scope.

## M7 — final local candidate validation

Runtime candidate: `2eea48b613144d3e6cb63075eec691faefc45139` on
`codex/m7-local-release-hardening`, based on exact M6 main
`1c9b023717f17e362b197fc1a3c22dd5ad5d5aa4`. No push, pull request, merge,
publication or deployment occurred. All application fixtures are synthetic and
billing is SIMULATION-ONLY. The final evidence follow-up changes documentation
only and requires its own independent exact-SHA confirmation.

| Gate                           | Result                        | Exact scope                                                                                                                                                          |
| ------------------------------ | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clean immutable-source install | PASS                          | Git archive of C; new isolated package store and node_modules; frozen strict-peer install; no copied host dependencies or .env                                       |
| Isolated production build      | PASS                          | Clean C API/worker/Next standalone outputs in the archive directory; native Node24.22.3                                                                              |
| Unit                           | PASS                          | 162 cases in21files, executed by the clean archive gate                                                                                                              |
| PostgreSQL                     | PASS                          | 156 cases in14files from the same clean archive; actual local PG18; no competing worker on that database                                                             |
| Native HTTPS Chromium          | PASS                          | 81 cases on clean C compiled runtimes behind the local edge                                                                                                          |
| Container HTTPS Chromium       | PASS                          | 81 cases on final Linux ARM64 images and the separate M7 database/Mailpit                                                                                            |
| Browser case scope             | Explicit                      | Each81 includes72 selected-response UI mocks and9 actual network/transport/identity/org/work/billing/insight cases                                                   |
| Contracts/static checks        | PASS                          | Three generated contracts; TypeScript, lint and formatting in clean C                                                                                                |
| Linux image build              | PASS                          | Fresh locked Linux dependency acquisition/build ancestry; pinned Node24.23.0; final cached replay stable;8 application/dependency/context targets                    |
| Runtime/layer verification     | PASS                          | 64 checks including actual live-image binding for all6services, loopback publication, role-env separation, nonroot/read-only apps and all-layer private-input checks |
| Old running image control      | PASS                          | Verifier refused old running image with web_RUNNING_IMAGE_MATCHES_BUILD; after explicit refresh all64checks passed                                                   |
| Fresh PostgreSQL helper proof  | PASS                          | Unique new volume/network; absent gosu; both entry scripts use pinned su-exec; final TCP readiness; PID1 UID70; migrations and real RLS/constraints/readiness        |
| Seven image scans and SBOMs    | PASS_WITH_ACCEPTED_EXCEPTIONS | Six images0 High/Critical; Caddy2 retained scoped High alerts;0 unaccepted High/Critical                                                                             |
| Dependency/source-secret scan  | PASS                          | Locked Effect3.22.1; required package inventories; Trivy source secrets0                                                                                             |
| Supplemental Gitleaks8.30.1    | RAW EXIT1, TRIAGED            | Three generic-key signals independently confirmed as deterministic offline metadata/test fixtures;0 true secrets; no ignore rule                                     |
| Restart acceptance             | PASS                          | Same4principal/publicSessionID pairs; persisted description/comment; intermodule reads; A/B, team and role denials, before/after restarting all6 M7 services         |
| Upgrade/backup/restore         | PASS                          | Prefix4→all11migrations, checksums/idempotency and pre/post fixtures; authenticated encrypted dump; fresh restore data/schema/ACL/RLS/helper/readiness equality      |
| Restore measurement            | Measured only                 | Sequential run:108407bytes;149.35ms dump,207.69ms restore,252.59ms verification,3094.89ms total; no SLA                                                              |
| Source/image binding           | PASS                          | All263Git paths/SHA256 match root source, clean archive and image-build inputs; scanned IDs and restart IDs match the build receipt                                  |
| Remote/other platforms         | NOT RUN                       | GitHub Actions execution, Linux AMD64 execution, external Stripe, publication and deployment                                                                         |

Evidence is ignored in `.local/m7/`: `candidate-C-proof.json`,
`clean-checkout-receipt.json`, `image-build-receipt.json`,
`container-verification.json`, `postgres-privilege-drop.json`,
`restart-acceptance.json`, `restart-images.json`, `scans/receipt.json`, seven
JSON/CycloneDX report pairs and named final logs. Proof records source hashes,
image IDs, log hashes and the exact candidate. Do not share raw local artifacts
without checking for sensitive fixtures. Native/M7 app processes were stopped
after verification; database volumes and unrelated services remain preserved.

### Intermediate failures and their disposition

- The first scan genuinely failed on dependency/OS findings. Effect was patched
  via a narrow locked override; actual vendor OS packages were patched. No
  blanket ignore or lowered severity threshold was introduced.
- The unused PostgreSQL gosu binary carried25High/1Critical Go findings. Its
  symlink replacement still left scanner inventory at the historic path. The
  final recipe removes that path and edits both pinned entry scripts to use
  su-exec directly; fresh initialization/RLS and the actual final scan pass.
- First container replay:79pass/2fail because tests hardcoded native origin3443.
  They now assert the exact Playwright profile origin, retaining both security
  and body-limit assertions. Focused2pass and complete final81pass.
- Old privacy evidence omitted Docker stderr and was discarded. Corrected probe
  observes a unique benign local502 canary in the unsuppressed control and none
  with the fixed discard policy, capturing stdout+stderr. No exploit was run.
- Interrupted background verification and Docker VM exhaustion were setup
  failures, not RED or PASS. Only old M7 images identified by owned build logs
  were removed without force/parent pruning, excluding tagged/live/current and
  unrelated images. No database or unrelated container/volume was deleted.
- A clean-archive test invocation inherited a different pnpm configuration and
  aborted its automatic reinstall before tests. The successful replay matches
  the install's isolated configuration and disables automatic reinstall.
- Restart and a first restore drill overlapped once; both exited0, but that
  timing was not used. Restore was rerun sequentially after restart for the final
  recorded measurement. The earlier log is retained separately.
- Extra mixed-case/DB-password guard REDs and exception-target RED were real
  observed failures before fixes. Demo fixture setup had no invented feature RED;
  its initial GROUP BY mistake was only a test harness correction.

Independent final runtime verdict: **APPROVE** for exact
`2eea48b613144d3e6cb63075eec691faefc45139`, local simulation scope only.
The reviewer inspected source/provenance/results without executing tests or
changing files. See [M7 review](reviews/m7-review.md). The documentation-only
follow-up receives separate confirmation; its final SHA and runtime-blob equality
are recorded in ignored `.local/m7/final-candidate-proof.json` and the handoff.
No required local runtime gate remains unavailable. Remote CI/AMD64/provider
verification remains NOT RUN, not implied by local approval.

The runtime proof's complete263-file manifest intentionally refers to candidate C.
The final documentation follow-up adds/updates only README, progress, this review
and the operations runbook; these paths are excluded from the Docker build context.
All runtime, tests, contracts, dependency locks and build/security configuration
blobs remain identical to C. Final proof records both SHAs and the exact allowed
document diff rather than pretending all documentation bytes stayed unchanged.

## M7 PR6 follow-up — portable public edge-probe fixtures

- Base: approved local candidate `07d2e4116134ca4d22d459143cd60cf5e94cfca6`;
  existing checkout/branch/work preserved. Coordinator reports remote CI
  `47483445987` failed while adapting the synthetic baseline Caddyfile. This
  follow-up does not claim that remote run passed or that CI was rerun here.
- Root cause: a synthetic file created0600 by the Linux runner owner can be
  unreadable through a file bind mount by Caddy UID1000. macOS bind mapping did
  not reproduce the Linux producer1001/reader1000 permission boundary.
- Behavioral RED: real-file unit check expected0644 but observed0600. A separate
  actual Linux tmpfs test with producer1001, reader1000 and umask077 observed
  `fixturesReadable:false, reason:EACCES`; it failed the required readability
  assertion. A generic container setup error was not counted as that RED.
- GREEN: helper creates unique private0700 directories, copies only public
  synthetic baseline/fixed configurations, then explicitly chmods those files
  to0644 independent of umask. Individual read-only file mounts expose the inode
  without exposing the private host parent. Host secret/env files stay0600;
  `.local/m7` stays0700. No credential, provider or private application data is
  copied into these fixtures. Cleanup removes only the newly owned directory.
- Focused4tests PASS: three real-filesystem unit cases plus one actual Linux UID
  case. The latter uses same-inode hard links to model file-mount access without
  traversing the private parent; all test data remains in an isolated tmpfs,
  with no network or private host mount. Its structured output is separate from
  cold Docker image-pull diagnostics. No exploit or external target was used.
- Actual full local canary PASS: unsuppressed control returns502 and logs its
  synthetic canary; fixed configuration returns502 with no canary in either
  stdout or stderr. Adaptation is explicit UID1000, read-only, cap-drop ALL,
  no-new-privileges and no network. Adaptation failures expose only constant
  baseline/fixed stage codes, never container stderr or configuration contents.
- Regression:165unit PASS;157integration PASS (the prior156actual-PG cases plus
  the new Linux permission case). Typecheck, lint, formatting and three generated
  contracts PASS. Focused changes touch only host-side fixture tooling/tests and
  this evidence; application source, roles/RLS, sessions/RBAC, migrations,
  credentials, runtime Caddy configuration, dependency locks and build recipes
  remain unchanged. The host probe scripts ARE copied into build/context-audit
  stages under the existing Docker ignore rules; the build context is therefore
  changed. They are not application runtime entry points. Full browser/build/
  image-scan gates were not rerun for this tooling-only correction; the earlier
  evidence remains bound to its original candidate. The coordinator must replay
  the new head through remote build/image/CI gates before publication.
- Final exact-SHA independent read-only verdict, source/log fingerprints and
  relevant command results are recorded in ignored
  `.local/m7/fixture-portability-proof.json` and the coordinator handoff. No push,
  PR update, merge or deployment is performed here. The coordinator must rerun
  remote CI before exercising the publication gate.

## M7 PR6 follow-up — bounded scan archive lifetime

CI run 47486708977 passed the Docker probes, Chromium suite, restart acceptance
and restore drill. The final gate failed with runner ENOSPC during the second
image export; it did not report a vulnerability policy failure. The web scan
had completed. The archive lifetime regression first failed against persistent
storage, then passed with an isolated directory per image. The regression
also checks cleanup of partial Docker saves and preservation of unrelated
files. The full local unit suite passed (167 tests), along with lint, formatting
and diff checks. Independent read-only review found no blocker for CI.

Only the current image's archive is retained through that image's verification
and SBOM scan. The GitHub-hosted runner reclaims unused builder cache after
the runtime tests, before scanning. All original scan inputs, integrity checks
and policies still apply. The corrected SHA still requires a full green CI
run before merge.

The next CI run, 47490599525, exhausted disk earlier in runtime verification.
That separate stage also retained every exported image. Runtime verification
now uses the same tested single-archive lifetime and exports the already
verified image ID. It still inspects every regular file in every layer. The
runner-only cache reclaim now happens just after the build, before either of
the two export-heavy gates. No scan or validation is skipped.

Run 47491616063 passed runtime verification, Chromium, restart and restore, but
the final scan still ran out of disk while exporting a single image. The hosted
VM had 3.9 GiB available after building, and pruning the build cache reclaimed
nothing. Runner space is now reserved before dependency installation by
removing the unused bundled Android SDK, only on the ephemeral GitHub-hosted
Linux runner. Disk availability is logged again immediately before scanning.
Local Docker behavior and the required checks are unchanged.
