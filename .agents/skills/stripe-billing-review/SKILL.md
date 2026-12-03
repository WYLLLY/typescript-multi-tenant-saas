---
name: stripe-billing-review
description: 'Review or test Stripe TEST Checkout, Portal, webhooks, local entitlements and durable billing-worker idempotency/concurrency; never use live payments or infer provider verification from mocks.'
---

# Stripe Test Billing Review

Read the billing and jobs sections of ../../../docs/technical-plan.md. Stripe TEST only; refuse live keys/events. Do not request/read credentials until a specific authorized real-test check requires them; never expose keys, signing secrets or provider URLs in evidence.

Trace authorized owner intent -> durable per-org reservation -> external call outside transaction -> known/UNKNOWN outcome -> reconciliation. Reservation outlives Checkout creation until provider evidence permits release. Stable idempotency keys do not justify blind recreation after their provider retention window. Check customer mapping, price allowlist, fixed return URLs and Portal restrictions; browser success never grants Pro.

Webhook SDK verifies raw bytes/signature/freshness/mode before durable inbox acknowledgment. Exercise duplicate IDs, distinct events with unchanged state, disorder, old subscription, unknown customer, rollback and lost network response. Metadata alone cannot assign an organization. Worker lease/generation/fencing prevents stale application; state/audit/jobs commit atomically.

EntitlementsResolver uses current server time on every allocation/restoration: grace72h and stale24h apply without a worker. Downgrade preserves data, replays do not allocate again. Test deadline-epsilon/deadline/deadline+epsilon with no event.

Separate signed synthetic tests from required real Stripe sandbox Checkout/Portal/cancel/payment-failure/resend verification. Missing required access is BLOCKED/SKIPPED with exact scope, never provider PASS. Document at-least-once email limitations rather than promising exactly-once delivery.
