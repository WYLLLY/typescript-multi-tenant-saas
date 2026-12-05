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
  'APP_MODE',
  'RUNTIME_NETWORK',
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
  'RUNTIME_NETWORK',
  'PORT',
  'PUBLIC_ORIGIN',
  'BFF_TOKEN',
  'AUTH_DATABASE_URL',
  'TENANT_DATABASE_URL',
  'TOKEN_ENCRYPTION_KEY',
  'CURSOR_SECRET',
  'BILLING_MODE',
  'WEBHOOK_DATABASE_URL',
  'SIMULATOR_DATABASE_URL',
  'SIMULATION_WEBHOOK_SECRET',
]) {
  if (process.env[name]) apiEnv[name] = process.env[name];
}
for (const name of [
  'PATH',
  'HOME',
  'TMPDIR',
  'LANG',
  'APP_MODE',
  'RUNTIME_NETWORK',
  'QUEUE_DATABASE_URL',
  'BILLING_DATABASE_URL',
  'SIMULATOR_DATABASE_URL',
  'BILLING_MODE',
  'PUBLIC_ORIGIN',
  'SIMULATION_WEBHOOK_SECRET',
  'TOKEN_ENCRYPTION_KEY',
  'SMTP_HOST',
  'SMTP_PORT',
]) {
  if (process.env[name]) workerEnv[name] = process.env[name];
}
const children: ChildProcess[] = [];
function start(args: string[], env: NodeJS.ProcessEnv) {
  // Dependencies must already be installed. A relocated production snapshot
  // must not trigger pnpm's automatic install or package-registry requests.
  env.pnpm_config_verify_deps_before_run = 'warn';
  env.pnpm_config_offline = 'true';
  env.npm_config_offline = 'true';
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
