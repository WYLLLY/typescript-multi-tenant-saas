# M6 dashboard, audit and accessibility review

Scope: M6 only, `codex/m6-dashboards-audit`, based on exact main
`2ccba48ffe70d1273e9365593bab208226eba3c5`. Local synthetic PostgreSQL and HTTPS
fixtures; no external Stripe service, offensive testing, deployment or M7.

## Independent source review

An independent read-only reviewer inspected the complete backend/frontend and
focused tests. No blocking finding remains at the source-review checkpoint.
The reviewer did not edit files or execute tests. Final independent verdict:
**APPROVE** for immutable implementation candidate
`8fb8849af52e3532f7be79beefa42eb496159afe`, based on
`2ccba48ffe70d1273e9365593bab208226eba3c5`. The reviewer independently checked
that 193 source/config/test blobs plus 3 public OpenAPI artifacts equal the tested
compiled snapshot, with a clean checkout and no blocking finding.

This report is recorded afterward in a documentation-only follow-up commit. Its
exact delivery SHA receives separate independent confirmation in the ignored
`.local/m6-commit-proof.json` receipt and final handoff; implementation, migration,
configuration, contract and test bytes must remain identical.

Verified design and implementation boundaries:

- Organization/session locks precede fresh derived role and team authorization.
  Dashboard counts, status totals and assignments use the same work visibility
  predicate as direct reads, before aggregation, in one SQL statement snapshot.
- Active-work exclusions and server UTC overdue/grace/stale policy are explicit.
  The clock is captured after lock waits; ordinary reads do not upgrade locks.
- Only current OWNER/ADMIN can read organization administration or audit.
  Controlled PostgreSQL lock barriers prove post-wait membership/team/admin
  revocation is respected, including requests carrying an old audit cursor.
- Audit exposes an explicit minimal projection, no raw summaries/PII or private
  resource contents. Exact filters validate dates and duplicate/unknown fields.
  Signed 1-hour cursors bind user/public session/org/route/all filters/limit and
  preserve microsecond/UUID ties. Pagination is live keyset, not a snapshot.
- Audit JSON including cursor is bounded to 500000 UTF-8 bytes. SQL suppresses
  oversized legacy fields and a first oversized row returns bounded 503 rather
  than truncating, skipping facts or exceeding the BFF response bound.
- Generated DTO aliases and a defined session cookie scheme match OpenAPI.
  Protected pages use principal/session/org/query-scoped private caches; document
  transitions cancel/purge, including delayed replies, back and old tabs.
- Responsive semantic cards, forms and focusable audit table support keyboard
  actions. Billing summaries use the confirmed clock-based server policy;
  unconditional Free quota labels were replaced with current-plan guidance.
- Shared work visibility was extracted without changing its SQL semantics.
  The optional review suggestion to omit unused descriptions from materialized
  tasks was applied and included in full PostgreSQL regression. No schema,
  grants, package dependencies or provider behavior changed in M6.

## Executed evidence

Commands use the existing standalone Node24 runtime; no global settings changed.

| Check                                                               | Result                                                               |
| ------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `pnpm test:unit`                                                    | PASS — 81 tests / 11 files / 2.74s                                   |
| `pnpm test:integration`                                             | PASS — 150 actual PG tests / 12 files / 28.55s                       |
| Focused browser replay                                              | PASS — 31 tests / 33.7s, including actual insight journey 10.0s      |
| Quota-text regression replay                                        | PASS — 2 tests / 5.8s                                                |
| TypeScript, lint, formatting, three generated contracts, whitespace | PASS                                                                 |
| Isolated production build                                           | PASS, `.local/production-build-1Fun5G`                               |
| Source integrity                                                    | PASS — 193 source/config/test hashes plus 3 public OpenAPI artifacts |
| Complete Chromium replay                                            | PASS — 81 Chromium / 1.0m on final isolated snapshot                 |
| Redacted secret scan                                                | PASS — 209 Git-eligible files / 1.38MB / no leaks                    |
| Immutable implementation verdict                                    | APPROVE — 8fb8849af52e3532f7be79beefa42eb496159afe                   |

Observed missing-behavior REDs are recorded in progress: missing dashboard API,
missing dashboard UI, undefined cookie scheme and misleading fixed Free labels.
Additional regression cases that first ran GREEN are not retrospective TDD.

The first full browser replay had 79 PASS / 2 obsolete text assertions. After their
exact wording was aligned, the focused cases passed. A second full replay then
had 76 PASS / 5 local authentication429 failures from accumulated repeated runs. The
application's IP budgets and security checks remain intact; no counter reset,
allowance increase or weakened assertion is used. After natural budget renewal, the final single complete run passed all 81
cases on the unchanged isolated snapshot. No rate counter was reset and no
threshold or assertion was weakened.

## Evidence limits

Keyboard and axe checks at 360/768/1440, plus visual screenshot inspection, are
executed checks and do not establish WCAG certification. UI contracts explicitly
mock selected responses; the separate actual insight journey has no response
interception and covers four roles, team/org aggregates, a real audited edit,
seven distinct event IDs across 5+2 pages, First-page restoration, filters, empty
results, billing navigation and keyboard/axe layouts.

Dependencies were copied locally, not freshly installed. Remote CI, external
provider verification, image scans, restore drills, release/deployment and M7
remain outside this delivery. Final ignored receipts must bind the candidate's
Git blobs to the tested build and executed evidence before handoff.
