# Local encrypted PostgreSQL backup and recovery

This procedure supports trusted synthetic Project 9 databases only. It is not a
production backup service, an offsite copy, or an operational recovery SLA.
Run from the repository root with Node 24, installed locked dependencies and the
ignored local environment. The selected local Docker context is `colima-apiqa`
for each tool invocation; the global Docker context is never changed. CI may
explicitly use `OPERATIONS_DOCKER_CONTEXT=default` only with `APP_MODE=ci`.
Arbitrary contexts are refused and the selected daemon endpoint must be a local
Unix socket before any PostgreSQL tool is invoked.

## Supported profile and key dependency

The host database must use a loopback hostname, migrator role `p9_migrator`, and
port 55439 (`projet9-db-1`) or 55449 (`projet9-m7-db-1`). The normal source is
`projet9_local`; drill targets have a generated 24-hex-character suffix.
Override query parameters and fragments are refused. Only an optional single
`schema=public` parameter is accepted. `APP_MODE` must be local/ci/test and
`BILLING_MODE=simulation`, without real provider keys.

Create the dedicated key once:

```sh
pnpm backup:local --create-key
```

The random 32-byte key is `.local/operations/backup-key.bin`, owner-only 0600.
Existing files and symlinks are refused; the key is never overwritten. This key
is independent of session encryption, and reuse of the configured session key
is rejected. Preserve a secure separate recovery copy of the key. Losing it
makes every archive encrypted with it unrecoverable. Do not put keys in Git,
image contexts/layers, arguments, logs, receipts, chat or the archive itself.
The repository does not automate offsite key custody or rotation.

## Create and restore an archive

```sh
pnpm backup:local
pnpm restore:local --archive backup_REPLACE_WITH_24_HEX_CHARACTERS.p9backup
```

Use the exact archive basename from the successful backup receipt. Archives are
exclusive 0600 files under ignored `.local/operations/`, with directories 0700.
The custom `pg_dump` contains schema, data, migration history, ownership and ACLs.
It runs through the selected existing PostgreSQL 18 container and a fixed local
Unix socket. Plaintext dump bytes stay in bounded process memory and pipes;
no plaintext dump is written to a filesystem. PostgreSQL tool failures expose
only constant errors, without captured SQL, credentials or URLs.

AES-256-GCM protects a versioned header, source database label, timestamp and
byte count as authenticated metadata. Every archive gets a random 96-bit nonce
and a 128-bit tag. Metadata labels are visible, while the dump is encrypted.
The supported custom dump size is at most 64 MiB. This is an in-memory local
profile: temporary buffer copies mean peak process memory exceeds 64 MiB;
reserve several hundred MiB. Oversized files/dumps are refused. It is not a
large-database streaming backup implementation.

Restoration verifies the entire archive and GCM tag **before creating a database
connection, a target database or sending restore SQL**. Wrong keys, changed
metadata/ciphertext and truncation fail closed. Authentication is not an SQL
sandbox: restore only trusted archives created from these synthetic local DBs.
Never accept archives or keys from an untrusted source.

The restore command mints `projet9_m7_restore_<24 hex>` and refuses collisions.
It uses `pg_restore --single-transaction --exit-on-error`, retaining ownership
and grants. It never uses `--clean`, overwrites a database or modifies global
roles. Successful restoration preserves the new target for inspection and
prints only its nonsecret name and elapsed duration. The source stays intact.
No application is automatically switched to the restored database. Verify
readiness, isolation and application behavior before any explicitly authorized
cutover. The CLI has no general database deletion command.

## Reproducible upgrade and restore drill

```sh
pnpm db:restore-drill
pnpm exec vitest run tests/unit/operations.test.ts tests/integration/operations.test.ts --maxWorkers=1
```

The drill creates a fresh `projet9_m7_upgrade_<24 hex>` database, applies the
first four historical migrations, seeds two synthetic organizations, users,
teams, projects, a task and an audit record, then applies all current migrations.
It compares Prisma SHA-256 checksums against the unchanged migration SQL and
verifies a second deploy leaves migration IDs/history unchanged. It does not
edit applied migrations or provision/change the existing global `p9_*` roles.
An explicit schema-compatible projection also compares the seeded user,
organization, membership, team, project, task and audit content before/after
upgrade, rather than assuming a successful migration preserved those records.

It then encrypts a real custom dump, restores into another freshly minted DB,
and checks SHA-256 data fingerprints for every public table plus ownership,
table/column ACLs, forced RLS, exact policy expressions/roles/commands,
constraints and application helper signatures, bodies, owners and configuration.
Verification uses actual tenant credentials for A/B/no-context reads, actual
constrained billing/queue/webhook/simulator credentials for forbidden reads,
a real composite foreign-key rejection and `TenantDatabase.readiness()`.
Only databases minted and registered by this drill process are eligible for
automatic cleanup. Existing/source databases and global roles are preserved.
An interrupted process may leave one of its minted targets; inspect it before
any separately authorized cleanup. No broad drop/prune command is provided.

The JSON receipt records dump bytes, dump/restore/verification/total durations,
migration counts and verification outcomes. These are measurements of one
local synthetic snapshot. RPO is the consistency point of that `pg_dump`, not
a guaranteed scheduled interval; RTO depends on tool availability, database
size, hardware, keys and operator verification. No scheduled/daily backup or
production recovery objective is claimed.

The initial executed PG18 drill measured a 108,410-byte custom dump, about
118 ms dump, 190 ms restore, 173 ms verification and 2.93 s total including
prefix/upgrade/idempotency checks. Later receipts supersede these sample
measurements; they are not performance guarantees. Required full regression,
container release checks and immutable independent review remain separate gates.
