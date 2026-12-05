// Release scan policy is kept separate from scanner process orchestration.
export function scanRequirements(name) {
  if (['web', 'api', 'worker', 'migrate'].includes(name)) return ['debian', 'node-pkg'];
  if (name === 'postgres') return ['alpine'];
  if (['caddy', 'mailpit'].includes(name)) return ['alpine', 'gobinary'];
  if (name === 'dependencies') return ['pnpm'];
  throw new Error('IMAGE_SCAN_ARTIFACT_UNSUPPORTED');
}
export function assertVulnerabilityReport(
  report,
  { imageId, requiredTypes = [], allowedFindings = [] } = {},
) {
  if (
    report?.SchemaVersion !== 2 ||
    typeof report.ArtifactName !== 'string' ||
    !Array.isArray(report.Results) ||
    !report.Results.length
  )
    throw new Error('IMAGE_SCAN_REPORT_INVALID');
  if (imageId && report.Metadata?.ImageID !== imageId)
    throw new Error('IMAGE_SCAN_IDENTITY_MISMATCH');
  for (const type of requiredTypes)
    if (
      !report.Results.some(
        (result) =>
          result.Type === type && Array.isArray(result.Packages) && result.Packages.length,
      )
    )
      throw new Error('IMAGE_SCAN_REQUIRED_INVENTORY_MISSING');
  let packages = 0;
  for (const result of report.Results) {
    if (
      !result ||
      typeof result.Target !== 'string' ||
      !['os-pkgs', 'lang-pkgs'].includes(result.Class)
    )
      throw new Error('IMAGE_SCAN_REPORT_INVALID');
    if (result.Packages !== undefined && !Array.isArray(result.Packages))
      throw new Error('IMAGE_SCAN_REPORT_INVALID');
    packages += result.Packages?.length ?? 0;
    if (result.Vulnerabilities !== undefined && !Array.isArray(result.Vulnerabilities))
      throw new Error('IMAGE_SCAN_REPORT_INVALID');
    for (const finding of result.Vulnerabilities ?? []) {
      if (
        !finding ||
        typeof finding.VulnerabilityID !== 'string' ||
        !['UNKNOWN', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(finding.Severity)
      )
        throw new Error('IMAGE_SCAN_REPORT_INVALID');
      const accepted = allowedFindings.some(
        (rule) =>
          result.Type === 'gobinary' &&
          result.Target === 'usr/bin/caddy' &&
          rule.id === finding.VulnerabilityID &&
          rule.package === finding.PkgName &&
          rule.version === finding.InstalledVersion &&
          rule.severity === finding.Severity,
      );
      if (['HIGH', 'CRITICAL'].includes(finding.Severity) && !accepted)
        throw new Error('IMAGE_VULNERABILITY_GATE_FAILED');
    }
  }
  if (!packages) throw new Error('IMAGE_SCAN_REPORT_EMPTY_INVENTORY');
  return true;
}

export function assertCaddyExceptionBinding(policy, observed, now = Date.now()) {
  if (
    policy?.scope !== 'LOCAL_SIMULATION_ONLY' ||
    !Number.isFinite(Date.parse(policy.expiresAt)) ||
    now >= Date.parse(policy.expiresAt) ||
    Date.parse(policy.expiresAt) - Date.parse(policy.reviewedAt) > 30 * 24 * 60 * 60_000 ||
    !Number.isFinite(Date.parse(policy.reviewedAt)) ||
    Date.parse(policy.reviewedAt) > now + 5 * 60_000
  )
    throw new Error('CADDY_EXCEPTION_EXPIRED_OR_INVALID');
  for (const key of ['configSha256', 'composeSha256', 'recipeSha256', 'adaptedSha256'])
    if (!/^[a-f0-9]{64}$/.test(observed[key] ?? '') || observed[key] !== policy[key])
      throw new Error('CADDY_EXCEPTION_BINDING_MISMATCH');
  if (
    !policy.binaries?.[observed.architecture] ||
    policy.binaries[observed.architecture] !== observed.binarySha256 ||
    observed.version !== policy.version ||
    !observed.localTopology ||
    !observed.closedHandlers ||
    !observed.imageId ||
    observed.imageId !== observed.buildImageId
  )
    throw new Error('CADDY_EXCEPTION_BINDING_MISMATCH');
  if (!Array.isArray(policy.findings) || policy.findings.length !== 2)
    throw new Error('CADDY_EXCEPTION_SCOPE_INVALID');
  return policy.findings;
}

export function assertSecretReport(report) {
  if (
    report?.SchemaVersion !== 2 ||
    typeof report.ArtifactName !== 'string' ||
    !Array.isArray(report.Results)
  )
    throw new Error('SOURCE_SECRET_REPORT_INVALID');
  for (const result of report.Results) {
    if (result.Secrets !== undefined && !Array.isArray(result.Secrets))
      throw new Error('SOURCE_SECRET_REPORT_INVALID');
    if (result.Secrets?.length) throw new Error('SOURCE_SECRET_GATE_FAILED');
  }
  return true;
}

export function assertDatabaseFreshness(metadata, now = Date.now()) {
  const updated = Date.parse(metadata?.UpdatedAt ?? '');
  if (!Number.isFinite(updated) || updated > now + 5 * 60_000 || now - updated > 48 * 60 * 60_000)
    throw new Error('IMAGE_SCANNER_DATABASE_MISSING_OR_STALE');
  return true;
}
