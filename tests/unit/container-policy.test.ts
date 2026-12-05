import { describe, expect, it } from 'vitest';
import {
  assertDatabaseFreshness,
  assertSecretReport,
  scanRequirements,
  assertVulnerabilityReport,
} from '../../scripts/container-policy.mjs';

describe('scan identity and coverage', () => {
  it('requires npm for apps and Go for Go services, while accepting the PostgreSQL OS inventory', () => {
    const os = {
      SchemaVersion: 2,
      ArtifactName: 'postgres',
      Results: [
        { Target: 'os', Class: 'os-pkgs', Type: 'alpine', Packages: [{ Name: 'postgresql18' }] },
      ],
    };
    expect(assertVulnerabilityReport(os, { requiredTypes: scanRequirements('postgres') })).toBe(
      true,
    );
    expect(() =>
      assertVulnerabilityReport(os, { requiredTypes: scanRequirements('caddy') }),
    ).toThrow('IMAGE_SCAN_REQUIRED_INVENTORY_MISSING');
    expect(() => assertVulnerabilityReport(os, { requiredTypes: scanRequirements('api') })).toThrow(
      'IMAGE_SCAN_REQUIRED_INVENTORY_MISSING',
    );
    expect(() => scanRequirements('unregistered')).toThrow('IMAGE_SCAN_ARTIFACT_UNSUPPORTED');
  });
  const report = {
    SchemaVersion: 2,
    ArtifactName: 'synthetic',
    Metadata: { ImageID: 'sha256:expected' },
    Results: [{ Target: 'os', Class: 'os-pkgs', Type: 'debian', Packages: [{ Name: 'libc6' }] }],
  };
  it('refuses an image report for another immutable artifact', () =>
    expect(() => assertVulnerabilityReport(report, { imageId: 'sha256:another' })).toThrow(
      'IMAGE_SCAN_IDENTITY_MISMATCH',
    ));
  it('refuses an OS-only report when npm inventory is required', () =>
    expect(() =>
      assertVulnerabilityReport(report, { requiredTypes: ['debian', 'node-pkg'] }),
    ).toThrow('IMAGE_SCAN_REQUIRED_INVENTORY_MISSING'));
  it('refuses absent or malformed source secret results', () => {
    expect(() => assertSecretReport({})).toThrow('SOURCE_SECRET_REPORT_INVALID');
    expect(() =>
      assertSecretReport({
        SchemaVersion: 2,
        ArtifactName: 'source',
        Results: [{ Secrets: 'invalid' }],
      }),
    ).toThrow('SOURCE_SECRET_REPORT_INVALID');
  });
  it('rejects actual secret findings and accepts a complete clean report', () => {
    expect(() =>
      assertSecretReport({
        SchemaVersion: 2,
        ArtifactName: 'source',
        Results: [{ Secrets: [{ RuleID: 'synthetic' }] }],
      }),
    ).toThrow('SOURCE_SECRET_GATE_FAILED');
    expect(assertSecretReport({ SchemaVersion: 2, ArtifactName: 'source', Results: [] })).toBe(
      true,
    );
  });
});

describe('local release vulnerability gate', () => {
  it('refuses a completed scan containing an unresolved HIGH finding', () => {
    expect(() =>
      assertVulnerabilityReport({
        SchemaVersion: 2,
        ArtifactName: 'projet9-m7-api',
        Results: [
          {
            Target: 'app',
            Class: 'lang-pkgs',
            Type: 'npm',
            Vulnerabilities: [{ VulnerabilityID: 'SYNTHETIC-HIGH', Severity: 'HIGH' }],
          },
        ],
      }),
    ).toThrow('IMAGE_VULNERABILITY_GATE_FAILED');
  });
  it('refuses critical findings even without an available fix', () => {
    expect(() =>
      assertVulnerabilityReport({
        SchemaVersion: 2,
        ArtifactName: 'synthetic',
        Results: [
          {
            Target: 'app',
            Class: 'lang-pkgs',
            Vulnerabilities: [
              { VulnerabilityID: 'SYNTHETIC-CRITICAL', Severity: 'CRITICAL', FixedVersion: '' },
            ],
          },
        ],
      }),
    ).toThrow('IMAGE_VULNERABILITY_GATE_FAILED');
  });
  it.each([
    undefined,
    {},
    { SchemaVersion: 2, ArtifactName: 'synthetic', Results: [] },
    {
      SchemaVersion: 2,
      ArtifactName: 'synthetic',
      Results: [{ Target: 'app', Class: 'lang-pkgs', Vulnerabilities: 'invalid' }],
    },
  ])('fails closed on absent or malformed reports', (report) => {
    expect(() => assertVulnerabilityReport(report)).toThrow('IMAGE_SCAN_REPORT_INVALID');
  });
  it('does not call an empty inventory clean', () => {
    expect(() =>
      assertVulnerabilityReport({
        SchemaVersion: 2,
        ArtifactName: 'synthetic',
        Results: [{ Target: 'app', Class: 'lang-pkgs' }],
      }),
    ).toThrow('IMAGE_SCAN_REPORT_EMPTY_INVENTORY');
  });
  it('accepts a complete lower-severity inventory', () => {
    expect(
      assertVulnerabilityReport({
        SchemaVersion: 2,
        ArtifactName: 'synthetic',
        Results: [
          {
            Target: 'app',
            Class: 'lang-pkgs',
            Packages: [{ Name: 'synthetic-package' }],
            Vulnerabilities: [{ VulnerabilityID: 'SYNTHETIC-MEDIUM', Severity: 'MEDIUM' }],
          },
        ],
      }),
    ).toBe(true);
  });
});

describe('advisory database freshness', () => {
  const now = Date.parse('2026-12-04T12:00:00Z');
  it('accepts a measured update within 48 hours', () =>
    expect(assertDatabaseFreshness({ UpdatedAt: '2026-12-03T12:00:00Z' }, now)).toBe(true));
  it.each([
    undefined,
    {},
    { UpdatedAt: 'invalid' },
    { UpdatedAt: '2026-12-01T12:00:00Z' },
    { UpdatedAt: '2026-12-05T12:00:00Z' },
  ])('rejects missing, stale and implausibly future metadata', (metadata) =>
    expect(() => assertDatabaseFreshness(metadata, now)).toThrow(
      'IMAGE_SCANNER_DATABASE_MISSING_OR_STALE',
    ),
  );
});
