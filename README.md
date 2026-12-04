# Workspace — TypeScript multi-tenant SaaS

A B2B workspace for organization-isolated teams, projects, tasks and comments.
Next.js provides the browser UI and BFF; a private modular NestJS API owns
authorization, sessions and business rules. PostgreSQL RLS protects organizations.
Stripe is exclusively in test mode; all demonstration data is synthetic.

## Current status

Local implementation in progress. M0–M2 passed their local acceptance and
independent reviews: tenant isolation, BFF, email verification, password recovery,
opaque sessions and encrypted durable email delivery. M3 organization/team/
invitation management passed its local acceptance and independent review.
M4 projects, tasks, comments, scoped search and pagination passed local acceptance
and independent review. Dashboards and Stripe billing remain planned.
See the evidence in
[progress](docs/progress.md) and the [implementation reference](docs/technical-plan.md).

This repository does not claim production readiness, HA or a security certification.

```mermaid
flowchart LR
  Browser --> Caddy[HTTPS edge]
  Caddy --> Web[Next.js UI / BFF]
  Web --> API[Private NestJS API]
  API --> PG[(PostgreSQL / RLS)]
  Worker[Durable email worker] --> PG
  Worker --> Mail[Local Mailpit]
```

## Local demo

Requires Node24, pnpm11.25.0 and Docker Compose. The current local edge profile
targets Colima/macOS (`host.lima.internal`) and binds development servers to
loopback. Runtime images are pinned by digest. No external credentials required.

```sh
pnpm install --frozen-lockfile
pnpm setup:local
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

## Project skills

Seven local Codex skills live in `.agents/skills/`, with project rules in
[AGENTS.md](AGENTS.md). They cover architecture, bounded TDD milestones, RLS,
identity/RBAC, Stripe-test reliability, BFF/accessibility and verification.
They grant no push, merge, deployment or external security-testing permission.

Latest M4 local regression: **59 unit/contract, 102 PostgreSQL integration and
42 Chromium browser cases PASS**, with an isolated API/worker/Next standalone
production build, typecheck, lint, formatting and reproducible contracts PASS.
The 42 browser cases include 35 UI contract cases with selected mocked responses,
three actual transport cases and four actual identity/network/workspace/work
cases. Evidence and independent review are in [progress](docs/progress.md) and
[M4 review](docs/reviews/m4-review.md). These results do not establish remote M4
CI, Stripe integration, a fresh dependency installation or deployment readiness.
