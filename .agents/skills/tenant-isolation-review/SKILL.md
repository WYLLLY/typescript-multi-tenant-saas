---
name: tenant-isolation-review
description: 'Defensively review or test organization/team isolation, PostgreSQL RLS and Prisma transaction/locking behavior in this SaaS, including migrations and pooled connection reuse.'
---

# Tenant Isolation Review

Read the tenant/concurrency sections of ../../../docs/technical-plan.md. Work read-only unless fixes are explicitly authorized. Review only this project's code and synthetic local fixtures; no exploitation or external targets.

Trace authenticated user -> organization URL -> fresh Membership -> team policy -> repository tx -> SQL policy/FK. Test direct and nested resource IDs, comments, assignees, search, aggregates, pagination and dashboards. A hidden button is not authorization. RLS must use the runtime non-owner/NOBYPASSRLS role, ENABLE/FORCE and USING/WITH CHECK; query-scoped filters alone do not prove isolation.

Verify set_config is transaction-local on the same connection as every query; READ COMMITTED and post-lock permission reads; rollback and pooled A->B/no-context reuse. Inspect fixed-SQL bootstrap helpers' EXECUTE/table grants, NOLOGIN owners and fixed search_path. Queue/billing principals need explicit limited policies, not human membership or unrestricted bypass.

Review lock order and lifecycle SHARE/UPDATE exclusion with deterministic revoke/edit, archive/child-create, quota and ownership races. Every automatic unassignment bumps version/updatedAt and records audit before RESTRICT membership deletion. Report scenario, affected boundary, impact, evidence, coverage gap and required test. Distinguish an actual reproduced bug from an unverified hypothesis.
