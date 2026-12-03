---
name: saas-milestone
description: 'Implement an authorized M0–M7 increment in this SaaS with behavioral TDD, evidence and independent review; use for milestone delivery, not as permission to expand scope.'
---

# SaaS Milestone TDD

Read ../../../docs/progress.md, ../../../docs/technical-plan.md and ../../../AGENTS.md. Establish the authorized milestone, dependencies and acceptance tests. Current user authorization covers local M0–M7 only, without push/merge/deployment. Preserve existing work and the project branch.

Write the observable missing-behavior test first and record its actual RED command/failure before application changes. Setup, imports, missing tools and unavailable DB are infrastructure failures, not behavioral RED. Implement the smallest cohesive SOLID change, run focused GREEN, refactor, then the full relevant regression. Do not write tests that only mirror implementation details.

Use real PostgreSQL for RLS, SQL grants, FKs, transactions and lock races. Use controlled barriers for concurrent cases. Exercise the user's browser -> BFF -> API entry for user flows. Include negative permissions and failure recovery, not just happy paths.

Append evidence and blockers to progress. An independent read-only reviewer must assess the milestone before completion; fix confirmed findings and repeat tests. Missing mandatory provider access blocks that milestone, while genuinely independent work may continue. Never turn SKIPPED or failing checks into PASS. No next-milestone assumption overrides later user scope restrictions.
