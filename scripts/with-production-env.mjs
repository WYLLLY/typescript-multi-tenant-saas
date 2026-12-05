import { readFileSync, lstatSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { parse } from 'dotenv';
const allowed = new Set([
  'test:e2e',
  'test:integration',
  'db:restore-drill',
  'demo:seed',
  'acceptance:restart',
]);
const command = process.argv[2];
if (!allowed.has(command) || process.argv.length !== 3)
  throw new Error('LOCAL_PROFILE_COMMAND_REFUSED');
const file = new URL('../.local/m7/host.env', import.meta.url);
const stat = lstatSync(file);
if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0)
  throw new Error('LOCAL_PROFILE_PERMISSIONS_INVALID');
const configuration = parse(readFileSync(file));
const db = new URL(configuration.MIGRATOR_DATABASE_URL ?? '');
if (
  !['local', 'ci'].includes(configuration.APP_MODE) ||
  configuration.PUBLIC_ORIGIN !== 'https://localhost:3447' ||
  !['127.0.0.1', 'localhost'].includes(db.hostname) ||
  db.port !== '55449' ||
  db.username !== 'p9_migrator' ||
  db.pathname !== '/projet9_local' ||
  db.search ||
  db.hash
)
  throw new Error('LOCAL_PROFILE_INVALID');
const result = spawnSync('pnpm', [command], {
  cwd: new URL('..', import.meta.url),
  env: {
    ...process.env,
    ...configuration,
    DOCKER_CONTEXT: process.env.DOCKER_CONTEXT ?? (process.env.CI ? 'default' : 'colima-apiqa'),
  },
  stdio: 'inherit',
});
if (result.error) throw new Error('LOCAL_PROFILE_EXECUTION_FAILED');
process.exitCode = result.status ?? 1;
