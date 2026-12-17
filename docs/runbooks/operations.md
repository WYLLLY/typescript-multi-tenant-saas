# Local operations and release gate

This profile is a reproducible synthetic deployment **on the local computer**.
Billing is SIMULATION-ONLY. It is not a production hosting environment or an
availability, privacy, PCI or WCAG certification. External Stripe and hosted
telemetry are deliberately unavailable. Do not reuse generated local credentials.

## Start and stop

Use Node24, the pinned pnpm version and a local Docker daemon. Existing `.env`
files are preserved by setup. Never print their contents into tickets or logs.

```sh
pnpm install --frozen-lockfile --strict-peer-dependencies
pnpm setup:local
pnpm containers:setup
pnpm containers:build
pnpm containers:up
pnpm containers:verify
pnpm containers:test
pnpm containers:scan
```

The `projet9-m7` project has its own persistent database and edge volumes.
HTTPS is `https://localhost:3447`; Mailpit is `http://127.0.0.1:18027`.
The local certificate is a test fixture; browser tests allow it without changing
the computer's trust store. The existing native profile uses3443/55439/18025;
M7 uses3447/55449/18027. Never point fixtures at an external database.
Only the BFF and the signed raw webhook reach the private API. The mapped API
port4100 is loopback-only for the negative direct-entry browser assertion.
Stop native API/web processes before starting this profile to avoid port conflicts.

`pnpm containers:down` stops only this project and preserves its volumes. Do not
use global prune, reset the source database, or delete volumes to make a test pass.
Startup explicitly provisions and applies migrations in a separate one-shot image;
web/API/worker never inherit migrator credentials. Restart existing app containers
without rerunning migration when testing process recovery.

## Readiness and bounded observations

`containers:verify` checks runtime users, hardening, environment separation and
actual HTTPS readiness. API liveness does not establish database readiness or a
successful user story. Worker health requires a fresh heartbeat from a live PID
in an owned0700 profile directory. It does not prove a specific job completed.
Check an actual synthetic mail or billing transition when diagnosing job progress.

Manual OpenTelemetry spans cover HTTP, tenant transactions and mail/billing polls.
Their fixed names and allowlisted attributes contain method, generated correlation
ID, status, duration and coarse outcome. Pino emits local JSON operation/trace
records. There is no automatic HTTP/SQL instrumentation, payload capture, cross-
process trace propagation, network exporter, hosted collector, metrics dashboard
or paging integration. Ambient nonempty OTEL_* variables are refused.
Export/logging failure cannot replace a business result. Retention and access to
local container logs remain the operator's responsibility; rotate them with the
profile's bounded Docker logging settings. Caddy logging is discarded because its default upstream-error record can include
request details; use the bounded API observations and health/user-story checks.
Do not enable default edge access/error logging for troubleshooting.
Do not collect raw request URLs, headers,
cookies, SQL bind values, bodies or provider URLs as troubleshooting evidence.

Invalid API/worker configuration fails before serving. Next may serve the public
shell; invalid BFF configuration returns a bounded private no-store503 and never
forwards a private request. Required keys are generated random locally; validation
rejects missing/short/obviously repetitive patterns, which is not an entropy test.

## Local incident procedures

- **Database unavailable:** retain volumes; inspect container health and bounded
  readiness result. API returns an unavailable result; do not broaden SQL grants,
  disable forced RLS or add automatic mutation retries. After recovery rerun
  readiness and a synthetic tenant-scoped read/write/denial journey.
- **Mailpit unavailable:** the worker retries bounded leased jobs; mail failure
  does not prevent billing polling. Restore local Mailpit and verify delivery of
  an unexpired synthetic link. Do not copy tokens or encrypted outbox payloads
  into diagnostics or manually send expired links.
- **Worker unavailable:** restart its existing image; wait for its healthcheck and
  verify durable work resumes. Lease/fencing tests validate stale-worker handling.
  A fresh heartbeat alone is insufficient to declare delivery/reconciliation.
- **Billing stale/quarantined:** inspect the redacted status via the owner's UI.
  The simulator is canonical for this profile. Use the documented local replay
  command only for an identified failed inbox record after fixing its cause.
  Preserve checkout reservations and provider bindings; never update entitlements
  or clear reservations by hand. See the [billing contract](../m5-contract.md).
- **Suspected exposure:** stop affected local processes, retain minimal redacted
  evidence and revoke affected synthetic sessions through the application.
  Avoid exporting database archives or unredacted logs to external systems.

## Credentials and image recovery

There is no online key-rotation service. For local key rotation, stop consumers,
create an independently protected backup/key using the backup runbook, generate
new random credentials outside version control and update only the corresponding
ignored profile files. SQL password rotation must be applied explicitly by a
privileged local administrator and coordinated with every affected process. BFF
shared-key rotation requires both API and web restart. Cursor signing-key rotation
invalidates existing cursors. Changing the encryption key without re-encrypting
pending encrypted jobs makes them unreadable: retain the old key or rebuild the
synthetic profile deliberately after preserving required data. Session revocation
uses the application's existing controls; do not claim that changing an unrelated
key revokes all sessions.

Base images are digest-pinned and local images are not published. The Alpine
dependency stages install at least the documented patched package revisions from
live repositories; later builds may resolve newer revisions. Rely on each build's
image IDs, SBOMs and scan receipts rather than assuming byte-identical rebuilds.
Before changing images, record IDs and scan receipts; stop only this project's
apps. Start the selected
previous local image IDs only when schema compatibility has been verified. There
are no automatic down migrations. Prefer a forward fix; a database restore is a
separate operation into a fresh target with explicit verification and cutover.
See [backup and restore](backup-restore.md). Existing-source overwrite is refused.

## Release decision

All mandatory [M7 gates](../m7-contract.md) must pass against the immutable local
candidate. A stale/empty advisory database, absent npm inventory, missing image
SBOM, unresolved High/Critical advisory, failed restore or missing exact-SHA review
blocks completion. An image build or healthy container cannot substitute for these
checks. Remote GitHub Actions execution, publication, deployment and real Stripe
are not established by local success and require separate authorization.

## Supported profiles and scanner limits

Local verification uses macOS/Colima context `colima-apiqa` through command-scoped
selection. CI supports the default local Unix Docker endpoint only with explicit
CI/APP_MODE/operations-context settings. Commands never change the global Docker
context or accept a remote daemon. General Docker Desktop/Linux-local profiles
and Linux AMD64 execution were not verified in this local run.

The M7 database, Mailpit and API also join a tools bridge so Docker29 actually
publishes their127.0.0.1 fixture ports. Back/data networks remain internal. This
is not an outbound firewall guarantee. Runtime configuration still refuses remote
DB/API/SMTP/provider/exporter endpoints. The separate development profile and
unrelated containers are retained and are outside the seven release-image scans.

The historical M7 run retained two Caddy High advisories under a
[fixed local exception policy](../../infra/caddy-local-exceptions.json).
The current release scanner does not accept that exception: any High or
Critical finding in any release image fails the gate. PostgreSQL's obsolete Go
helper remains absent and both entry scripts use Alpine su-exec.

Caddy runs on the official Alpine 3.25 base and retains the stock Caddyfile,
welcome page, command, paths and non-root runtime contract. Its executable
is rebuilt using the unchanged v2.11.9 upstream launcher, a SHA-256-verified
source archive, a digest-pinned Go toolchain and the committed module manifest
and checksums in `infra/caddy-build/`. The builder verifies the module cache,
rejects changes to the lock files and checks that the Go inventory retains the
Caddy release and excludes the retired go-jose v3 module. Upgrading Caddy or Go
requires repeating the TLS/BFF and image scan checks.

Mailpit uses the official v1.35.1 image and PostgreSQL uses the official
`18-alpine3.25` image. The three release service images use the supported
[Alpine 3.25 branch](https://alpinelinux.org/releases/), where both AMD64 and
ARM64 have a fixed BusyBox package. The release scanner's lifecycle metadata
can lag this branch. Its Alpine 3.25 advisory matching was checked against a
metadata-only vulnerable BusyBox control as well as inventory and scans of
the patched candidate images. Do not treat an unrecognized or missing package
inventory as a clean scan.

The copied Node24.23.0 binary reports statically embedded OpenSSL3.5.9. The
pinned Distroless base now supplies Debian's patched libssl3.5.10 directly,
without a package overlay; this does not change Node's separate copy. SBOMs include both measured
Node/static-library facts. The [OpenSSL3.5.10 release notes](https://www.openssl-library.org/news/openssl-3.5-notes/)
classify that release's most severe fix as Low; do not describe the Node copy as
patched to3.5.10 or claim complete binary vulnerability coverage from OS/npm
inventories. Keep upstream maintenance separate from this local-only verdict.

Mandatory source-secret scanning found0 Trivy signals. Supplemental Gitleaks8.30.1
returned exit1 for the same published deterministic key expression in the offline
contract generator and two unit-fixture files. Independent review classified
all3 as false positives for deployed/leaked secrets; the raw report and exact
source fingerprints are preserved. No allowlist or global configuration was
added to turn that raw result into a zero-finding report.
