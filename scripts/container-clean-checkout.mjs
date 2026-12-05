import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmod, lstat, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { local, root } from './container-common.mjs';

const sha = process.argv[2];
if (!/^[0-9a-f]{40}$/.test(sha ?? '')) throw new Error('CLEAN_INSTALL_REQUIRES_EXACT_COMMIT_SHA');
const resolved = execFileSync('git', ['rev-parse', '--verify', `${sha}^{commit}`], { cwd: root })
  .toString()
  .trim();
if (resolved !== sha) throw new Error('CLEAN_INSTALL_REQUIRES_EXACT_COMMIT_SHA');
const entries = execFileSync('git', ['ls-tree', '-r', '-z', sha], { cwd: root })
  .toString()
  .split('\0')
  .filter(Boolean);
for (const entry of entries) {
  const [metadata, path] = entry.split('\t');
  if (
    !/^100(?:644|755) blob /.test(metadata) ||
    /(^|\/)(node_modules|\.next|dist|\.local)(\/|$)/.test(path) ||
    (/(^|\/)\.env(?:\.[^/]*)?$/.test(path) && !path.endsWith('.env.example'))
  )
    throw new Error('CLEAN_INSTALL_UNSAFE_ARCHIVE_INPUT');
}
await mkdir(local, { recursive: true, mode: 0o700 });
const snapshot = await mkdtemp(join(local, 'clean-checkout-'));
await chmod(snapshot, 0o700);
const archive = execFileSync('git', ['archive', '--format=tar', sha], {
  cwd: root,
  maxBuffer: 64 * 1024 * 1024,
});
execFileSync('tar', ['-x', '--no-same-owner', '-f', '-', '-C', snapshot], { input: archive });
try {
  await lstat(join(snapshot, 'node_modules'));
  throw new Error('CLEAN_INSTALL_HOST_DEPENDENCIES_REFUSED');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const receipt = {
  commit: sha,
  snapshot,
  createdAt: new Date().toISOString(),
  dependencyMode:
    'fresh frozen install with a new isolated package store; no copied node_modules or .env',
  state: 'RUNNING',
  steps: [],
};
const receiptPath = join(local, 'clean-checkout-receipt.json');
const save = () => writeFile(receiptPath, JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600 });
await save();
const env = {
  CI: 'true',
  NEXT_TELEMETRY_DISABLED: '1',
  npm_config_userconfig: '/dev/null',
  npm_config_globalconfig: '/dev/null',
  PNPM_HOME: join(snapshot, '.pnpm-home'),
};
for (const key of ['PATH', 'HOME', 'TMPDIR', 'LANG', 'SSL_CERT_FILE', 'NODE_EXTRA_CA_CERTS'])
  if (process.env[key]) env[key] = process.env[key];
const steps = [
  [
    'install',
    '--frozen-lockfile',
    '--strict-peer-dependencies',
    '--store-dir',
    join(snapshot, '.pnpm-store'),
  ],
  ['exec', 'prisma', 'generate', '--config', 'infra/prisma-generate.config.ts'],
  ['contracts:check'],
  ['typecheck'],
  ['lint'],
  ['format:check'],
  ['test:unit'],
  ['build'],
];
for (const args of steps) {
  const started = Date.now();
  const result = spawnSync('pnpm', args, { cwd: snapshot, env, stdio: 'inherit' });
  receipt.steps.push({
    command: ['pnpm', ...args],
    exitCode: result.status,
    elapsedMs: Date.now() - started,
  });
  if (result.error || result.status !== 0) {
    receipt.state = 'FAIL';
    await save();
    throw new Error('CLEAN_CHECKOUT_ACCEPTANCE_FAILED');
  }
  await save();
}
receipt.lockfileSha256 = createHash('sha256')
  .update(await readFile(join(snapshot, 'pnpm-lock.yaml')))
  .digest('hex');
receipt.state = 'PASS';
await save();
console.log(
  `Clean-checkout installation/build acceptance passed for ${sha}. PostgreSQL, container/browser/provider and remote CI are separate gates.`,
);
