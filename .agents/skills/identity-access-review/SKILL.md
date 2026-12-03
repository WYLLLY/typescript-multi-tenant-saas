---
name: identity-access-review
description: "Review or test this SaaS's opaque sessions, CSRF, account recovery, invitations and server-side RBAC, including revocation and identity-change races."
---

# Identity and Access Review

Read ../../../docs/technical-plan.md and authorization scope in ../../../AGENTS.md. Defensive synthetic local cases only. Never print tokens, password hashes, mail links, credentials or session cookies; cite key names/locations instead.

Review login's verify-then-lock credential recheck, atomic one-time token consumption, session credential versions, expirations and revocation. Test login/reset, touch/logout, token replay and parallel same-cookie writes. Session touch cannot upgrade a held shared lock, revive an expired/revoked session or extend absolute expiry. Ownership and billing require recent reauthentication.

Trace cookie issuance/deletion through BFF, strict Origin and synchronizer CSRF including pre-session login, secure __Host attributes and rate limits. Client IP must originate at Caddy and cross an authenticated BFF channel; caller forwarding headers are untrusted. A valid cookie never permits direct API bypass without BFF authentication.

Check every role action and team/object scope, self-leave/owner transfer, matching verified invitation email, pending-seat reservations and acceptance/revocation races. OWNER is derived; ADMIN cannot control OWNER/ADMIN or billing. Re-read permissions after lock waits.

Verify full-navigation/cache invalidation, inter-tab auth events and foreground/pageshow principal revalidation. Test Alice->logout->Bob, back/forward/old tab and delayed old response. Report concrete failures or missing proof with required regression, never infer correctness from a green unit mock.
