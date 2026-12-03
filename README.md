# Workspace — TypeScript multi-tenant SaaS

A B2B workspace for organization-isolated teams, projects, tasks and comments.
Next.js provides the browser UI and BFF; a private modular NestJS API owns
authorization, sessions and business rules. PostgreSQL RLS protects organizations.
Stripe is exclusively in test mode; all demonstration data is synthetic.

## Current status

Local implementation in progress. M0 architecture and BFF design were approved
by an independent reviewer. M1 foundation has passing unit/database tests and a
real HTTPS browser path; milestone review is still pending. Authentication,
workspace management and billing are not yet delivered. See the evidence in
[progress](docs/progress.md) and the [implementation reference](docs/technical-plan.md).

No changes have been pushed, merged or deployed under the current authorization.
This repository does not claim production readiness, HA or a security certification.

## Local foundation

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
# Keep pnpm dev and the isolated Compose dependencies running:
pnpm test:e2e
```

Integration tests use actual PostgreSQL18 and constrained runtime roles. Browser
tests enter HTTPS Caddy -> Next.js BFF -> NestJS, including negative requests.
RED/GREEN evidence and missing checks are recorded, not inferred from coverage.

## Project skills

Seven local Codex skills live in `.agents/skills/`, with project rules in
[AGENTS.md](AGENTS.md). They cover architecture, bounded TDD milestones, RLS,
identity/RBAC, Stripe-test reliability, BFF/accessibility and verification.
They grant no push, merge, deployment or external security-testing permission.
TypeScript B2B multi-tenant SaaS — repository setup and project skills; application not implemented.
