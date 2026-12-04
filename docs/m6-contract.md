# M6 dashboards, audit and accessible workspace contract

Authorization: M6 ONLY, branch `codex/m6-dashboards-audit`, based on exact main
`2ccba48ffe70d1273e9365593bab208226eba3c5`. Its tree equals approved M5
`0730f179430c236d9effd9fa791d34b01d77f846`. Existing branches/work preserved.
Local synthetic fixtures only. No external Stripe/provider service, offensive
test, deployment, push, PR, merge or M7. Coordinator reports main CI47336526446
SUCCESS; this chat verifies Git/base/tree, not that remote CI execution.

## Architecture and invariants

Keep browser -> HTTPS Caddy -> Next BFF -> private Nest modular monolith.
Add an InsightsModule for three GET endpoints already admitted by the BFF.
Next holds no DB credentials or business permission authority. All repositories
receive the authenticated tenant transaction; no independent/global SQL client.
Identity/session -> Org SHARE -> fresh membership/derived OWNER role precedes
every aggregate and cursor read. Admin means OWNER or ADMIN. No new SQL role,
schema or migration is expected. Existing forced RLS remains authoritative.

Reuse the exact work team-visibility SQL predicate from M4 rather than inventing
a second policy. OWNER/ADMIN see all organization work. MEMBER/VIEWER see only
their team work. Aggregate/count/list scope is applied before aggregation and
pagination. No cross-team totals, hidden IDs, titles, assignments or audit leaks.
Active work means non-archived team and project, and non-deleted task. DONE tasks
count in task totals/statuses but not overdue/open-assignment totals. Overdue
means dueDate strictly before the UTC calendar date at asOf and status != DONE.
Dashboard aggregate/list values should use one SQL statement snapshot; no
network call or repeatable-read upgrade. Capture the server clock after locks.

## Public API

All paths below are /api/v1/organizations/:org. JSON explicit DTOs/OpenAPI, UTC
ISO8601 timestamps, UUIDs, bounded outputs and no-store/private existing headers.
401 invalid session;404 unknown/nonmember org;403 nonadmin admin/audit reads;
422 invalid/unknown/duplicate query or cursor;503 dependency failure. These are
read-only endpoints and never require CSRF or change state.

GET /dashboard, all current members, no query parameters:

```text
{
  asOf: ISO,
  scope: 'VISIBLE_WORK',
  totals: { projects, tasks, overdueTasks, assignedToMe },
  taskStatuses: { TODO, IN_PROGRESS, DONE },
  myTasks: [{ id, projectId, title, status, priority, dueDate: DATE|null }],
  billing: {
    mode:'SIMULATION', plan:'FREE'|'PRO', growthAllowed,
    reason:'BILLING_STALE'|null, limits:{members,teams,projects},
    graceEndsAt:ISO|null, staleAt:ISO|null
  }
}
```

myTasks contains at most5 active non-DONE tasks assigned to this principal,
ordered dueDate ASC NULLS LAST, createdAt DESC,id DESC. assignedToMe counts all
such open assignments, not only the first5. No organization usage, membership
totals, operation IDs, customer/subscription IDs or private billing fields.
The shared clock-based entitlement resolver remains the billing authority.

GET /admin-dashboard, OWNER/ADMIN only, no query parameters:

```text
{
  asOf:ISO,
  scope:'ORGANIZATION',
  totals:{members,pendingInvitations,activeTeams,activeProjects,activeTasks,overdueTasks},
  taskStatuses:{TODO,IN_PROGRESS,DONE},
  billing:{mode:'SIMULATION',plan,growthAllowed,reason,limits,graceEndsAt,staleAt}
}
```

members includes all current memberships; pendingInvitations includes PENDING
unexpired invitations only. Billing management remains OWNER+recent reauth on
the existing billing API. Admin dashboard never exposes provider identifiers,
signing data, raw payloads or billing operation targets. No global user count.

GET /audit-events, OWNER/ADMIN only:

```text
query: limit?=25 (1..100), cursor?, action?, resourceType?, actorType?,
       fromDate?:DATE, toDate?:DATE
response: {items:[{
  id, createdAt:ISO, actorType:'USER'|'SYSTEM', actorId:UUID|null,
  action, resourceType, resourceId:UUID|null
}], nextCursor:string|null}
```

action is exact literal lowercase identifier1..80 chars (letters/digits/._-);
resourceType is exact identifier1..40 chars; actorType is USER or SYSTEM.
Date filters are inclusive UTC calendar dates, reject invalid/reversed dates.
Unknown, duplicate or nonstring parameters fail422. Cursor limit2048; stable
createdAt DESC,id DESC pagination retains PostgreSQL microseconds and UUID ties.
Sign/expire cursor with existing WorkCursor encoding (1h), bind user + public
session + organization + route/resource + normalized filters including limit.
Recheck admin rights even with a valid old cursor. Fresh reads cannot use rights
revoked while waiting on Org lock. Bound pages to the response byte budget.
The serialized JSON page including nextCursor must stay at or below500000 UTF-8
bytes (below the existing BFF1MiB response bound). Stop before the next row that
would exceed the budget and return a cursor at the last included row; do not
truncate audit facts or skip a row. If the first row alone cannot fit, return a
bounded503 AUDIT_ENTRY_TOO_LARGE without serializing its contents. Pagination
is live immutable-event keyset traversal, not a repeatable snapshot: newly added
events above the seek position do not appear in following pages; explicit First
page refreshes the current stream. Backdated lower events may appear naturally.
Never expose summary JSON, request IDs, emails, token/hash/credential/provider
fields, user-agent/IP or join private resource titles into audit output. Unknown
actor names are not invented. UI uses known action labels plus literal fallback.

## UI and accessibility

New pages /organizations/:org/dashboard (heading My dashboard), /admin
(Organization dashboard) and /audit (Audit log), all within existing protected
shell and principal/org query scope. Keep Overview & teams and existing routes.
Navigation shows My dashboard to members; Administration and Audit log to
OWNER/ADMIN only. Server always controls access to the direct routes/endpoints.

Use responsive statistic cards, readable status breakdown, My open tasks links,
UTC overdue explanation and confirmed billing/paused-growth notice with Billing
link. No new payment capabilities, local Pro inference or mutable state.
Audit has labelled exact action/resource/actor/date/limit filters, explicit Apply,
reset cursor on filter changes, Next page and First page with clear loading,
empty, unavailable403/404, retry and announced error states. Audit activity stays
inside an accessible scrolling region on small screens; avoid page overflow.

Private query keys include user/public session/org/filters; no persistent/shared
private cache. Keep abort+purge+full-navigation boundaries and reject delayed
previous principal/org data. Back/forward/old-tab/foreground tests are functional
synthetic navigation cases, no exploit reproduction. Keyboard focus, semantic
headings/labels/time, contrast, reduced motion and announced state; axe plus
manual keyboard at360/768/1440. No automatic WCAG certification claim.
Billing finish: clear quota/stale/over-limit wording and simulation status, avoid
calling a Pro quota conflict a Free conflict. Preserve version-conflict409/412
recovery flows and all M0–M5 browser journeys.

## Delivery ownership and gates

Backend author: apps/api/src/insights/**, shared visibility extraction in work/
repository.ts and work/visibility.ts only if needed, tests/unit/insights.test.ts
and tests/integration/insights.test.ts. No other existing API module edits.
UI author: new dashboard/admin/audit routes and insight components/client types,
workspace-navigation.tsx, application-provider.tsx, new UI CSS section,
organization-common quota message, tests/e2e/insights-ui.spec.ts. Use generated
insights DTO aliases when available. No existing billing domain behavior change.
Parent: AppModule wiring, metadata generation/artifacts, transport/contracts
tests, actual HTTPS journey, runtime orchestration, final regression/build/hash/
secret evidence, English docs and immutable local commits.
Independent reviewer: read-only design/source/exact SHA review, no edits/tests,
secrets or external targets. Authors coordinate before overlapping changes.

Capture actual missing-behavior RED before implementation; unit query/cursor/date
tests; actual PG organization/team/role aggregates, redaction/filter/pagination,
microsecond ties, session/filter/cursor binding, state exclusions and controlled
post-lock permission change; mocked UI contracts distinguished from actual HTTPS
dashboard/audit journeys. Full unit/PG/Chromium, type/lint/format/contracts,
isolated production build, source/contract blob proof, redacted secrets scans and
independent APPROVE on final immutable SHA. No M7 or publication afterward.
