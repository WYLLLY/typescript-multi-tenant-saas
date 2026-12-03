import 'dotenv/config';
import { spawn, type ChildProcess } from 'node:child_process';

// Next never inherits database, worker, encryption or Stripe credentials.
const production = process.argv.includes('--production');
const mode = production ? 'production' : 'development';
const webEnv: NodeJS.ProcessEnv = { NODE_ENV: mode };
const apiEnv: NodeJS.ProcessEnv = { NODE_ENV: mode };
const workerEnv: NodeJS.ProcessEnv = { NODE_ENV: mode };
for (const name of [
  'PATH',
  'HOME',
  'TMPDIR',
  'LANG',
  'PUBLIC_ORIGIN',
  'API_INTERNAL_URL',
  'BFF_TOKEN',
]) {
  if (process.env[name]) webEnv[name] = process.env[name];
}
for (const name of [
  'PATH',
  'HOME',
  'TMPDIR',
  'LANG',
  'APP_MODE',
  'PORT',
  'PUBLIC_ORIGIN',
  'BFF_TOKEN',
  'AUTH_DATABASE_URL',
  'TENANT_DATABASE_URL',
  'TOKEN_ENCRYPTION_KEY',
  'CURSOR_SECRET',
]) {
  if (process.env[name]) apiEnv[name] = process.env[name];
}
for (const name of [
  'PATH',
  'HOME',
  'TMPDIR',
  'LANG',
  'APP_MODE',
  'QUEUE_DATABASE_URL',
  'TOKEN_ENCRYPTION_KEY',
  'SMTP_HOST',
  'SMTP_PORT',
]) {
  if (process.env[name]) workerEnv[name] = process.env[name];
}
const children: ChildProcess[] = [];
function start(args: string[], env: NodeJS.ProcessEnv) {
  const child = spawn('pnpm', args, { stdio: 'inherit', env });
  children.push(child);
  child.on('exit', (code) => {
    if (code && !stopping) stop(code);
  });
}
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  process.exitCode = code;
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
start([production ? 'start:api' : 'dev:api'], apiEnv);
start([production ? 'start:web' : 'dev:web'], webEnv);
start([production ? 'start:worker' : 'dev:worker'], workerEnv);
