import { randomBytes } from 'node:crypto';
import { readFileSync, appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'dotenv';

const path = resolve(import.meta.dirname, '../.env');
const raw = readFileSync(path, 'utf8'),
  values = parse(raw);
const base = new URL(values.MIGRATOR_DATABASE_URL ?? '');
if (
  values.APP_MODE !== 'local' ||
  !['127.0.0.1', 'localhost'].includes(base.hostname) ||
  base.pathname !== '/projet9_local'
)
  throw new Error('Billing setup requires the isolated local demo');
if (values.BILLING_MODE && values.BILLING_MODE !== 'simulation')
  throw new Error('Only local billing simulation is allowed');
if (/^\s*STRIPE_(SECRET_KEY|WEBHOOK_SECRET)\s*=/m.test(raw))
  throw new Error('Real provider configuration is outside local simulation scope');
const lines = [];
for (const name of ['WEBHOOK', 'SIMULATOR']) {
  const passwordKey = `${name}_DB_PASSWORD`,
    urlKey = `${name}_DATABASE_URL`;
  if (values[urlKey] && !values[passwordKey])
    throw new Error('Incomplete existing local role configuration');
  const password = values[passwordKey] ?? randomBytes(32).toString('hex');
  if (!/^[a-f0-9]{64}$/.test(password)) throw new Error('Invalid local role configuration');
  if (!values[passwordKey]) lines.push(`${passwordKey}=${password}`);
  if (!values[urlKey]) {
    const url = new URL(base);
    url.username = `p9_${name.toLowerCase()}`;
    url.password = password;
    lines.push(`${urlKey}=${url}`);
  }
}
if (!values.BILLING_MODE) lines.push('BILLING_MODE=simulation');
if (!values.SIMULATION_WEBHOOK_SECRET)
  lines.push(`SIMULATION_WEBHOOK_SECRET=${randomBytes(32).toString('hex')}`);
if (lines.length)
  appendFileSync(
    path,
    '\n# Local-only synthetic M5 billing configuration.\n' + lines.join('\n') + '\n',
    { mode: 0o600 },
  );
console.log(
  lines.length
    ? 'Appended missing local billing settings; existing values preserved, none printed.'
    : 'Local billing settings already present; no values changed.',
);
