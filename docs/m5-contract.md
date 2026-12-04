# M5 local billing simulation contract

Authorization: M5 only from main3fedf8db7d2a0161f1fc976c4e18c296e8df2338,
branch codex/m5-simulated-billing. Local/CI synthetic simulation only. No external
Stripe TEST/live service, purchase, provider API key, exploit reproduction, push,
merge, deployment or M6. Real-provider verification is explicitly deferred by
user instruction. Completion means SIMULATION-ONLY, never verified Stripe billing.

## Runtime and trust boundaries

Keep the modular monolith, existing BFF and worker process. Add BillingProvider
port and a durable local simulator with provider truth separated from application
billing projection. No adapter may contact an external service. Offline Stripe
SDK signature construction/verification on synthetic events is permitted; no
Stripe API client calls or real card inputs. Label every UI/provider view and
receipt SIMULATION, no payment. A browser return never grants Pro.

Use constrained SQL principals. Tenant API reserves intent within its authenticated
transaction; billing worker changes billing projections under system actor and
organization lock; queue role discovers control-plane jobs/inbox; a narrow webhook
role ingests events without business access; simulator storage has its own role.
No worker may read projects/tasks/comments/users or fabricate human membership.
All new grants/policies/helper owners are explicit and tested with actual PG.

Global customer lookup is a fixed-SQL minimal security-definer helper, not a
metadata-based org assignment. Provider simulator records are not billing
entitlements. API obtains owner authority before simulator actions; simulator
changes emit signed synthetic events through the same signature-verifying inbox
service. Real HTTPS webhook ingress is verified separately through Caddy.

## User API and UI

Under /api/v1/organizations/:org:

- GET /billing: current member sees simulation mode, effective plan/status,
  growthAllowed/reason, limits, grace/stale deadlines and lastSyncedAt. Only
  owner/admin may see organization usage totals; only owner manages billing.
  Never expose provider credentials, raw event bodies or cross-team work totals
  to ordinary members.
- POST /billing/checkout-sessions and /billing/portal-sessions: JSON empty object,
  required Idempotency-Key, CSRF/Origin, current OWNER and password reauth within
  ten minutes. Return202 `{operationId,state}` after durable local intent only.
- GET /billing/operations/:id: OWNER only, org scoped; operation state and a
  fixed same-origin local simulator target when ready. Provider result URLs are
  encrypted at rest; no arbitrary redirects, URL/token logging or automatic retry.
- POST /billing/simulation-events: local/CI simulation guard, same owner/reauth/
  CSRF checks and idempotent key; `{operationId,scenario}`. Supported explicit
  synthetic scenarios: CHECKOUT_SUCCESS, PAYMENT_FAILED, CANCEL_AT_PERIOD_END,
  CANCEL_NOW, REACTIVATE, INVOICE_PAID. No card input or real purchase.

The provider UI may be a same-origin authenticated simulation panel on the
organization billing page. It must distinguish pending intent, ready simulator,
awaiting webhook/projection, Pro confirmed, cancellation/Free and dependency
failure. Show a simulation badge and29EUR/month illustrative Pro price, not an
actual invoice. Controls wait for server state; refresh operation/projection
without private cache persistence. Unknown outcomes stay reserved visibly.

POST /webhooks/stripe is the sole public bypass of BFF authentication. Verify
raw bytes with offline SDK signature/five-minute tolerance before parsing or
acknowledging. Reject live events and unknown account/mode/schema. Durable insert
then200; duplicate200; bad signature400; unavailable database503. Persist only
allowlisted event identifiers/type/customer/subscription/status metadata.

## Reservation, worker and reconciliation

Checkout intent is durable and serialized under Org UPDATE. One customer/org;
at most one pending/open/UNKNOWN/nonterminal-subscription reservation. Generic
24h cache expiry never releases it. Stable operation provider keys are reused
only inside their safe window; after an unknown outcome/key expiry, use canonical
provider proof rather than blindly recreating. Local simulator implements durable
idempotency and fault cases for remote-success/local-failure and unknown response.
Portal intents do not create subscriptions. Ownership is rechecked on API calls.

Use queue SKIP LOCKED claims,60s leases/20s heartbeat, generation and fencing.
Provider calls/fetches occur outside DB locks. Apply only with current generation,
lease and fence under Org UPDATE, then commit state/audit/followup jobs atomically.
Unchanged snapshots must not duplicate business audits. Events mark dirty and
fetch canonical current state, never order by event.created. Old subscription
events cannot replace current state; multiple nonterminal subscriptions quarantine
and alert rather than choosing arbitrarily. Unknown customer events quarantine
and retry after mapping, with no org inferred from metadata alone.

Reconcile every15min via durable scheduled jobs, bounded backoff+jitter/10 attempts,
failed/quarantined states and explicit local replay tooling. Clock policy must
remain correct if the worker is absent. New system jobs must not expose email
queue contents to billing principals. Inbox dedupe and all side-effect boundaries
receive concurrency/rollback/recovery tests.

## Shared entitlement policy

Pure resolver owned by apps/api/src/entitlements/policy.ts, with repository/
service adapters used by billing and every allocation. Snapshot fields use DB
names: customer_id,status,price_id,period_end,cancel_at_period_end,
delinquency_since,last_synced_at. Known simulation Pro price is
price_sim_pro_29_eur; active=>Pro, past_due retains Pro strictly before first
delinquency+72h, otherwiseFree. Cancellation at period end remains Pro while
canonical status is active. Duplicate events do not reset delinquency time.
At now>=lastSyncedAt+24h, a known-customer projection freezes growth without
deleting data. A new customerless Free account is not stale. Null sync on an
existing customer freezes growth until canonical synchronization.

Return `{plan,growthAllowed,reason,limits,graceEndsAt,staleAt}` with Free limits
5members/2teams/3projects and Pro50/20/100. Check the current server clock for
team/project create+restore, invitation create and acceptance. Idempotent replay
does not allocate twice. Downgrade preserves work and blocks growth only.
Invitation acceptance must recheck after helper consumption within the same
Org-locked transaction; rollback membership/token/audit if stale or over quota.
Replace the old helper's hardcoded Free5 check without editing applied migrations.

## Local recovery runbook

This profile accepts only synthetic local/CI database configuration. Never load
real provider keys or change a reservation merely to enable another checkout.
Inspect scoped operation state, job last_error and attempt count; do not dump
encrypted payloads, cookies, signing keys or provider targets into logs.

For an organization's failed billing jobs or mapped inbox events, replace UUID
with the exact local fixture organization and run:

```sh
pnpm billing:replay --organization UUID
```

For one quarantined or exhausted event whose organization remains unknown:

```sh
pnpm billing:replay --unknown-event evt_sim_REPLACE_WITH_32_HEX_CHARACTERS
```

Unknown-event replay resets only the explicitly selected synthetic NULL-org
event. It does not assign an organization from its payload. The queue's minimal
customer helper must independently find the mapping on the next attempt; absent
a mapping, quarantine continues. Organization replay resets failed rows only;
active claims and successful inbox deduplication are preserved. Recovery uses
the same durable operation/provider keys and fencing, not a second checkout.
An UNKNOWN operation beyond24hours without canonical session proof stays held
and fails again with PROVIDER_PROOF_REQUIRED. Record that unresolved outcome;
the replay command is not permission to fabricate proof or clear the reservation.

For duplicate nonterminal subscriptions, correct the isolated synthetic provider
fixture deliberately before replay. Synchronization otherwise keeps allocations
frozen and the job failed with DUPLICATE_SUBSCRIPTIONS. The UI confirms changes
only after a successful canonical projection. Start the existing local worker
and check the scoped operation/state again; a CLI exit alone is not evidence that
the subscription or plan changed.

## Delivery/test split and gates

Backend author owns BillingModule/service/repositories/provider+simulator,
billing worker, migration0009 and HTTP/PG billing tests. Parent owns shared
entitlements and all existing allocation call sites, helper adjustment in a
subsequent migration0010, provisioning/runtime integration, BFF and actual E2E.
UI author owns billing page/components and explicit mocked UI contract tests.
Reviewer is independent and read-only.

Required RED before implementation; unit clock boundaries/config/signatures/
state; actual PG reservation races/unknown/provider-success-local-fail/inbox
dedupe/generation/stale lease/unchanged audits/scope/downgrade; actual HTTPS BFF
simulated checkout/portal/webhook/pending-confirmed-Free and allocation proof;
full regression, isolated production build and source hash proof; an immutable
M5-only candidate commit followed by independent APPROVE at that exact SHA.
If review requires a fix, make a follow-up commit and review its new SHA; never
rewrite or claim approval for unreviewed bytes. Real provider tests are NOT RUN
by explicit scope and cannot be claimed PASS.
