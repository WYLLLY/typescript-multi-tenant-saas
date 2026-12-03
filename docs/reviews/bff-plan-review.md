# Independent design gate — BFF amendment

Date: 2026-12-03. Reviewer: independent subagent `bff_plan_gate`.
Scope: final TypeScript multi-tenant SaaS plan plus BFF amendment, read-only,
synthetic defensive scenarios, no service contacted and no code executed.

## Initial verdict: BLOCK

1. **Medium: reliable client IP and rate limiting.** Nest otherwise sees the BFF
   address and one client's login failures exhaust every client's IP budget.
   Caddy must replace caller network headers with canonical remote IP. The BFF
   relays it only through the authenticated internal channel. API requests with
   valid cookies but without BFF authentication remain refused.
2. **Medium: identity-change invalidation.** TanStack purge plus no-store does
   not alone define old RSC/router state and in-flight response handling.
   Cancel requests, clear state, perform full navigation, notify other tabs
   without secrets, and revalidate the principal on foreground/pageshow.

## Corrections submitted and accepted

- Caddy is the only public listener and overwrites `X-Trusted-Client-IP` using
  the remote peer; no upstream CDN/proxy in this V1. Caller X-Forwarded headers
  never select a bucket. BFF validates IP syntax and sends `X-BFF-Client-IP`
  only alongside the server-only BFF token. Nest trust-proxy is disabled.
  Missing/invalid edge IP uses a restrictive shared bucket, never an exemption.
- Login/logout/reset and organization changes cancel requests, purge private
  client state and use complete document navigation. BroadcastChannel (with
  non-sensitive storage-event fallback) signals session changes to other tabs.
  Foreground/pageshow verifies user and public session identifier with no-store.
  Private content stays hidden during revalidation; pagehide hides BFCache
  snapshots. Request generations prevent delayed old-context responses applying.
- M1/M2/M6 explicitly test the closed BFF transport, secure cookie forwarding,
  CSRF/origins, direct API refusal, forged network headers, separate client
  budgets, and Alice -> logout -> Bob -> back/forward/old-tab/delayed response.
- Next.js is the BFF already planned, not a new service. Nest retains sessions,
  domain permissions, business rules and RLS. No Next.js database access.

## Final verdict: APPROVE

The independent reviewer confirmed both blockers closed at design level and
the amended plan implementable. This is documentary approval only: no runtime
guarantee has been established and no test was executed during the review.
The gate permits starting locally authorized implementation. It grants no
push, merge, deployment, external exploitation or production authorization.

## M0 local-skills gate

The same independent reviewer inspected all fourteen regular files of the seven
pre-installation skill bundles outside the repository. Verdict: **PASS per
bundle; M0 APPROVE**, conditional only on copying the inspected bytes and
verifying integrity. No scripts, symlinks, executable hooks, opaque files,
automatic downloads, declared external tools or destinations were present.
All bundles preserve local-only scope, honest evidence and user authorization.
Ruby YAML/structure checks passed; the official Python validator was not run
because PyYAML was unavailable. No runtime guarantee follows from this review.

## Earlier independent plan review

Seven previous documentary findings were resolved in the final design:
system-worker RLS; persistent Checkout reservations; READ COMMITTED and fresh
permission checks; parent/child lifecycle locking; session-touch lock ordering;
explicit versioned/audited unassignment with RESTRICT FKs; and time-based
entitlements resolved per allocation. Their tests remain implementation gates.
