---
name: nextjs-accessibility-review
description: 'Review or test the Next.js BFF transport, tenant/principal cache boundaries and accessible responsive React flows in this SaaS; use for affected frontend changes.'
---

# Next BFF and Accessibility

Read ../../../docs/technical-plan.md. The BFF is a closed same-origin adapter to a fixed private Nest origin, without Prisma, business rules or an independent session. Validate route/method/body/timeout/redirect and request/response-header allowlists, known cookie names/flags, exact Origin, error redaction and no automatic mutation retries.

Private SSR/fetch/route/error responses are no-store. Never use global mutable user/tenant data or persist private query caches. Keys include principal/org/team/filter. Principal/org transitions abort and purge before complete document navigation; inter-tab/visibility/pageshow revalidation hides stale content and rejects delayed old-generation responses. Inspect the built client for server-only secrets.

Review real user journeys through browser -> BFF -> API, including 401/403/404/409/412, payment pending, empty/loading and unavailable-dependency states. Do not implement authorization by hiding controls. Escape user text. Mutations of billing/permissions wait for server acknowledgment.

Check semantic controls, labels, focus/keyboard, announced errors, contrast, reduced motion and mobile360/tablet768/desktop1440. Kanban has a keyboard status action. Use axe and manual keyboard; do not claim WCAG certification from automated success. Report actual screenshots/browser evidence, console failures and unverified surfaces.
