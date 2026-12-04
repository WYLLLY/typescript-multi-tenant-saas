import { constants } from 'node:fs';
import { cp, lstat, mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const local = join(root, '.local');
await mkdir(local, { recursive: true, mode: 0o700 });
const snapshot = await mkdtemp(join(local, 'production-build-'));
const names = new Set(
  execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
  })
    .toString()
    .split('\0')
    .filter(Boolean),
);
const files = [];
for (const name of [...names].sort()) {
  if (/(^|\/)\.env(?:\.[^/]*)?$/.test(name) && !name.endsWith('.env.example'))
    throw new Error('Environment files are excluded from production snapshots');
  const source = join(root, name);
  const stat = await lstat(source);
  if (!stat.isFile())
    throw new Error('Production snapshots accept regular Git-eligible files only');
  const contents = await readFile(source);
  const destination = join(snapshot, name);
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, contents, { mode: stat.mode });
  files.push({ path: name, sha256: createHash('sha256').update(contents).digest('hex') });
}
// Reuse the locked local dependency tree in a separate directory. Copy-on-write
// where supported, ordinary copy otherwise: no symlink to the source build, no
// install/network, and no mutation of the original generated Prisma client.
await cp(join(root, 'node_modules'), join(snapshot, 'node_modules'), {
  recursive: true,
  dereference: false,
  verbatimSymlinks: true,
  mode: constants.COPYFILE_FICLONE,
});
for (const name of ['next', 'typescript', '@prisma/client', '@nestjs/core', 'react']) {
  if (
    !(await realpath(join(snapshot, 'node_modules', name))).startsWith(
      join(snapshot, 'node_modules') + sep,
    )
  )
    throw new Error('A copied runtime dependency resolves outside the isolated snapshot');
}
const env = {
  NEXT_TELEMETRY_DISABLED: '1',
  CI: 'true',
  // The copied workspace state contains the original absolute path. Validate
  // and warn about that expected relocation; never auto-install during a build.
  pnpm_config_verify_deps_before_run: 'warn',
  pnpm_config_offline: 'true',
  npm_config_offline: 'true',
};
for (const key of ['PATH', 'HOME', 'TMPDIR', 'LANG'])
  if (process.env[key]) env[key] = process.env[key];
console.log(`Building isolated source/output snapshot: ${snapshot}`);
console.log('Dependencies copied locally; no .env, source .next/dist or credentials copied.');
const result = spawnSync('pnpm', ['build'], { cwd: snapshot, env, stdio: 'inherit' });
const receipt = {
  snapshot,
  sourceBaseCommit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root }).toString().trim(),
  createdAt: new Date().toISOString(),
  buildExitCode: result.status,
  dependencyMode: 'copied locked local node_modules; no fresh install or network',
  files,
};
await writeFile(
  join(local, 'last-production-build.json'),
  JSON.stringify(receipt, null, 2) + '\n',
  { mode: 0o600 },
);
if (result.error) throw result.error;
if (result.status !== 0) process.exitCode = result.status ?? 1;
