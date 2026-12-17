# Workspace — TypeScript multi-tenant SaaS

A B2B workspace for organization-isolated teams, projects, tasks and comments.
Next.js provides the browser UI and BFF; a private modular NestJS API owns
authorization, sessions and business rules. PostgreSQL RLS protects organizations.
M5 billing uses a durable local simulator and synthetic data only. It never calls
Stripe or another payment service. Offline Stripe SDK checks verify synthetic
webhook signatures; no real subscription, invoice or payment is created.

See [Product requirements](PRD.md) for scope, acceptance criteria and limitations.

## Current status

M0–M7 passed their local acceptance and independent read-only reviews: tenant
isolation, identity/session recovery, organization/team invitations, work management,
simulated billing, dashboards/audit and local release/recovery hardening.
M7 is approved for the exact local simulation scope, with two bounded Caddy
advisory exceptions. It does not establish real-provider or remote CI verification.
See the evidence in
[progress](docs/progress.md) and the [implementation reference](docs/technical-plan.md).

This repository does not claim production readiness, HA or a security certification.

```mermaid
flowchart LR
  Browser --> Caddy[HTTPS edge]
  Caddy --> Web[Next.js UI / BFF]
  Web --> API[Private NestJS API]
  API --> PG[(PostgreSQL / RLS)]
  Worker[Email and simulated billing worker] --> PG
  Worker --> Mail[Local Mailpit]
  API --> Simulator[(Separate synthetic provider truth)]
  Worker --> Simulator
  Synthetic[Synthetic signed webhook] --> Caddy
  Caddy -->|Only signed webhook bypass| API
```

## Local demo

Requires Node24, pnpm11.25.0 and Docker Compose. The current local edge profile
targets Colima/macOS (`host.lima.internal`) and binds development servers to
loopback. Runtime images are pinned by digest. No external credentials required.

```sh
pnpm install --frozen-lockfile
pnpm setup:local
# Existing demos: append missing simulation settings without replacing .env.
pnpm setup:billing-local
docker compose up -d db mail
pnpm db:provision
pnpm db:migrate
pnpm db:generate
docker compose up -d edge
pnpm dev
```

Open [the local HTTPS demo](https://localhost:3443). Caddy uses a local fixture
certificate; browser automation explicitly tolerates that self-signed certificate
and does not change the machine's global trust store. Mailpit is local-only at
[localhost:18025](http://localhost:18025).

`setup:local` creates ignored random **local** credentials without printing them.
It preserves existing `.env` files. Never reuse these credentials remotely.
Next receives only its BFF settings, not database, worker or Stripe credentials.

## Verification

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm contracts:check
pnpm test:unit
# Stop pnpm dev/start before PG tests: background billing claims would race
# the explicitly controlled concurrency fixtures.
pnpm test:integration
pnpm build
# Stop pnpm dev before starting the compiled API/worker/Next standalone:
pnpm start
# In another terminal, with Compose dependencies still running:
pnpm test:e2e
```

For a separate production build and output directory:

```sh
pnpm build:isolated
# Stop any running pnpm dev/start before binding the same local ports.
project_root="$PWD"
build_dir="$(node -p "require('./.local/last-production-build.json').snapshot")"
cd "$build_dir"
pnpm_config_verify_deps_before_run=warn pnpm_config_offline=true \
  DOTENV_CONFIG_PATH="$project_root/.env" pnpm start
# Run pnpm test:e2e from the original checkout in another terminal.
```

The isolated builder copies Git-eligible sources and the locked local dependency
tree, preserving relative links. It compiles into fresh `.next`/`dist` directories
and records SHA256 source hashes in the ignored receipt. It excludes `.env` and
original build outputs. Dependencies are reused, not freshly installed; build
commands cannot auto-install or fetch packages. The launcher's original local
configuration is filtered into separate API, web and worker environments.

Integration tests use actual PostgreSQL18 and constrained runtime roles. Browser
tests enter HTTPS Caddy -> Next.js BFF -> NestJS, including negative requests.
UI contract tests explicitly mock selected API responses; separate real-network
journeys exercise PostgreSQL and actual local Mailpit delivery. Browser automation
seeds isolated synthetic fixtures and cleans only its own records.
RED/GREEN evidence and missing checks are recorded, not inferred from coverage.

Real browser journeys share the local edge's network address and the unchanged
authentication limits (30 requests per IP/action per 15-minute window). Repeated
full runs in the same window can correctly return HTTP 429. Let that local window
expire before the next complete replay; do not raise limits or disable the edge
identity checks to make tests pass. The configured database/demo must stay local
and synthetic.

Create an account, open its verification email in Mailpit, confirm explicitly,
then sign in. Organizations are separate URL-scoped workspaces. Owners/admins
manage teams and ordinary membership; only owners control admin roles and
ownership. Invitations reserve Free seats until accepted, revoked or expired.
Free limits are five members including valid pending invitations, two active
teams and three active projects. All permissions and limits are enforced by the API, independently of UI
controls. Email links carry one-time tokens in fragments and require a POST.

Organization members can browse the directory; work content requires project
team membership or organization administration. Members manage work in their
teams, viewers read it, and only comment authors or admins can moderate comments.
Archived parents are read-only. Task/comment deletion is logical with redacted
responses. Version conflicts require a reload; server-signed cursors bind pages
to the user, organization and filters. Page lengths may shrink to fit the response
byte budget without truncating authored text.

The [M4 API contract](docs/m4-contract.md) documents request and response rules.
[OpenAPI](docs/openapi-work.json) and TypeScript work types are generated from Nest
metadata with `pnpm contracts:generate`; `pnpm contracts:check` detects drift. This
artifact covers M4 work endpoints, not undocumented earlier endpoints.
The [simulation contract](docs/m5-contract.md) and generated
[billing OpenAPI](docs/openapi-billing.json) cover M5, including its signed raw
webhook entry. Billing UI types come from the same generated metadata.

The [M6 insight contract](docs/m6-contract.md) and generated
[dashboard/audit OpenAPI](docs/openapi-insights.json) describe three read-only
endpoints. Their UI types also come from Nest metadata, with the same contract
generation and drift checks.

## Dashboards and audit demonstration

Open **My dashboard** in an organization. Members and viewers see only active
work in their teams; owners and administrators see organization-wide work. The
cards show visible projects/tasks, UTC-overdue work and the full count of open
assignments. The list shows up to five of your open tasks, earliest due first.
Archived parents and deleted tasks are excluded. The plan summary reflects the
server's current entitlement policy, including paused growth and grace deadlines.

Owners and administrators can open **Administration** for current organization
membership, pending invitations and active-work totals. **Audit log** supports
exact action/resource/actor filters, inclusive UTC dates, page size and signed
keyset pagination. Use **Apply audit filters**, **Next page** and **First page**;
new activity appears on the first-page refresh. Audit results omit raw summaries,
private resource contents and actor names/emails. Ordinary members cannot access
the administrator endpoints, even by opening their URLs directly.

Switch organizations to compare permitted work. Private requests are cancelled
and their document cache is cleared on organization/principal transitions.
The audit table has a keyboard-focusable scrolling region on narrow screens;
forms have explicit labels and errors. Automated keyboard/axe checks at 360,
768 and 1440 pixels complement real-network journeys and do not establish WCAG
certification. Allocation limits are enforced separately by the server; a
dashboard count is not permission to create another resource.

## Simulated billing demonstration

Sign in as the organization owner. In Account, confirm your current password;
sensitive billing actions require confirmation within ten minutes. Open the
organization's Billing page, select **Simulate Pro checkout**, and wait for the
local checkout panel. Intent acceptance returns202 and does not change the plan.
Select **Simulate successful checkout**: only the signed inbox and worker's
canonical synchronization can confirm Pro. No card input or payment occurs.

The simulated portal offers payment failure, invoice paid, cancellation at period
end, reactivation and immediate cancellation. Payment failure retains Pro during
the first delinquency's 72-hour grace; repeated failures do not extend it.
Cancellation at period end keeps Pro while the synthetic subscription is active.
Immediate cancellation returns Free and preserves existing teams/projects/tasks.
Growth beyond the new limits is refused. A known-customer projection older than
24 hours freezes allocations even when no worker is running.

Checkout reservations survive unknown outcomes and generic idempotency expiry.
Workers reconcile every 15 minutes, use bounded retries and quarantine ambiguous
subscriptions or unmapped customers. Recovery must establish canonical simulator
truth; never clear a reservation manually to force another checkout. The local
replay command and its limits are documented in the simulation contract.

## Project skills

Seven local Codex skills live in `.agents/skills/`, with project rules in
[AGENTS.md](AGENTS.md). They cover architecture, bounded TDD milestones, RLS,
identity/RBAC, Stripe-test reliability, BFF/accessibility and verification.
They grant no push, merge, deployment or external security-testing permission.

Latest M7 local regression: **162 unit tests, 156 PostgreSQL tests, 81 native
Chromium cases and 81 container Chromium cases PASS**. Each browser suite includes
72 UI contract cases with selected mocked responses and9 actual network cases.
The clean immutable-source installation, three generated contracts, TypeScript,
lint, formatting, native production build and Linux ARM64 images passed.
Four exact sessions and tenant/team/role behavior survived restart; authenticated
backup/restore preserved schema, data and privileges in fresh targets.

The historical M7 seven-image scan was **PASS_WITH_ACCEPTED_EXCEPTIONS**: six images have no
detected High/Critical findings; two Caddy High findings remain visible under an
independently reviewed binary/configuration/topology binding expiring
2027-01-03T00:00:00Z. Trivy source secrets:0. Supplemental Gitleaks exited1 with
three deterministic offline fixture alerts independently confirmed as false
positives; no ignore rule was added. These results are not a clean-scan or
universal vulnerability guarantee. The current release gate does not accept
that former exception. A fresh scan is required for every candidate.

Evidence and the immutable runtime candidate are recorded in
[progress](docs/progress.md) and [M7 review](docs/reviews/m7-review.md). Billing stays
**SIMULATION-ONLY**. Linux AMD64 execution, remote GitHub Actions, external Stripe,
publication and deployment were not run. Existing development/unrelated containers
were preserved; the release image gate applies to the separate M7 profile.

## M7 local release profile

The separate `projet9-m7` profile builds fresh Linux images from the frozen
lockfile, serves HTTPS on3447 and preserves the existing development profile.
Web, API and worker have separate runtime inputs, nonroot/read-only filesystems,
capability restrictions and local-only networking. Provisioning/migration runs
explicitly in a separate one-shot image. No image is pushed by these tools.

```sh
pnpm containers:setup
pnpm containers:build
pnpm containers:up
pnpm containers:verify
pnpm containers:test
pnpm containers:scan
# Seed only once in the new synthetic local database:
node scripts/with-production-env.mjs demo:seed
node scripts/with-production-env.mjs acceptance:restart
# Fresh historical upgrade + authenticated restore into newly minted targets:
node scripts/with-production-env.mjs db:restore-drill
# Immutable local commit only; fresh dependencies, no copied node_modules/.env:
pnpm containers:clean-checkout <40-character-local-commit-SHA>
pnpm containers:down
```

The native isolated build remains a separate check: `pnpm build:isolated` copies
locked local dependencies into its own output tree. The Linux image build and
clean-checkout gate perform fresh installs; their evidence must not be conflated.
The restart acceptance uses actual Chromium HTTPS sessions and checks the same
principal/session IDs, a persisted write/comments, intermodule reads and tenant/
team/role boundaries before and after restarting only this profile's services.
It never resets authentication rate limits. Repeating browser and restart runs
within the same15-minute network window can correctly encounter429; wait for its
natural expiry rather than weakening limits.

See the [local demo](docs/runbooks/local-demo.md),
[operations runbook](docs/runbooks/operations.md),
[backup/restore runbook](docs/runbooks/backup-restore.md) and
[M7 acceptance contract](docs/m7-contract.md). Credentials, backups, logs, SBOMs
and scan/build receipts stay ignored in `.local/`, with sensitive artifacts0600.
Do not share them without redaction. Source and image checks fail closed on
missing/stale inventories or unresolved High/Critical findings. Any remaining
mandatory failure means M7 is incomplete, even when application tests pass.

For disposable integration runs, create a separate Compose project named
`projet9-audit` on a local Colima engine. Use a fresh generated environment,
replace its database port with 55619, and provision and migrate that database.
Run the test suite with `APP_MODE=test`, `AUDIT_DATABASE_PROFILE=isolated` and
`OPERATIONS_DOCKER_CONTEXT=<your Colima context>`. Reserve separate Mailpit
ports and use `https://localhost:3447` as the test demo origin. Before a backup
or restore in this profile, the container's PostgreSQL socket must observe
the same open session as the configured TCP endpoint.
