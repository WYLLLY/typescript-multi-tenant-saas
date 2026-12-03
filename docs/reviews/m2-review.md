# M2 independent review — APPROVE

Reviewer: `m1_independent_review`, independent of API/frontend/worker authors,
read-only, defensive synthetic local scope. No reviewer test execution or access
to secrets/external services. Date:2026-12-03.

## Findings and resolution

- **High: orphaned Argon dummy-hash rejection.** First verification of an existing
  account under four occupied Argon slots created a rejected dummy promise that
  was never awaited. A real child-process RED observed one unhandled rejection.
  Existing-account verification no longer creates the dummy; unknown-account
  verification immediately awaits it. Six identity unit cases prove bounded429,
  zero orphaned rejections and recovery. No limit disabled.
- **Medium: concurrent identity proofs.** Prior tests were mostly sequential.
  Added real PostgreSQL wait-state/barrier tests for one-time reset consumption,
  logout-all/revocation across two sessions, tenant request blocked behind User
  revocation and touch blocked behind revocation without resurrection. No fixed
  sleep assumptions. Full regression passed after additions.
- Frontend race was reproduced without weakening assertions: await cancellation
  before fetching a fresh principal; revalidate on Login hydration to catch an
  auth broadcast missed before JS loaded. Old identity responses stay hidden.

## Final verdict

**APPROVE for M2**, conditional on the author's final full build/regression.
No other blocking M2 finding identified. Reviewer inspected opaque sessions,
CSRF/Origin, credentials-after-lock checks, SQL privilege separation, encrypted
outbox, SMTP outside transactions, lease fencing and principal navigation.

The final required replay then completed:48unit,59PGintegration,14browser tests
PASS; typecheck/lint/format and API/Next/worker builds PASS. Browser tests ran
against compiled local API/worker/Next standalone behind actual HTTPS Caddy.
Two browser cases use actual Mailpit/network-header boundary; nine auth UI cases
use explicitly mocked responses; three are real foundation transport cases.
No Stripe/production/remote-CI validation is implied by these results.
