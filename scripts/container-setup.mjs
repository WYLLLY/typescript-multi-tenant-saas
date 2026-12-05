import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { parse } from 'dotenv';
import { join } from 'node:path';
import { local, root } from './container-common.mjs';

const source = parse(await readFile(join(root, '.env'), 'utf8'));
await mkdir(local, { recursive: true, mode: 0o700 });
await chmod(local, 0o700);
const base = {
  APP_MODE: process.env.CI ? 'ci' : 'local',
  BILLING_MODE: 'simulation',
  RUNTIME_NETWORK: 'container',
  PUBLIC_ORIGIN: 'https://localhost:3447',
};
function value(key) {
  if (!source[key] || /[\r\n]/.test(source[key]))
    throw new Error('LOCAL_CONTAINER_CONFIGURATION_INCOMPLETE');
  return source[key];
}
function db(key, host = 'db', port = '5432') {
  const url = new URL(value(key));
  if (
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    url.pathname !== '/projet9_local' ||
    url.search ||
    url.hash
  )
    throw new Error('LOCAL_CONTAINER_DATABASE_CONFIGURATION_REFUSED');
  url.hostname = host;
  url.port = port;
  return url.toString();
}
const web = {
  APP_MODE: base.APP_MODE,
  RUNTIME_NETWORK: base.RUNTIME_NETWORK,
  PUBLIC_ORIGIN: base.PUBLIC_ORIGIN,
  API_INTERNAL_URL: 'http://api:4100',
  BFF_TOKEN: value('BFF_TOKEN'),
};
const api = { ...base, PORT: '4100' };
for (const name of ['AUTH', 'TENANT', 'WEBHOOK', 'SIMULATOR'])
  api[`${name}_DATABASE_URL`] = db(`${name}_DATABASE_URL`);
for (const key of [
  'BFF_TOKEN',
  'TOKEN_ENCRYPTION_KEY',
  'CURSOR_SECRET',
  'SIMULATION_WEBHOOK_SECRET',
])
  api[key] = value(key);
const worker = {
  ...base,
  TOKEN_ENCRYPTION_KEY: value('TOKEN_ENCRYPTION_KEY'),
  SMTP_HOST: 'mail',
  SMTP_PORT: '1025',
};
for (const name of ['QUEUE', 'BILLING', 'SIMULATOR'])
  worker[`${name}_DATABASE_URL`] = db(`${name}_DATABASE_URL`);
const migrate = { APP_MODE: 'local', MIGRATOR_DATABASE_URL: db('MIGRATOR_DATABASE_URL') };
for (const name of ['AUTH', 'TENANT', 'BILLING', 'QUEUE', 'WEBHOOK', 'SIMULATOR'])
  migrate[`${name}_DB_PASSWORD`] = value(`${name}_DB_PASSWORD`);
const host = {
  ...source,
  APP_MODE: base.APP_MODE,
  RUNTIME_NETWORK: 'host',
  PUBLIC_ORIGIN: base.PUBLIC_ORIGIN,
  API_INTERNAL_URL: 'http://127.0.0.1:4100',
  DB_PORT: '55449',
  MAILPIT_URL: 'http://127.0.0.1:18027',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '11027',
  COMPOSE_PROJECT_NAME: 'projet9-m7',
};
for (const key of Object.keys(host))
  if (key.endsWith('_DATABASE_URL')) host[key] = db(key, '127.0.0.1', '55449');
for (const [name, values] of Object.entries({
  web,
  api,
  worker,
  migrate,
  host,
  compose: { PG_ADMIN_PASSWORD: value('PG_ADMIN_PASSWORD') },
})) {
  const file = join(local, `${name}.env`);
  await writeFile(
    file,
    Object.entries(values)
      .map(([key, val]) => `${key}=${val}`)
      .join('\n') + '\n',
    { mode: 0o600 },
  );
  await chmod(file, 0o600);
}
console.log('Prepared isolated M7 role-specific runtime files (0600); no credentials printed.');
