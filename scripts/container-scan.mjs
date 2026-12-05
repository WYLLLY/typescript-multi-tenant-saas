import { chmod, copyFile, lstat, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { withImageArchive } from './container-scan-archive.mjs';
import { caddyExceptions } from './container-caddy-exceptions.mjs';
import { docker, local, root, scanner, targets } from './container-common.mjs';
import {
  assertDatabaseFreshness,
  assertSecretReport,
  assertVulnerabilityReport,
  scanRequirements,
} from './container-policy.mjs';

const cache = join(local, 'trivy-cache'),
  archives = join(local, 'image-archives'),
  reports = join(local, 'scans');
for (const path of [cache, archives, reports]) await mkdir(path, { recursive: true, mode: 0o700 });
await writeFile(
  join(reports, 'receipt.json'),
  JSON.stringify({ state: 'RUNNING', scanner, createdAt: new Date().toISOString() }) + '\n',
  { mode: 0o600 },
);
function scan(args, mounts = []) {
  const command = ['image', 'fs'].includes(args[0])
    ? [args[0], '--disable-telemetry', '--skip-version-check', ...args.slice(1)]
    : args;
  return docker(
    [
      'run',
      '--rm',
      '--read-only',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges',
      '--user',
      `${process.getuid?.() ?? 1000}:${process.getgid?.() ?? 1000}`,
      '--tmpfs',
      '/tmp:rw,noexec,nosuid,size=2g,mode=1777',
      '--mount',
      `type=bind,src=${cache},dst=/cache`,
      '--mount',
      `type=bind,src=${reports},dst=/out`,
      ...mounts.flatMap((mount) => ['--mount', mount]),
      scanner,
      '--cache-dir',
      '/cache',
      ...command,
    ],
    { capture: true },
  );
}
scan(['image', '--download-db-only', '--no-progress']);
const database = JSON.parse(await readFile(join(cache, 'db/metadata.json'), 'utf8'));
assertDatabaseFreshness(database);
const version = scan(['version', '--format', 'json']);
const images = targets.map((target) => [`projet9-m7-${target}:local`, target]);
images.push(...['postgres', 'mailpit', 'caddy'].map((name) => [`projet9-m7-${name}:local`, name]));
const results = [];
let failed = false;
const build = JSON.parse(await readFile(join(local, 'image-build-receipt.json'), 'utf8'));
if (build.state !== 'PASS') failed = true;
for (const [image, name] of images) {
  const [metadata] = JSON.parse(docker(['image', 'inspect', image], { capture: true }));
  const expected = build.images.find((item) => item.target === name);
  if (!expected || expected.id !== metadata.Id)
    throw new Error('IMAGE_SCAN_BUILD_IDENTITY_MISMATCH');
  await withImageArchive(archives, (archive) =>
    scanArchivedImage(archive, name, metadata, expected),
  );
}
async function scanArchivedImage(archive, name, metadata, expected) {
  docker(['image', 'save', '--output', archive, metadata.Id]);
  await chmod(archive, 0o600);
  const manifest = JSON.parse(execFileSync('tar', ['-xOf', archive, 'manifest.json']).toString());
  if (
    manifest.length !== 1 ||
    !/^(?:blobs\/sha256\/[a-f0-9]{64}|[a-f0-9]{64}\.json)$/.test(manifest[0].Config)
  )
    throw new Error('IMAGE_ARCHIVE_IDENTITY_INVALID');
  const configId =
    'sha256:' +
    createHash('sha256')
      .update(execFileSync('tar', ['-xOf', archive, manifest[0].Config]))
      .digest('hex');
  const archiveHasher = createHash('sha256');
  for await (const chunk of createReadStream(archive)) archiveHasher.update(chunk);
  const archiveSha256 = archiveHasher.digest('hex');
  const mount = `type=bind,src=${archive},dst=/input/image.tar,readonly`;
  scan(
    [
      'image',
      '--input',
      '/input/image.tar',
      '--skip-db-update',
      '--no-progress',
      '--scanners',
      'vuln',
      '--list-all-pkgs',
      '--format',
      'json',
      '--output',
      `/out/${name}.json`,
    ],
    [mount],
  );
  scan(
    [
      'image',
      '--input',
      '/input/image.tar',
      '--skip-db-update',
      '--no-progress',
      '--scanners',
      'vuln',
      '--format',
      'cyclonedx',
      '--output',
      `/out/${name}.cdx.json`,
    ],
    [mount],
  );
  const report = JSON.parse(await readFile(join(reports, `${name}.json`), 'utf8'));
  let runtime = null;
  if (targets.includes(name)) {
    runtime = JSON.parse(
      docker(
        [
          'run',
          '--rm',
          '--network',
          'none',
          '--read-only',
          '--cap-drop',
          'ALL',
          '--security-opt',
          'no-new-privileges',
          '--entrypoint',
          'node',
          metadata.Id,
          '-e',
          'console.log(JSON.stringify({version:process.version,openssl:process.versions.openssl,nodeSha256:require("node:crypto").createHash("sha256").update(require("node:fs").readFileSync(process.execPath)).digest("hex")}))',
        ],
        { capture: true },
      ),
    );
    if (runtime.version !== 'v24.23.0') throw new Error('NODE_RUNTIME_VERSION_MISMATCH');
    const bomPath = join(reports, `${name}.cdx.json`);
    const bom = JSON.parse(await readFile(bomPath, 'utf8'));
    bom.components ??= [];
    bom.components.push(
      {
        type: 'application',
        name: 'Node.js',
        version: runtime.version.slice(1),
        hashes: [{ alg: 'SHA-256', content: runtime.nodeSha256 }],
        properties: [{ name: 'source', value: 'pinned official Node24.23.0 build image' }],
      },
      {
        type: 'library',
        name: 'OpenSSL embedded in Node.js',
        version: runtime.openssl,
        properties: [
          { name: 'linkage', value: 'static; independent of the patched OS libssl package' },
        ],
      },
    );
    await writeFile(bomPath, JSON.stringify(bom, null, 2) + '\n', { mode: 0o600 });
  }
  let state = 'PASS';
  let failureCode = null;
  let exception = null;
  try {
    if (name === 'caddy') exception = await caddyExceptions(metadata, expected.id);
    assertVulnerabilityReport(report, {
      imageId: configId,
      requiredTypes: scanRequirements(name),
      allowedFindings: exception?.allowedFindings ?? [],
    });
    if (exception) state = 'PASS_WITH_ACCEPTED_EXCEPTIONS';
  } catch (error) {
    state = 'FAIL';
    failureCode = /^[A-Z_]{1,100}$/.test(error?.message ?? '')
      ? error.message
      : 'IMAGE_POLICY_VALIDATION_FAILED';
    failed = true;
  }
  const highCritical = (report.Results ?? [])
    .flatMap((result) => result.Vulnerabilities ?? [])
    .filter((finding) => ['HIGH', 'CRITICAL'].includes(finding.Severity))
    .map((finding) => ({
      id: finding.VulnerabilityID,
      severity: finding.Severity,
      package: finding.PkgName,
      installed: finding.InstalledVersion,
      fixed: finding.FixedVersion ?? null,
    }));
  results.push({
    name,
    configId,
    archiveSha256,
    exception,
    runtime,
    failureCode,
    imageId: metadata.Id,
    architecture: metadata.Architecture,
    state,
    highCritical,
  });
  console.log(`${name}: ${state}; ${highCritical.length} High/Critical findings`);
}
const input = join(local, 'dependency-input');
await mkdir(input, { recursive: true, mode: 0o700 });
for (const name of ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml'])
  await copyFile(join(root, name), join(input, name));
scan(
  [
    'fs',
    '--skip-db-update',
    '--no-progress',
    '--scanners',
    'vuln',
    '--list-all-pkgs',
    '--format',
    'json',
    '--output',
    '/out/dependencies.json',
    '/input',
  ],
  [`type=bind,src=${input},dst=/input,readonly`],
);
try {
  assertVulnerabilityReport(
    JSON.parse(await readFile(join(reports, 'dependencies.json'), 'utf8')),
    { requiredTypes: scanRequirements('dependencies') },
  );
} catch {
  failed = true;
}
// Scan only Git-eligible source, never ignored credentials, dependencies or backups.
const source = await mkdtemp(join(local, 'source-input-'));
const files = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
  { cwd: root },
)
  .toString()
  .split('\0')
  .filter(Boolean);
for (const path of new Set(files)) {
  if (!(await lstat(join(root, path))).isFile())
    throw new Error('SOURCE_SCAN_REQUIRES_REGULAR_FILES');
  const destination = join(source, path);
  await mkdir(join(destination, '..'), { recursive: true, mode: 0o700 });
  await copyFile(join(root, path), destination);
}
scan(
  [
    'fs',
    '--scanners',
    'secret',
    '--no-progress',
    '--format',
    'json',
    '--output',
    '/out/secrets.json',
    '/input',
  ],
  [`type=bind,src=${source},dst=/input,readonly`],
);
const secrets = JSON.parse(await readFile(join(reports, 'secrets.json'), 'utf8'));
try {
  assertSecretReport(secrets);
} catch {
  failed = true;
}
const secretCount = (secrets.Results ?? []).reduce(
  (count, result) => count + (result.Secrets?.length ?? 0),
  0,
);
if (secretCount) failed = true;
await writeFile(
  join(reports, 'receipt.json'),
  JSON.stringify(
    {
      createdAt: new Date().toISOString(),
      scanner,
      buildState: build.state,
      version: JSON.parse(version),
      database,
      databaseMaximumAgeHours: 48,
      lockfileSha256: createHash('sha256')
        .update(await readFile(join(root, 'pnpm-lock.yaml')))
        .digest('hex'),
      results,
      secretCount,
      state: failed
        ? 'FAIL'
        : results.some((result) => result.exception)
          ? 'PASS_WITH_ACCEPTED_EXCEPTIONS'
          : 'PASS',
      exceptions: results
        .filter((result) => result.exception)
        .map((result) => ({
          imageId: result.imageId,
          configId: result.configId,
          ...result.exception,
        })),
    },
    null,
    2,
  ) + '\n',
  { mode: 0o600 },
);
if (failed) throw new Error('LOCAL_RELEASE_SCAN_GATE_FAILED');
console.log(
  'Pinned scanner, fresh advisory metadata, image/dependency gates and source-secret scan passed.',
);
