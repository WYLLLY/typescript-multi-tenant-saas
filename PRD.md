# PRD — TypeScript Multi-Tenant SaaS

Status: proposed product requirements for a personal engineering demo.

## Problem and users

A workspace service must let administrators manage a tenant without letting users, operators or requests cross tenant boundaries.

## Scope

Workspaces, membership, documented roles, sessions, a backend-for-frontend, tenant-scoped persistence, audit events and simulated billing. No real billing or claim of production deployment.

## Acceptance criteria

- A member cannot read or change another tenant's data through the browser, API or application database role.
- A role change takes effect according to the policy and produces an auditable event. Invalid or expired sessions cause a bounded and safe failure.
- Tenant context is initialized before database queries and does not persist incorrectly across reused connections.
- Oversized requests and excess traffic are rejected at the relevant application boundaries. Keep a test for each boundary and publish the intended limit.

## Before external exposure

Confirm HTTP redirects, HTTPS cookies, edge headers, secret rotation and default database privileges on the actual deployment, not just locally.
