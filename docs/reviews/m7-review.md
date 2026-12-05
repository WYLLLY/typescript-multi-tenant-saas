# M7 independent local release review

Verdict: **APPROVE**, exact runtime candidate
`2eea48b613144d3e6cb63075eec691faefc45139`, for local synthetic simulation only.
The independent read-only reviewer did not author the milestone, change files or
execute tests. The parent executed the commands; the reviewer inspected the exact
commit, source, receipts, hashes, results and limits. No blocking finding remains
within that stated scope.

Base: `1c9b023717f17e362b197fc1a3c22dd5ad5d5aa4`. Branch:
`codex/m7-local-release-hardening`. Earlier immutable candidates10ea0aa and afa1984
are retained; no reset, amend or history rewrite was used. The runtime candidate
contains the final complete helper removal rather than a symlink substitution.

## Evidence examined

- All263 Git paths/SHA256 equal the working source, clean archive and stable
  image-build inputs. Scan image IDs, final live/restart image IDs and fresh
  PostgreSQL probe IDs match the build receipt.
- Clean immutable-source frozen installation with isolated new dependencies;
  contracts, types, lint, formatting and production API/worker/Next build PASS.
- 162 unit and156 actual-PG cases PASS;81 native Chromium and81 container Chromium
  cases PASS. Each browser suite has72 selected-response UI mocks and9 actual
  network cases; do not describe all81 as fully unmocked user journeys.
- 64 runtime/layer checks PASS; stale running-image control refused mismatched
  images before explicit refresh. Fresh PG initialization verifies absent gosu,
  both su-exec calls, final TCP readiness, exact postgres UID70, all migrations,
  real RLS/constraints/readiness and owned-fixture cleanup.
- Four exact user/public-session ID pairs, persisted work/comments, intermodule
  reads and organization/team/role denials survive all-six-service restart.
- Historical prefix4→11 migration upgrade/idempotency and authenticated encrypted
  backup/restore PASS with pre/post fixtures, full data/schema/policy/column-ACL/
  helper definitions and real runtime isolation/readiness checks. Final sequential
  local measurement:108407bytes,3094.89ms total; no availability/RTO SLA claim.
- Seven JSON/CycloneDX report pairs and fresh advisory metadata examined. Six
  images0 detected High/Critical; Caddy retains2 narrowly accepted High findings.
  No unaccepted High/Critical advisory or blanket ignore remains.

Detailed commands, intermediate failures and artifact names are in
[progress](../progress.md). Ignored `.local/m7/candidate-C-proof.json` binds the
runtime candidate, source/image/log hashes and raw evidence. The final
`.local/m7/final-candidate-proof.json` records the separately confirmed
documentation-only follow-up SHA and unchanged runtime/test/configuration blobs.

## Findings resolved

Configuration now checks supported endpoints, explicit modes, secret shape and
component credential separation; BFF failure is bounded/no-store with no upstream
request. Heartbeats use private owned directories, exclusive random temporary
files and bounded no-follow reads. Telemetry uses an allowlist and real local
OpenTelemetry export tests; no private request/SQL payload or remote exporter.

Restore fingerprints now include policy roles/commands/expressions, column ACLs
and helper signatures/bodies, and compare stable fixtures across historical
upgrade. Image/scanner proofs require current inventories, advisory freshness,
archive config identity, actual running-image equality and source bindings.
The corrected edge privacy probe captures stdout+stderr: benign local502 control
logs its canary; the fixed policy does not. Caddy logging is discarded, with the
observability limitation explicit in the runbook.

## Retained, explicit limits

Two Caddy advisories are accepted only under
[the versioned policy](../../infra/caddy-local-exceptions.json), expiring
2027-01-03T00:00:00Z. The independent assessment used the
[RSA JWK advisory](https://github.com/go-jose/go-jose/security/advisories/GHSA-mgcc-cww5-fp2q),
[HTML parser advisory](https://pkg.go.dev/vuln/GO-2026-6860) and exact Caddy source.
Unreachability is inferred for the pinned internal issuer/reverse proxy and
closed modules/configuration, not arbitrary future Caddy deployments. Unknown
findings, executable/package/version changes and binding/expiry changes fail.

Supplemental Gitleaks8.30.1 raw result is **exit1,3 alerts**, not PASS/zero findings.
Each alert refers to the same explicit deterministic expression in
`scripts/generate-work-contracts.ts`, `tests/unit/runtime-config.test.ts` or
`tests/unit/runtime-profile.test.ts`. The generator never listens/loads `.env`;
the tests use scoped environment fixtures. Runtime setup uses random generated
keys. Independent triage confirms0 real leaked/deployed secrets, with fingerprints
bound to the candidate and no ignore rule. Mandatory Trivy source-secret count0
is a separate result.

Linux ARM64 images and native macOS were executed. AMD64, remote GitHub Actions,
external Stripe and deployment were NOT RUN. The Node binary's embedded
OpenSSL3.5.9 remains distinct from patched OS libssl3.5.10 and is disclosed in the
SBOM/runbook. Existing development and unrelated containers were preserved.
No publication, PR, push, merge, external target test or exploit reproduction
occurred. This verdict does not certify production readiness, HA or WCAG.

The subsequent documentation-only commit requires separate exact-SHA confirmation
that these evidence updates alter only the four documented Markdown paths.
Executable source, tests, contracts, locks and the Docker build context must remain
byte-identical to C. The full source manifest remains bound to C; final proof
records the exact documentation delta and follow-up SHA separately.
