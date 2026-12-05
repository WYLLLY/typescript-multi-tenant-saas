# M7 local release hardening and evidence contract

Authorization: M7 ONLY from exact main
`1c9b023717f17e362b197fc1a3c22dd5ad5d5aa4`, branch
`codex/m7-local-release-hardening`. Main tree
`71848304ecb3098eea24f30fd32c97ed4e56c23a` equals approved M6
`b4851c321360eb0034e113b1facdaf17dd40f314`. Prior work and branches preserved.
Coordinator reports CI47395766699 SUCCESS; local Git/tree verification is not a
claim of independently rerunning remote CI. No push, PR, merge, publishing,
deployment, external Stripe service or exploit creation/reproduction.

M7 completion is LOCAL and SIMULATION-ONLY. A missing mandatory gate means
BLOCKED/incomplete, never production-ready or provider-verified. Local image
builds, package/image acquisition and scanning our own artifacts are tooling;
application/demo/test traffic stays local with synthetic fixtures only.

## Mandatory acceptance matrix

1. Closed runtime configuration with behavioral RED/GREEN: missing/weak required
   keys, inappropriate modes, role/DB endpoints, URL override parameters,
   unsafe bind/origin/SMTP/provider/exporter configuration fail before API/worker serving.
   Invalid BFF runtime configuration returns a bounded private no-store503 without
   forwarding; Next may still serve public static HTML.
   Host runtime defaults loopback. A container may bind0.0.0.0 only under an
   explicit local/CI container profile. Domain authorization remains in Nest.
2. Safe operational logging and tracing: existing Pino plus actual OpenTelemetry
   instrumentation/export validation, fixed attributes without raw URL/params,
   headers/cookies/body, user/org/email/IP/token/provider values, error stack or
   error messages. Request correlation, duration/status and bounded operational
   events; local health/worker heartbeat. No external telemetry destination.
3. Reproducible pinned multi-stage local production images for web/API/worker,
   fresh Linux install/build, no host node_modules/dist/.next/.env/keys/backups in
   build context/layers. Nonroot app runtime, read-only filesystem, cap-drop,
   no-new-privileges and explicit tmpfs. Secrets injected only at runtime with
   separate web/API/worker/one-shot migration environments.
4. Separate local production Compose project `projet9-m7`, preserving existing
   `projet9` and all unrelated containers/context. Only local edge3447 and test
   dependency ports are mapped to127.0.0.1. Browser -> Caddy -> Next BFF -> private
   API stays intact; signed raw webhook is the only bypass. No startup migration
   inside app processes; explicit one-shot provisioning/migration commands.
5. Real-PG migration upgrade/idempotency and authenticated encrypted backup /
   restore drill. Never overwrite/drop the source DB or an existing restore DB.
   Preserve role grants, forced RLS, helper owners/search_path, constraints,
   migration history and synthetic data; verify actual runtime isolation and
   readiness on restored data. Record measured elapsed recovery and limitations.
6. Local dependency/image vulnerability checks plus image SBOM. Pinned scanner
   and version/database metadata, no Docker socket exposure to a scanner. Scan
   own exported images/artifacts only. Fail on unresolved High/Critical findings
   or document a concrete reviewed exception; unavailable scan is BLOCKED, never
   an empty/clean result. No external security target or exploitation.
7. CI definition covers lockfile install, generated contracts, type/lint/format,
   unit, actual PG, upgrade/restore, production images, HTTPS Chromium/axe,
   secrets/SCA/image gates. Read-only token, pinned action SHAs, no untrusted PR
   secrets/pull_request_target, no image push/deploy/publish. Remote execution is
   NOT RUN locally and must remain distinct from definition/local gate parity.
8. English README/runbooks and reproducible fresh local A/B four-role demo,
   work/audit/denials/version-conflict/simulated billing. Full regression and
   isolated native production build remain required in addition to container
   build and container browser execution. Artifacts/commands/results explicit.
9. Independent read-only source and immutable exact-SHA APPROVE; source/config/
   test/contracts/image provenance binds the final candidate. No self-approval,
   invented PASS, hidden failures or required skipped gate marked complete.

## Runtime and observability boundaries

APP_MODE remains local/ci/test with BILLING_MODE=simulation; real provider keys
or unsafe telemetry destinations are refused. No second auth/domain layer in
Next. Existing closed BFF/session/RBAC/RLS/locking and all M0–M6 behavior remain.
Runtime configuration uses explicit typed inputs and constant redacted failures.
Never include secret values in exceptions/command lines/logs or image metadata.

Parent owns packages/runtime/**, apps/api runtime configuration/main/app and
identity filter integration, worker/main health/telemetry wiring, corresponding
unit/integration tests, package dependencies/lock/scripts registrations, demo,
README/runbooks, final source regression/build/browser/proof and commits.
Coordinate before editing existing files belonging to another workstream.

Structured logs use allowlisted operational fields and actual span exporter
checks. No tenant/principal high-cardinality labels or raw private payloads.
Worker heartbeat is local process health, not proof of mail/billing completion.
In-memory/local trace export is explicit; no hosted collector claim. Runbooks
cover unavailable DB/SMTP/worker, stale billing/quarantine/replay, credential
rotation, incident redaction, image rollback/forward migration and backup restore.
Any unimplemented operational target must remain explicit rather than implied.

## Image/Compose/CI workstream

Image author owns Dockerfile(s), .dockerignore, compose.production.yaml,
infra/Caddyfile.production, .github/workflows/ci.yml, image/scanner/SBOM policy,
scripts/container-_.ts or .mjs, tests/unit/container-_.test.ts and image-level
tests. Parent owns existing compose.yaml and runtime env; do not mutate global
Docker context. Use DOCKER_CONTEXT=colima-apiqa per command locally, never globally.

Select and verify a Node24 Linux base digest and scanner digest. Separate build
and pruned production dependencies; web is Next standalone. API/worker compiled
entry points run directly, no dev transpiler in app images. Build has no secrets
or DB credentials and must actually install on Linux from pinned lockfile.
Image scans/inspections verify nonroot, runtime capabilities, no .env/key/build
context leak, correct ports and environments. Do not mount Docker socket in
scanner; use exported own image archives. Report architecture and exact IDs.

Production profile contract: PUBLIC_ORIGIN=https://localhost:3447; edge host3447,
DB host55449, Mailpit HTTP18027 and optional SMTP11027, each127.0.0.1. API
container4100/web3100 are private, bind0.0.0.0 with RUNTIME_NETWORK=container.
API may expose host127.0.0.1:4100 only for the existing negative direct-API probe
if required; no public host interface. DB name remains projet9_local in the new
isolated cluster. Runtime SQL roles/credentials match generated local settings,
but URL hosts become db:5432 internally. Worker SMTP_HOST=mail/SMTP_PORT=1025.
Parent test launcher can derive host DB URLs on55449 and Mailpit18027 without
printing credentials or changing the original ignored .env. Existing browser
helpers will gain a MAILPIT_URL option defaulting to18025. Fresh profile gets a
fresh rate window; runtime authentication limits never change.

The one-shot migration tool must be available as a separate image target/profile,
not a DB-privileged app image. CI and container scripts cannot put secrets in
build args/history/receipts. No automatic broad docker prune/down or source-volume
destruction; teardown targets only the newly created project and owned fixtures.

## Backup/migration workstream

Backup author owns packages/operations/**, scripts/backup-local.ts,
scripts/restore-local.ts, scripts/migration-restore-drill.ts, their unit/PG tests
and docs/runbooks/backup-restore.md only. Parent registers package scripts and
coordinates API/runtime config. No edits to existing applied migrations/grants.

Use actual PG18 tools via the existing selected db container or pinned tooling.
Custom pg_dump includes ownership/ACL/schema/data/migration history. Encrypt with
Node AES-256-GCM using a distinct generated local key file0600 (never reuse the
session encryption key). No dump plaintext at rest; bound supported local backup
size, use authenticated versioned metadata and random nonces. Verify complete
AEAD authentication before any restore/SQL/database creation; no unauthenticated
plaintext streaming into pg_restore. Restore from trusted local synthetic archives
only; reject wrong key/tamper/truncation before side effects. Keep key material out
of logs/argv/receipts. Encryption key availability is a separate recovery dependency.

Source database is read-only for backup. Mint a new restore target like
projet9_m7_restore_<hex> and refuse existing targets. Only cleanup targets minted
by the drill; never delete existing/source data or global roles. Whitelist local
hostnames/ports/database/profile and reject query overrides/fragments. Temp backup
and key artifacts ignored0600; no absolute secret URL printed in failures.

Migration proof: apply a prefix of actual historical migrations to a fresh temp
DB, seed synthetic tenant data, then upgrade to all current migrations with
Prisma history/checksum/idempotent redeploy verification. Reuse already provisioned
global p9_* roles without changing them. Restore into another fresh target and
verify data/constraints/audit plus tenant role A/B/no-context isolation, fixed
helper privileges/owners and actual TenantDatabase.readiness. No unit mocks for
these properties. Record dump/restore/verification elapsed durations and RPO/RTO
as measurements of this local drill, not an operational SLA or daily backup proof.

## Review and completion

Reviewer is independent, read-only, defensive and local. Design feedback precedes
fragile implementation choices; focused fixes need behavioral regression and full
relevant suite. Parent runs final complete regression after ownership freeze,
then commits immutable candidate and obtains exact-SHA review. Documentation-only
follow-up commits also get exact-SHA confirmation. Final evidence distinguishes
PASS/FAIL/BLOCKED/SKIPPED/NOT RUN and lists every required gate. M7 remains
incomplete if mandatory container/SCA/restore/full-suite proof is unavailable.
