---
name: saas-architecture
description: "Design or review this repository's Next.js BFF, NestJS modules, Prisma/PostgreSQL model and API contracts; use for architectural or schema changes, not routine UI copy."
---

# SaaS Architecture

Read ../../../docs/technical-plan.md and ../../../AGENTS.md. Keep the existing monolith and milestone boundaries. Next.js is the BFF, never a second domain API or session authority. Browser traffic reaches the private Nest API only through the closed BFF, except Stripe's signed raw-body webhook.

For an architecture change, trace browser route -> BFF allowlist/headers/cookies -> Nest authorization -> tenant transaction -> SQL constraint/RLS -> response/cache. State which layer owns each invariant. Keep public DTOs/OpenAPI separate from Prisma models. Define migration compatibility and runtime grants alongside schema changes.

Tenant parents and assignments use organization-aware composite FKs. Owner is derived from the organization's owner pointer, not a second role state. RLS protects organizations; Nest enforces team access on direct and derived queries. Use transaction-local context and fresh READ COMMITTED checks after locks. Never introduce a broad bypass role to make a failing flow work.

Record material deviations and rationale in the plan/progress before implementing. A plan update does not expand authorization to push, deploy, read secrets or touch unrelated projects. Report remaining decisions rather than hiding them in implementation.
