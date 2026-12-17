import { expect, it } from 'vitest';
import {
  assertCaddyExceptionBinding,
  assertVulnerabilityReport,
} from '../../scripts/container-policy.mjs';
const now = Date.parse('2026-12-05T00:00:00Z'),
  hash = 'a'.repeat(64);
function fixture() {
  const policy = {
    scope: 'LOCAL_SIMULATION_ONLY',
    reviewedAt: '2026-12-04T00:00:00Z',
    expiresAt: '2027-01-03T00:00:00Z',
    version: 'v2.11.9',
    binaries: { arm64: hash },
    configSha256: hash,
    composeSha256: hash,
    recipeSha256: hash,
    adaptedSha256: hash,
    findings: [
      { id: 'SYNTHETIC-ONE', package: 'synthetic/pkg1', version: 'v1', severity: 'HIGH' },
      { id: 'SYNTHETIC-TWO', package: 'synthetic/pkg2', version: 'v2', severity: 'HIGH' },
    ],
  };
  const observed = {
    architecture: 'arm64',
    binarySha256: hash,
    version: 'v2.11.9',
    configSha256: hash,
    composeSha256: hash,
    recipeSha256: hash,
    adaptedSha256: hash,
    imageId: 'sha256:synthetic',
    buildImageId: 'sha256:synthetic',
    localTopology: true,
    closedHandlers: true,
  };
  return { policy, observed };
}
it('accepts only a measured, reviewed local binary/configuration binding within its lifetime', () => {
  const { policy, observed } = fixture();
  expect(assertCaddyExceptionBinding(policy, observed, now)).toEqual(policy.findings);
});
it.each([
  { configSha256: 'b'.repeat(64) },
  { composeSha256: 'b'.repeat(64) },
  { recipeSha256: 'b'.repeat(64) },
  { adaptedSha256: 'b'.repeat(64) },
  { binarySha256: 'b'.repeat(64) },
  { architecture: 'unknown' },
  { imageId: 'sha256:other' },
  { localTopology: false },
  { closedHandlers: false },
  { version: 'v0' },
])('refuses any changed artifact or activated handler (%j)', (patch) => {
  const { policy, observed } = fixture();
  expect(() => assertCaddyExceptionBinding(policy, { ...observed, ...patch }, now)).toThrow(
    'CADDY_EXCEPTION_BINDING_MISMATCH',
  );
});
it.each([
  { expiresAt: 'invalid' },
  { expiresAt: '2026-12-04T01:00:00Z' },
  { expiresAt: '2027-02-01T00:00:00Z' },
  { reviewedAt: 'invalid' },
  { reviewedAt: '2026-12-06T00:00:00Z' },
])('refuses expired, unbounded and invalid reviews (%j)', (patch) => {
  const { policy, observed } = fixture();
  expect(() => assertCaddyExceptionBinding({ ...policy, ...patch }, observed, now)).toThrow(
    'CADDY_EXCEPTION_EXPIRED_OR_INVALID',
  );
});
it('does not exempt an identical advisory in a different executable', () => {
  const { policy } = fixture();
  const report = {
    SchemaVersion: 2,
    ArtifactName: 'synthetic',
    Results: [
      {
        Target: 'usr/bin/other',
        Type: 'gobinary',
        Class: 'lang-pkgs',
        Packages: [{ Name: 'synthetic/pkg1' }],
        Vulnerabilities: [
          {
            VulnerabilityID: 'SYNTHETIC-ONE',
            PkgName: 'synthetic/pkg1',
            InstalledVersion: 'v1',
            Severity: 'HIGH',
          },
        ],
      },
    ],
  };
  expect(() => assertVulnerabilityReport(report, { allowedFindings: policy.findings })).toThrow(
    'IMAGE_VULNERABILITY_GATE_FAILED',
  );
});
it('keeps new advisories and changed package versions blocking even in Caddy', () => {
  const { policy } = fixture();
  for (const patch of [
    { VulnerabilityID: 'SYNTHETIC-NEW' },
    { InstalledVersion: 'v2' },
    { Severity: 'CRITICAL' },
  ])
    expect(() =>
      assertVulnerabilityReport(
        {
          SchemaVersion: 2,
          ArtifactName: 'synthetic',
          Results: [
            {
              Target: 'usr/bin/caddy',
              Type: 'gobinary',
              Class: 'lang-pkgs',
              Packages: [{ Name: 'synthetic/pkg1' }],
              Vulnerabilities: [
                {
                  VulnerabilityID: 'SYNTHETIC-ONE',
                  PkgName: 'synthetic/pkg1',
                  InstalledVersion: 'v1',
                  Severity: 'HIGH',
                  ...patch,
                },
              ],
            },
          ],
        },
        { allowedFindings: policy.findings },
      ),
    ).toThrow('IMAGE_VULNERABILITY_GATE_FAILED');
});

it('blocks high findings even if a historical Caddy allowance is supplied', () => {
  const { policy } = fixture();
  const finding = {
    VulnerabilityID: 'SYNTHETIC-ONE',
    PkgName: 'synthetic/pkg1',
    InstalledVersion: 'v1',
    Severity: 'HIGH',
  };
  const report = {
    SchemaVersion: 2,
    ArtifactName: 'synthetic',
    Results: [
      {
        Target: 'usr/bin/caddy',
        Type: 'gobinary',
        Class: 'lang-pkgs',
        Packages: [{ Name: 'synthetic/pkg1' }],
        Vulnerabilities: [finding],
      },
    ],
  };
  expect(() => assertVulnerabilityReport(report, { allowedFindings: policy.findings })).toThrow(
    'IMAGE_VULNERABILITY_GATE_FAILED',
  );
  expect(report.Results[0]!.Vulnerabilities).toEqual([finding]);
});
