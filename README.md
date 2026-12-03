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
Projects, tasks, dashboards
and Stripe billing remain planned. See the evidence in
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
pnpm test:unit
pnpm test:integration
pnpm build
# Stop pnpm dev before starting the compiled API/worker/Next standalone:
pnpm start
# In another terminal, with Compose dependencies still running:
pnpm test:e2e
```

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
Free limits are five members including valid pending invitations and two active
teams. All permissions and limits are enforced by the API, independently of UI
controls. Email links carry one-time tokens in fragments and require a POST.

## Project skills

Seven local Codex skills live in `.agents/skills/`, with project rules in
[AGENTS.md](AGENTS.md). They cover architecture, bounded TDD milestones, RLS,
identity/RBAC, Stripe-test reliability, BFF/accessibility and verification.
They grant no push, merge, deployment or external security-testing permission.

Latest M3 local regression: **51 unit, 81 PostgreSQL integration and 24 Chromium
browser cases PASS**, with API/worker/Next standalone production builds,
typecheck, lint, formatting and eligible-file secret scan PASS. The 24 browser
cases include 18 UI contract cases (selected API responses explicitly mocked), three actual transport
cases and three actual identity/network/workspace journeys. These results do
not establish remote CI, Stripe integration or production deployment readiness.
