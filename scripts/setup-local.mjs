import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const path = resolve(root, '.env');
if (existsSync(path)) {
  console.log('Existing .env preserved. No credentials printed or overwritten.');
  process.exit(0);
}
const secret = () => randomBytes(32).toString('hex');
const admin = secret();
const roles = {
  AUTH: secret(),
  TENANT: secret(),
  BILLING: secret(),
  QUEUE: secret(),
  WEBHOOK: secret(),
  SIMULATOR: secret(),
};
const lines = [
  '# Generated synthetic LOCAL credentials. Never commit or reuse remotely.',
  'APP_MODE=local',
  'BILLING_MODE=simulation',
  `SIMULATION_WEBHOOK_SECRET=${secret()}`,
  'PUBLIC_ORIGIN=https://localhost:3443',
  'API_INTERNAL_URL=http://127.0.0.1:4100',
  'PORT=4100',
  'DB_PORT=55439',
  `PG_ADMIN_PASSWORD=${admin}`,
  `BFF_TOKEN=${secret()}`,
  `TOKEN_ENCRYPTION_KEY=${secret()}`,
  `CURSOR_SECRET=${secret()}`,
  `MIGRATOR_DATABASE_URL=postgresql://p9_migrator:${admin}@127.0.0.1:55439/projet9_local`,
  'SMTP_HOST=127.0.0.1',
  'SMTP_PORT=11025',
];
for (const [name, pass] of Object.entries(roles)) {
  lines.push(
    `${name}_DB_PASSWORD=${pass}`,
    `${name}_DATABASE_URL=postgresql://p9_${name.toLowerCase()}:${pass}@127.0.0.1:55439/projet9_local`,
  );
}
mkdirSync(resolve(root, '.local'), { recursive: true, mode: 0o700 });
writeFileSync(path, lines.join('\n') + '\n', { flag: 'wx', mode: 0o600 });
console.log('Created ignored .env with random synthetic local credentials (values not printed).');
