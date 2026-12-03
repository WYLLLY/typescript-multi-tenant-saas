# M3 independent review — APPROVE

Date: 2026-12-03. Reviewer: `m1_independent_review`, independent of the API/UI
authors. Entire review was read-only, defensive and local: no reviewer test
execution, secret access or external security targets. Execution evidence below
was produced by the parent/author and is distinguished from static review.

## Scope and resolved findings

- **Medium architecture blocker:** OrganizationsService initially contained
  Prisma/SQL directly, violating the accepted service/repository contract.
  OrganizationsRepository now contains scoped reads/writes, narrow helper calls,
  counts, audit and idempotency persistence. It has no client/global transaction;
  every operation requires its caller's transaction. The service retains RBAC,
  quota/version/lifecycle decisions, authenticated UoW and action ordering.
  Existing acceptance assertions were preserved during this refactor.
- **Invitation expiry proof:** added an actual PostgreSQL barrier. Acceptance
  starts with a valid invitation, waits on an observed organization lock, the
  fixture commits expiry before releasing the lock, and acceptance returns HTTP 400
  without membership or acceptance audit. No sleep-based clock guess.
- **Structural schema:** Task.assigneeTeamMember now explicitly declares
  `onDelete: Restrict`, matching reviewed SQL. Custom migrations remain the
  authority for deferred FKs, RLS, checks and unsupported indexes.
- **Directory contract clarified:** team names/lifecycle metadata and rosters
  of IDs/display names are visible to organization members, including non-team
  members. No email, work content or aggregates are exposed by those endpoints.
  Foreign organization and nested IDs return HTTP 404. M4 work content will require
  team membership or organization administration.
- **Archived-team revocation clarified:** removing access is an intentional
  structural exception, with task unassignment/version/audit. Adding members or
  ordinary edits remain blocked; restoring a team does not restore its projects.

Frontend review found no remaining blocker in principal/org/team query keys,
full navigation and cancellation, manual idempotent retry, version headers,
server authority, confirmation dialogs or fragment-only explicit invitation POST.

## Final verdict and execution gate

**APPROVE for M3.** No unresolved blocking finding identified within RBAC,
organization isolation, quotas, idempotency, ownership, invitations, audit or
private-cache boundaries. The reviewer required final regression after the
refactor before closure. The parent then completed it:

| Check                                            | Result                |
| ------------------------------------------------ | --------------------- |
| Unit                                             | 51 PASS / four files  |
| Actual PostgreSQL 18 integration                 | 81 PASS / seven files |
| API/worker/Next standalone production build      | PASS                  |
| TypeScript, lint, formatting                     | PASS                  |
| Chromium through HTTPS Caddy / compiled runtimes | 24 PASS               |
| Prisma validation / client generation            | PASS                  |
| Eligible-file Gitleaks scan / whitespace diff    | PASS                  |

The 24 browser cases comprise 18 UI contract cases with selected explicitly
mocked responses, three real transport cases and three actual identity/network/
workspace cases. The new real workspace case covers four roles, Mailpit
delivery, explicit acceptance, Alpha/Beta isolation, quota conflict, archival,
reauthentication and ownership transfer. Automated accessibility success does
not establish WCAG certification.

M4 was not begun. No push, pull request, merge, deployment, Stripe-provider
verification or remote CI execution was performed by this M3 delivery.
