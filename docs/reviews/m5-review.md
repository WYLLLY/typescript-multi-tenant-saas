# M5 local simulation review and verification

Scope: M5 only on `codex/m5-simulated-billing`, based on
`3fedf8db7d2a0161f1fc976c4e18c296e8df2338`. Synthetic fixtures, local PostgreSQL
and HTTPS only. No external Stripe service, payment or offensive testing.

## Independent source review

The independent read-only reviewer inspected billing admission, constrained SQL
roles, reservation FK, provider simulator, raw webhook ingestion, generation and
lease fencing, reconciliation, shared entitlements, generated contracts and UI.
The author did not approve its own changes. Final independent verdict:
**APPROVE** for immutable implementation candidate
`a96bc0ead29add4b17227b9fe87f83f946a59e39`, based on
`3fedf8db7d2a0161f1fc976c4e18c296e8df2338`. No remaining blocking issue was
identified. The reviewer independently checked the clean checkout and 173 source/
config/test blobs plus 2 public OpenAPI artifacts against the compiled snapshot.
Tests were executed by the parent; the reviewer examined that evidence read-only.

This report is recorded afterward in a documentation-only follow-up commit. Its
exact delivery SHA requires a separate independent confirmation, recorded with
the final evidence in ignored `.local/m5-commit-proof.json` and the handoff.
Implementation, migration, configuration, contract and test bytes must remain
identical to the approved and tested candidate.

Resolved findings and verification:

- Dirty generations invalidate older account leases; controlled fetch barriers
  prove a newer sync succeeds and the stale fetch cannot overwrite it.
- Busy/error sync requeue is serialized with apply under the organization lock;
  actual PG blocking and canonical completion leave one future reconciliation.
- Queue claims are locked and fenced completion is required atomically with
  projection/audit/follow-up. Apply-stage lease loss rolls back every side effect.
- Expired checkout/portal operations become terminal; reservations release only
  after canonical evidence. Unknown creation outcomes survive 24 hours and replay.
- Historical completed checkout actions bind their subscription and cannot
  mutate a replacement subscription. Ambiguous live subscriptions freeze growth
  and fail rather than selecting one arbitrarily.
- Inbox transients retry with bounded backoff/jitter. Expired tenth-attempt claims
  become failed; explicit scoped replay recovers failed or selected unknown events
  without assigning an organization from metadata or releasing reservations.
- Duplicate signature timestamps and malformed/stale/future/signed-invalid data
  are rejected offline. Provider success followed by inbox failure reuses the same
  durable synthetic event and does not repeat its side effect.
- Shared clock-based quotas cover every allocation/restore/invitation acceptance,
  with atomic rollback, observed post-lock downgrade and preserved existing work.
- Generated API contracts define UI types, nullable expiry and principal-dependent
  fields; scheduled cancellation reflects confirmed server state only.
- Local replay URL validation rejects remote destinations, query overrides,
  duplicate schema parameters and fragments before constructing clients.

## Executed evidence

All commands use the existing standalone Node24 runtime without global changes.

| Check                                                                | Result                                                     |
| -------------------------------------------------------------------- | ---------------------------------------------------------- |
| `pnpm test:unit`                                                     | PASS72/9files/2.37s                                        |
| `pnpm test:integration`                                              | PASS137 actualPG/11files/24.68s; background worker stopped |
| `pnpm test:e2e`                                                      | PASS59 Chromium/51.2s on isolated compiled runtimes        |
| `pnpm typecheck`, `pnpm lint`, `pnpm format:check`                   | PASS                                                       |
| `pnpm contracts:check`, Prisma validate/generate, `git diff --check` | PASS                                                       |
| `pnpm build:isolated`                                                | PASS, `.local/production-build-a5biGG`                     |
| Source integrity                                                     | PASS173 non-doc source/config/test hashes equal snapshot   |
| Redacted secret scan                                                 | PASS186 Git-eligible project files,1.21MB, no leaks        |
| Immutable implementation SHA independent verdict                     | APPROVE — a96bc0ead29add4b17227b9fe87f83f946a59e39         |

The browser total comprises 51 UI contract cases with selected mocked responses
and 8 actual network/transport/identity/organization/work/billing cases. The actual
billing journey has no response interception and covers reauth,202/PENDING,
OPEN/Free, signed projection/Pro, portal grace and cancellation, preserved teams,
quota/member denials and direct signed webhook deduplication/refusals.

Behavioral RED evidence is retained in progress. Some additional regression tests
first ran GREEN after fixes; they are not presented as retrospective TDD.

## Limits

Delivery is SIMULATION-ONLY. Stripe provider compatibility and external sandbox
workflows were NOT RUN by explicit scope and remain unverified. Dependencies were
copied locally, not freshly installed. Remote CI, image scans, restore drills,
deployment and M6 are outside this delivery. Automated accessibility success does
not establish WCAG certification. Local receipts are ignored and contain evidence,
not credentials; exact Git blobs must match the tested snapshot before handoff.
