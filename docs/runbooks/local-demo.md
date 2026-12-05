# Reproducible local A/B demo

This demo uses synthetic fixtures and the local billing simulator only. It does
not use Stripe services, card details, real invoices or external telemetry.
The seed is a direct, explicitly authorized fixture setup. It is not evidence
that HTTP registration, invitations or authorization passed; the actual HTTPS
browser journeys and independent PostgreSQL tests provide those separate gates.

## Prepare and seed

Use the local profile and pinned toolchain described in the README. Ensure
the database roles are provisioned and all migrations are applied first. The
normal host profile uses PostgreSQL 55439 and HTTPS 3443; the separate production
container profile uses PostgreSQL 55449 and HTTPS 3447. Both use `projet9_local`.
Do not change the original Docker project or global Docker context.

```sh
pnpm demo:seed
```

For the separate production profile, select its generated **host** environment
without changing the original ignored `.env`:

```sh
DOTENV_CONFIG_PATH=.local/m7/host.env pnpm demo:seed
```

The script validates a strict loopback database/mode/origin profile before SQL.
It generates eight independent passwords and hashes them with the same Argon2id
function as the application, outside the database transaction. Credentials are
saved only in ignored, exclusive owner-only 0600 files:

- `.local/operations/demo-credentials-55439.json` for the original profile.
- `.local/operations/demo-credentials-55449.json` for the production profile.

Open the matching file locally; never paste it into chat, issue trackers, CI
logs, screenshots or a public document. The console prints no email, password,
password hash or session token. No session is precreated: log in through HTTPS.
These synthetic accounts are marked verified so the demo does not need email
delivery. Do not reuse their random passwords outside this disposable demo.

## Fixture contents and role checks

Each independent organization A/B has an OWNER, ADMIN, MEMBER and VIEWER. The
receipt associates credentials and resource IDs with each organization. Owner
is derived from the organization owner pointer, while the stored membership is
ADMIN. Accounts from A have no membership in B and vice versa.

Each organization starts on customerless **Free**, with four members, two active
teams and two projects, within the normal quotas. The Product team contains all
four members; the Management team contains only OWNER and ADMIN. Four tasks
include TODO/IN_PROGRESS/DONE, a UTC-yesterday due date, a UTC-today due date,
assignments and a private Management task. A comment and audit events are present.
The next task number is reserved correctly for a new task created through the UI.

1. Log in as A OWNER. Open Overview & teams, projects, My dashboard, Administration
   and Audit log. Verify the Product and Management work is visible.
2. Log out, then use A MEMBER. Product work and the member's open assignments are
   visible. Management work is absent. Administration, audit and billing
   management remain unavailable, including direct routes.
3. Use A VIEWER. Product work is readable, while writes remain forbidden.
4. Use A ADMIN. Organization administration and audit are available; owner
   controls and billing mutations remain restricted to OWNER.
5. Log in as an account from B and verify its distinct B workspace. An account
   from A must not see B through direct URLs or old tabs. Do not infer server
   authorization solely from hidden navigation.
6. On an editable Product task, use two tabs to demonstrate the existing version
   conflict and refresh/recovery flow. Do not bypass If-Match checks.
7. As an OWNER, open Billing. Free remains confirmed until the existing local
   simulation intent, signed synthetic inbox and canonical projection confirm
   Pro. Reauthenticate when requested. A browser return alone cannot upgrade the
   plan. Cancellation restores Free and preserves existing work. No payment occurs.

Use browser back/forward, logout/login and an old tab to check that a previous
principal's workspace does not reappear. Follow the normal rate windows between
repeated login runs; never reset counters or increase allowances to force a pass.

## Repeat and failure behavior

The seed does not overwrite or update existing business data. A receipt is
reserved before connecting, and an exclusive transaction-level advisory lock
plus a database audit marker prevents duplicate seeds, even if a receipt was
removed. A repeated invocation fails clearly with `DEMO_RECEIPT_ALREADY_EXISTS`
or `DEMO_ALREADY_PRESENT`. It is not an upsert/reset command.

The receipt initially has `PREPARED` status and changes to `COMMITTED` only after
the atomic fixture transaction commits. A failure retains the receipt. Treat
`PREPARED` as an uncertain/incomplete setup: inspect the scoped database/receipt
before doing anything else. `REFUSED` indicates the database already contained
the fixture marker; its newly generated credentials were not inserted. Preserve
the original successful receipt. Do not blindly remove a receipt and retry.

For a fresh demonstration, provision a new isolated local database/profile under
the documented release workflow. The seed has no cleanup, database-drop, role
modification or credential-recovery command. Never delete existing/source data
just to rerun a demonstration. Keep the receipt private and retire the disposable
demo environment deliberately when its verification is finished.

## Repeatable fixture verification

```sh
pnpm exec vitest run tests/unit/demo.test.ts tests/integration/demo.test.ts --maxWorkers=1
```

The integration case uses a newly minted temporary database and private temporary
receipt, verifies all eight Argon2 credentials, role/count/task-number invariants,
and both repeat guards, then removes only its owned disposable fixtures. It does
not seed or reset the existing demo database. This is SQL fixture verification;
the actual HTTPS browser, authorization and restart journeys are separate checks.
