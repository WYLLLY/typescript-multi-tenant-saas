# M4 independent review — APPROVE

Date: 2026-12-04. Reviewer: `m4_independent_review`, independent of the API and
UI authors. Review was read-only, defensive and local, without test execution,
secret access or external targets. Execution evidence below comes from the
parent/author, separately from the reviewer's static assessment.

## Reviewed scope and guarantees

Projects, tasks, plain-text comments, project lifecycle, scoped search/filtering,
signed keyset pagination, idempotent creates, optimistic versions, API contracts,
responsive UI and BFF additions. M3 was preserved and M5 was not begun.

- Every work query applies organization and current team authorization, including
  direct/nested IDs, list filters, assignees and comment ancestry. Directory
  visibility grants no work-content access. Viewers cannot write; comment edits
  require the author or organization administration after fresh authorization.
- Repositories require the authenticated transaction, without global clients.
  Identity/session -> Org -> optional intent lock -> team/project/task/comment
  ordering is preserved. Structural allocation/lifecycle/task deletion starts
  with Org UPDATE; ordinary edits use Org SHARE plus parent/resource locks.
  Task-number and quota changes, version increments and audit commit atomically.
- Create replay stores only a resource ID, returns its current authorized live
  DTO and never resurrects deleted content. Same-key comment creation serializes
  under a scoped transaction advisory lock; no duplicate insertion/audit.
- Cursor signatures bind user, organization, resource, filters and page limit,
  expire after one hour, and preserve PostgreSQL microseconds and ID ordering.
  Current rights are checked on every page. Full fields are preserved within
  a response byte budget; the cursor follows the last included row.
- Parent IDs are immutable through the M4 DTO/repository API. The existing
  database trigger enforces organization immutability; no broader DB parent-
  immutability guarantee is claimed.

## Findings and resolutions

- **Unicode validation:** installed validator Length treated presentation
  selectors differently from PostgreSQL character length. An actual HTTP RED
  returned HTTP 500 instead of 422 for a 320-code-point title. M4 now validates
  code points consistently across body/query fields, SQL bounds and schemas.
  Valid emoji boundaries and presentation-selector overflow are covered.
- **Unicode editing:** the UI's UTF-16 counts rejected a valid 5001-emoji
  comment. Actual browser RED observed no PATCH; code-point checks and doubled
  native UTF-16 caps fixed it. Positive 10000-emoji creation and overlength
  create/edit/title cases pass without truncation.
- **Search escaping:** the actual PG filter suite caught a JavaScript/SQL
  escape mismatch. Explicit `!` escaping now treats `!%_` literally, preserving
  backslash behavior and authorization. Assertions were retained.
- **OpenAPI accuracy:** strict unknown-field rejection, nonempty patches,
  integer limits, CSRF/Origin, idempotency/version headers, success ETags and
  Problem Details media/schema were aligned with runtime behavior. Field schemas
  come from backend metadata; the shared-parser policy adds strictness without
  duplicating DTO fields. Four public-artifact tests and generation checks pass.
- **Design requirements applied before closure:** duplicate comment creates,
  deletion-aware replay, multibyte response limits, NUL rejection and fresh team
  rights after waits have explicit tests. These are defensive invariants, not
  claims of discovered live vulnerabilities.
- **Review correction:** a pagination-button concern used an outdated excerpt.
  Frozen code already had `type="button"`. A new behavior test passed initially,
  proving project-choice pagination cannot submit task filters. No false RED or
  unnecessary production change was introduced.

The final reviewer found no blocking issue in the frozen code and returned
**APPROVE**, confirming the parent's final production replay and source
integrity evidence. No unresolved M4 blocking finding remains.

## Execution evidence and practical limits

| Check                                                            | Observed result                 |
| ---------------------------------------------------------------- | ------------------------------- |
| Full unit and public contract suite                              | 59 PASS / six files / 1.90s     |
| Full actual PostgreSQL 18 suite                                  | 102 PASS / eight files / 16.27s |
| Reproducible OpenAPI/TypeScript contract check                   | PASS                            |
| TypeScript, lint, formatting and whitespace                      | PASS                            |
| Isolated API/worker/Next standalone production build             | PASS                            |
| Full Chromium via HTTPS Caddy/BFF and isolated compiled runtimes | 42 PASS / 28.1s                 |
| Runtime/config/test source hash comparison                       | 116 SHA256 matches              |

Local Gitleaks scan: PASS, no leaks across 152 Git-eligible project files;
ignored credentials, dependencies and build/test artifacts were excluded.

The 42 browser cases comprise 35 UI contract cases with selected explicitly
mocked responses, three real transport cases and four actual identity/network/
workspace/work cases. The new actual work story exercises CRUD, search, filters,
pagination, keyboard status changes, conflicts, archival, deletion/redaction,
permissions and audit. Inert markup fixtures verify text escaping without
executing script payloads. Accessibility checks include keyboard and mobile axe;
they do not establish WCAG certification.

The final build lives in ignored `.local/production-build-iI9PFm`; the ignored
receipt records source hashes. Original `.env` and `.next`/`dist` were excluded.
Dependencies were copied locally with relative links preserved and checked to
resolve inside the snapshot. This is a separate build/output/dependency tree,
not a fresh dependency installation. A copied-workspace metadata warning remains
visible; automatic installation is disabled and offline mode is scoped to the
build. Prior failed build attempts were diagnosed as infrastructure failures.

The parent launched that exact snapshot, supplying local settings only through
the existing filtered launcher. It verified source hashes and no copied `.env`.
Only documentation changed afterward. No M4 remote CI, fresh-install portability,
provider integration, image scan or deployment is claimed. No push, pull request,
merge, publication or M5 work was performed. Stop at the local commit gate.
