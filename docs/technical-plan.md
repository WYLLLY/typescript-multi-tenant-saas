# TypeScript multi-tenant SaaS — implementation reference

Status: local M0–M7 execution authorized on 2026-12-03 after independent
APPROVE of the BFF amendment. No push, merge or deployment authorized.
This document records the final chat plan and the accepted BFF corrections.
Implementation status and actual evidence belong to [progress](progress.md).

## Product and decisions

A professional B2B SaaS demo for organizations, memberships, teams, projects,
tasks and plain-text comments. Organizations are isolated; projects belong to
one team and are visible only to that team's members and organization admins.
English UI/README, email/password identity, opaque database sessions, Free and
fixed-price monthly Pro subscriptions per organization. Stripe TEST only.
No superadmin console, SSO/MFA, attachments, custom roles/workflows, WebSockets,
seat billing, real payments, production SLA, Kubernetes, broker or microservices.

Monorepo pnpm; Node 24 LTS, TypeScript strict, React 19, Next 16, Nest 11,
Prisma 7 (explicitly pinned; do not select a prerelease through latest), PG18.
Pin patches/lockfile and images at M1. Tailwind/Radix, RHF/Zod, TanStack Query;
backend DTOs/OpenAPI are the API authority and generate the TypeScript client.
Jest/Supertest or equivalent behavioral runner for backend, Vitest/Testing
Library for UI, Playwright/axe for browser, real PG for database guarantees.

## Architecture and accepted BFF contract

```mermaid
flowchart LR
  Browser --> Caddy
  Caddy --> Next[Next.js UI and BFF]
  Next --> Nest[Private NestJS API]
  Nest --> PG[(PostgreSQL 18)]
  Worker[Nest worker, same modules] --> PG
  Worker --> Stripe[Stripe TEST]
  Worker --> SMTP[Mailpit or SMTP]
  Stripe -->|signed POST /webhooks/stripe| Caddy
  Caddy -->|webhook exception only| Nest
```

`apps/web`, `apps/api`, `apps/worker`, shared contracts/UI/config packages.
Nest modules: identity, organizations/memberships, teams/invitations,
projects/tasks/comments, billing, audit, jobs and health/observability.
Controllers validate DTOs; services enforce business rules; repositories alone
use Prisma. Shared worker is a separate process of the monolith, not a service.

All browser `/api/v1` calls enter Next route handlers before Nest; Caddy never
routes ordinary browser API paths to Nest. Only `/webhooks/stripe` bypasses BFF
and verifies Stripe raw-body signature. Only Caddy is public in Compose/staging.
API/BFF internal origin and token are server-only. Nest validates BFF token and
then human session, permissions and CSRF independently. There is no second BFF
session, no DB/Prisma or domain authorization in Next.

Closed proxy: explicit route/method allowlist, fixed upstream origin, validated
segments, no caller URLs/path traversal, redirect manual, no mutation retries,
64KiB body bound, 10s timeout/abort, JSON-only mutations. Forward only known
session/pre-session cookies, content-type, CSRF, If-Match, Idempotency-Key,
validated requestId and validated public Origin. No client Authorization,
tenant/user headers, Host or X-Forwarded authority. Filter response headers,
status/content-type/ETag/Retry-After; known secure auth cookies only, never
upstream Domain or arbitrary cookies/redirects. SSR uses the same server-only
transport and the current request's cookies, never global mutable state.

Caddy replaces all caller network identity headers with its remote IP; BFF
relays validated `X-BFF-Client-IP` with its internal token, Nest trustProxy=false.
Missing edge IP receives a restrictive shared bucket and alert. No CDN/proxy
chain in V1; dev loopback direct mode cannot validate this deployment guarantee.

All private success/error responses: private,no-store; dynamic Next routes,
no shared SSR/fetch/CDN cache; Vary Cookie. Query keys include user/org/team/
filters, no persistence. Principal/org changes abort queries, clear state and
perform full document navigation. Auth changes broadcast without secrets;
foreground/pageshow revalidates user + public session ID, hides private UI
until verified, and pagehide hides BFCache snapshots. Context generation
rejects delayed previous-identity/organization responses. Org selection is URL
scoped per tab, not a mutable global session field.

## Data model and integrity

- Global identity: User(emailNormalized unique, passwordHash, verifiedAt,
  credentialVersion); Session(tokenHash unique, user, public ID, credential
  version, idle/absolute expiry, reauth/revocation); OneTimeToken(purpose, hash,
  expiry, usedAt); pre-session CSRF state; security events, rate limit state.
- Organization(id, slug unique, name, ownerUserId, version). Membership unique
  (organization,user), role ADMIN/MEMBER/VIEWER; membership existence is active.
  OWNER is derived from organization.ownerUserId, never a competing stored role.
- Team(organization,id,name,archivedAt,version), TeamMember(organization,team,user).
  Invitation(emailNormalized,role,tokenHash,status,expiry,inviter); one pending
  invitation per organization/email; only OWNER invites/promotes ADMIN.
- Project(organization,id,team,title,key,description,active/archived,version),
  Task(organization,id,team,project,number,title,description,status,priority,
  dueDate,assignee,creator,deletedAt,version), Comment(organization,task,author,
  body,editedAt,deletedAt,version). Plain text only, no HTML/attachments.
- AuditEvent(organization,actor type/id snapshot,action,resource type/id,
  allowlisted change summary,requestId,createdAt), append-only to runtime.
- BillingAccount(unique organization/customer/subscription,plan,status,periodEnd,
  delinquencySince,lastSyncedAt,generation,leaseFence); BillingOperation durable
  intent/reservation/requestHash/idempotencyKey/provider refs/state/result.
- WebhookInbox(control plane, account/mode/event uniqueness, status, lease,
  attempts); OutboxJob durable email/billing jobs with encrypted sensitive
  payloads; IdempotencyRecord(actor/org/route/key/hash/result,24h).

UUIDs, timestamptz UTC; dueDate is a calendar date. Composite tenant FKs on all
tenant relationships; organization ID and project team immutable V1. Task's
project and assignee must belong to its team/org. Index tenant/filter/sort/ID;
checks for statuses, lengths, versions; partial uniqueness for pending invites.
Owner FK (organization,ownerUserId)->Membership is deferred to commit. Creation
org/owner/audit and ownership transfer are atomic; old owner becomes ADMIN;
owner cannot leave/remove self without transfer. No hard-delete account/org V1.

Before removing Membership/TeamMember, explicitly unassign tasks with version++,
updatedAt and audit in same transaction; RESTRICT FKs refuse forgotten cleanup.
Historical authors reference global identity with display snapshots. Archive
team archives its projects atomically; restoring team does not restore projects.
Restore requires quota; archived parents forbid ordinary child writes. Removing
organization/team access remains allowed as a structural revocation exception,
including task unassignment/version/audit; adding members and editing archived
team metadata remain forbidden. Task
and comment deletion are logical; comment tombstones never expose removed body.
All automatic changes maintain version/audit. Raw custom Prisma migration SQL
owns RLS, helper functions, grants and deferred constraints; no staging db-push.

## Tenant isolation and concurrency

Shared database/schema with non-null organization IDs, ENABLE/FORCE RLS USING
and WITH CHECK. Runtime is non-owner, NOSUPERUSER/NOBYPASSRLS, no DDL/TRUNCATE/
SET ROLE. Tenant policies require matching local context and active Membership.
Team authorization is enforced in Nest for every object and derived query.

M3 directory contract: organization members may read team names, lifecycle
metadata and rosters containing only member IDs/display names, including teams
they have not joined. These endpoints expose no email, work content or work
aggregate. Organization scope is always enforced. Project/task/comment content
and its search/aggregates require team membership or organization administration
when delivered in M4.

TenantUnitOfWork uses interactive Prisma READ COMMITTED. Validate/lock identity
and session, set_config user/org transaction-locally, acquire organization lock,
then freshly read permissions/parents. Every tenant repository uses tx; no
global tenant client access, context leakage through pool or network in tx.
Audited fixed-SQL helpers cover membership recursion, own-org directory, first
owner creation and invitation resolution. SECURITY DEFINER owners are NOLOGIN
with only needed table grants, fixed search_path, no dynamic SQL or arbitrary
caller-supplied user authority. Runtime cannot adopt helper owners.

Separate constrained worker SQL role/policies handle billing under system actor,
organization from validated job, no project/task/comment access. Queue discovery
does not grant broad tenant business access. RLS protects org boundaries and
query mistakes; it does not sandbox a fully compromised trusted backend.

Lock order identity/session -> organization -> membership -> resource. Ordinary
writes take organization SHARE; rights, quotas, ownership, team changes and
parent lifecycle take UPDATE from entry, never upgrade. Re-read authorization
after waiting. Revocation waits for previously authorized writes; after commit
no newly authorized write succeeds. Reads do not retract already delivered data.
If-Match required for edits/lifecycle (428 missing,412 stale); atomic version
predicate prevents lost updates. Retry only bounded DB deadlock/serialization
failures without external side effects. Deterministic race barriers in tests.

## Authentication and permissions

Email normalize trim/lowercase, no Gmail rewriting. Argon2id maintained library,
calibrated cost and bounded CPU concurrency; password15–128 no silent changes.
Opaque32-byte random session tokens stored hashed, __Host-session HttpOnly
Secure SameSite=Lax Path=/ noDomain. Idle24h, absolute7d; role/org not cached in
session. Verification24h, reset30min, invitation7d, one-time hashes. Email links
GET landing then explicit POST, no analytics/referrer/token logging. Verify
before tenant use. Login Argon2 outside tx then lock User and recompare verified
credentials/version before session insert. Reset consumes token and revokes
sessions/increments credential version atomically. Generic anti-enumeration
responses; IP/account-hash rate limit. Email immutable V1. Logout current/all,
session list/revoke; password reauth within10min for billing/ownership/password.
Session touch after business locks release, throttled5min, conditional update
only unrevoked/unexpired matching version bounded absolute expiry; no upsert.
Reauth takes Session UPDATE upfront. Synchronizer CSRF session/pre-session and
exact configured PUBLIC_ORIGIN for mutations at BFF and API; webhook only exempt.

OWNER all+admin roles/billing/ownership. ADMIN all projects and ordinary members/
invitations/teams/audit, cannot control owner/admin/billing. MEMBER manages work
inside own teams, edits/deletes own comments; VIEWER reads own teams. OWNER/
ADMIN moderate comments. Everyone manages own sessions/leaves org except owner
until transfer. Invite acceptance requires verified matching email and valid
token; organization membership first, team assignment separate. All searches,
counts, dashboards, assignable-user suggestions use identical authorization.
Audit only admins; directory names/IDs to members, email only administrators.

## API and UI

REST `/api/v1`: auth register/verify/login/forgot/reset/csrf/logout/all/reauth/
sessions; me and own organizations; organizations/ownership; members; invitations
and accept; teams/members/archive/restore; projects/archive/restore; tasks and
comments; personal/admin dashboard; audit; billing state/checkout/portal/operation.
UUIDs, JSON and UTC ISO8601. Whitelist DTOs reject unknown fields/mass assignment.
Title<=160,description/comment<=10000,body<=64KiB. Task TODO/IN_PROGRESS/DONE
with free transitions, priorities LOW/MEDIUM/HIGH. Error Problem Details adds
code,requestId,field errors; 401 session,403 action,404 out-of-scope/unknown,
409 quota/invariant/idempotency mismatch,412/428 version,422 DTO,429 Retry-After,
503 dependency. ETags and explicit public DTOs, not Prisma serialization.
Create idempotency actor/org/route scope24h; current rights checked on replay,
no new allocation. Billing intent lives longer than generic cache.

PostgreSQL pg_trgm bounded q search on work titles/descriptions; filter team/
project/status/priority/assignee/dueDate. Authorization precedes ranking/count/
pagination. Keyset createdAt DESC,id DESC,25default100max; signed cursor bound
to user/org/filters. No Elasticsearch or global total-count leaks.

UI: auth/onboarding/org switch/my-work, teams/projects, task table+keyboard
Kanban alternative, detail/comments, sessions, invitations/members, admin stats,
audit and billing/quota/operation state. Shared shell/dialog/form/toast/status
primitives. Loading/empty/error/403/404/412/409/payment-pending supported.
Optimism only reversible simple tasks; billing/permissions wait server. Target
WCAG2.2AA keyboard/focus/contrast/labels/announced errors/reduced motion and
360/768/1440 layouts; axe plus manual keyboard, not an automatic compliance claim.

## Billing test and durable workers

Free5members (valid pending invitations reserve seats),2active teams,3active
projects. Pro29EUR/month TEST,50members,20teams,100projects; no task quota. Price
IDs server allowlist. One customer/org; at most one non-terminal subscription
initiated by app. Reserve BillingOperation durably under org lock before network;
stable operation keys for customer/Checkout; no retry blind on unknown result.
Reservation persists while Checkout open/operationUNKNOWN/subscription live.
Reuse existing operation; only provider proof of expiry/absence permits another.
Handle remote success/local failure and idempotency window expiry explicitly.
Portal payment/invoices/cancel/reactivate only; fixed return URLs; browser
success never activates Pro. No card storage, keys/live events forbidden.

Active known price=>Pro; no trial. past_due grace72h from first transition,
not extended by duplicates; otherwise ineligible states=>Free. Cancel-at-period-
end remains Pro while active. Downgrade preserves data, blocks growth in over-
quota dimensions. Snapshot stale24h freezes growth; work on existing data stays.
Pure EntitlementsResolver(snapshot,serverClock) runs at EVERY new allocation/
restore/invite/accept and dashboard; now>=deadline applies even without worker.
Replay of existing successful creation does not consume quota again.

Stripe SDK verifies raw body/signature/freshness5min/mode/schema. Inbox durable
commit then200; duplicates200,bad signature400,DBdown503. Events checkout complete,
subscription create/update/delete,invoice paid/failed mark dirty; mapping local
customer->org required, unknown quarantined/rechecked, metadata alone insufficient.
Worker pg SKIP LOCKED,lease60s,heartbeat20s,fencing and generation. Fetch current
Stripe subscription/invoices outside tx; apply only if valid fence+generation,
otherwise discard/refetch. No event.created ordering. Handle old subscription
events and duplicate external subscriptions via quarantine/alert, not arbitrary
selection. Transactional state+audit+jobs; no duplicated effects for unchanged
state. Reconcile15min,backoff+jitter10attempts then failed/alert/replay runbook.
Emails at-least-once (SMTP success/crash can duplicate), tokens remain one-time.
M5 execution amendment (explicit user scope, 2026-12-04): verification and runtime
for this milestone use local/CI simulation and synthetic data only. No real
Stripe service (including its external TEST service), live key, purchase or
deployment is authorized. The former real-sandbox acceptance gate is deferred
outside this authorized M5 delivery, not counted as passed. M5 may be accepted as
SIMULATION-ONLY when all local gates pass; real provider compatibility remains
unverified. Do not request provider credentials or infer real Stripe correctness.
Existing Stripe webhook signature verification may run offline on synthetic bytes.

## Threat model and operations

Protect tenant data, identities/tokens, billing authority, audit, build secrets
and backups. Boundaries browser/edge/BFF/API/DB, identity/tenant, orgA/B, teams,
worker/provider and CI/release. Defensive tests: IDOR nested IDs; roles/mass
assignment; CSRF/fixation/reset/invite replay; brute force; XSS; SQL injection;
tenant caching; concurrent quota/revocation/owner; webhook replay/order/forgery;
stale worker; remote success/local failure; log and backup leakage; malicious PR.
Treat these as threats to test, not discovered vulnerabilities. Residual trusted
backend/DBadmin compromise and single-VM availability are explicit, no SLA/HA.

Compose Caddy/web/api/worker/PG/Mailpit locally; staging same VM Linux topology,
PG persistent non-public volume, SMTP and encrypted external backups. Nonroot
multi-stage images, cap-drop/read-only where feasible. Runtime credentials
separate from one-shot migrator, no automatic startup migrations. Expand/migrate/
contract; rollback compatible app image or forwardfix; backup before changes.
Daily encrypted backups7d, staging targetRPO24h/RTO4h measured by restore drill.
Pino structured requestId/redaction, OpenTelemetry no secrets/tenant payload;
latency/errors/pool/locks/jobs/inbox/billing stale metrics without high-cardinality
PII labels. Alert oldest inbox5min,worker heartbeat2min,backup26h,error>2%5min
with significant sample. Audit append tx with mutation (failure rolls back),
90d retention,technical logs30d,webhook minimal payload7d+dedupe IDs90d. Dedicated
maintenance privilege only purge. Readiness DB/migrations/essential RLS/grants,
liveness independent; Stripe/SMTP outage degrades their paths not whole app.

GHA lint/typecheck/unit/contracts -> actualPG migrations/grants/RLS/races ->
builds -> Compose Playwright/axe -> secrets/SCA/images. Pinned action SHAs,
least privileges, untrusted PRs no secrets/no pull_request_target execution;
images by digest/SBOM, documented High/Critical exception policy. CI definitions
may be authored locally but never claim remote execution without evidence.

## Milestones and acceptance

Each: acceptance -> behavioral RED -> minimal GREEN -> refactor -> full relevant
regression -> independent review -> next. Infra failure is not RED. No test
weakening or false skips. Use realPG for privileges/RLS/FKs/pools/locking.

| ID  | Deliverables and invariants                                                                         | Required verification/acceptance                                                                                                                                                                                                                                                |
| --- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M0  | Reference plan, ADRs/diagrams/contracts, threat/RBAC/billing/test strategy, local skills and AGENTS | Independent design APPROVE; no runtime claim; all critical decisions recorded                                                                                                                                                                                                   |
| M1  | Monorepo, pinned tools, Compose/CI, roles/migrations/RLS/helpers/UoW, closed BFF                    | Unit config/transport; actualPG clean migration/roles/CRUD RLS/context/reset/pool/FK; BFF route/method/body/timeout/origin/SetCookie/API-direct refusal; health HTTPS E2E; malformed context and missing privileges fail closed                                                 |
| M2  | Auth/verification/reset/reauth/sessions/CSRF, email outbox+worker                                   | Unit TTL/normalization; PG login-reset/replay/touch/revoke/lease races; browser Mailpit signup->verify->login->reset->old cookie denied; secure cookie/origin/IP spoof budgets; generic errors; no resurrection/deadlocks                                                       |
| M3  | Org/team/member/invite/ownership/Free quotas/audit and minimal UI                                   | Unit RBAC/quota; PG last-seat accept/revoke, owner transfer/removal, blocked tx then revoked permissions, unassignment version/audit; browser A/B four roles invite/team; no fresh mutation after committed revocation, expired-invite timestamp enforced                       |
| M4  | Project/task/comment CRUD+archive/search/filters/keyset/ETag+UI                                     | Unit validation/transitions; PG nested/team IDOR/assignee/oldETag/search aggregates; deterministic edit/archive,comment/delete,create/archive both orders; E2E full work journey keyboard; no stale edits or cross-team visibility                                              |
| M5  | Local SIMULATION Checkout/Portal/inbox/projection/resolver/reconcile/replay                         | Unit state/clockboundaries; PG duplicate/order/stalelease/fence/unknown/concurrent Checkout/remote successlocalfail; actual HTTPS simulated E2E pending-confirmed-Free; isolated build, secrets scan and exact-SHA independent APPROVE; real provider NOT RUN by explicit scope |
| M6  | User/admin dashboards/audit/billing and responsive/accessibility polish                             | Component forms/errors; scoped aggregate/redaction tests; real browser keyboard/axe360/768/1440,409/412,principal/org changes/back/oldtab/delayed response; no serious/critical axe or private-cache leak                                                                       |
| M7  | Hardening/images/CI/runbooks/README/demo/final review                                               | Dangerousconfig unit; migration upgrade+restore+RLS/readiness tests; fresh setup demo A/B+Stripeprofile; all mandatory suites pass, no unresolved High/Critical; missing required checks prevent completed claim                                                                |

The explicit M5 execution amendment above supersedes its original real-provider
acceptance gate. M5 completion is SIMULATION-ONLY; external provider verification
remains deferred and unverified. Stop at the independently approved immutable
local M5 commit; M6 and all remote actions require separate authorization. Record
actual commands, outputs and evidence.

## README and reproducible demo

English README: purpose, delivered vs planned, prerequisites/locked versions,
environment names without secrets, setup/migrate/seed/dev/test commands, diagrams,
roles/quotas/API, synthetic accounts, real-vs-simulated Stripe profile, security
boundaries/limits, backup/restore/replay/incident runbooks and factual results.
Seed orgA/B, different teams, shared user and owner/admin/member/viewer. Demo:
onboarding->invite/team->project/task/comment->cross-scope denials->stale edit->
audit->Stripe TEST (when configured). Offline core after dependencies/images;
real billing requires network/test account, never seeded fake success presented
as provider-verified. Destructive reset explicit and local-demo guarded.

## Primary technical references

- https://nextjs.org/docs/app/guides/backend-for-frontend
- https://nextjs.org/docs/app/guides/authentication
- https://www.prisma.io/docs/orm/v7/prisma-client/queries/transactions
- https://www.postgresql.org/docs/18/ddl-rowsecurity.html
- https://docs.stripe.com/webhooks
- https://docs.stripe.com/api/idempotent_requests
- https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
