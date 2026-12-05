import { expect, it } from 'vitest';
import {
  apiRuntime,
  webRuntime,
  workerRuntime,
  type RuntimeEnvironment,
} from '../../packages/runtime/src/config';
function fixture(): RuntimeEnvironment {
  const env: RuntimeEnvironment = {
    APP_MODE: 'local',
    BILLING_MODE: 'simulation',
    PUBLIC_ORIGIN: 'https://localhost:3443',
    BFF_TOKEN: 'synthetic-bff-key-for-closed-runtime-tests',
    CURSOR_SECRET: 'synthetic-cursor-key-for-closed-runtime-tests',
    SIMULATION_WEBHOOK_SECRET: 'synthetic-signing-key-for-closed-runtime-tests',
    TOKEN_ENCRYPTION_KEY: '0123456789abcdef'.repeat(4),
  };
  for (const role of ['AUTH', 'TENANT', 'WEBHOOK', 'SIMULATOR', 'QUEUE', 'BILLING'])
    env[`${role}_DATABASE_URL`] =
      `postgresql://p9_${role.toLowerCase()}:synthetic-local-password@127.0.0.1:55439/projet9_local`;
  return env;
}
it('accepts known isolated host and explicitly selected container endpoints', () => {
  expect(apiRuntime(fixture())).toEqual({ host: '127.0.0.1', port: 4100 });
  const container = { ...fixture(), RUNTIME_NETWORK: 'container' };
  for (const key of Object.keys(container))
    if (key.endsWith('_DATABASE_URL'))
      container[key] = container[key]!.replace('127.0.0.1:55439', 'db:5432');
  expect(apiRuntime(container).host).toBe('0.0.0.0');
  expect(workerRuntime({ ...container, SMTP_HOST: 'mail', SMTP_PORT: '1025' })).toEqual({
    smtpHost: 'mail',
    smtpPort: 1025,
  });
});
it.each([
  { APP_MODE: 'production' },
  { PUBLIC_ORIGIN: 'http://localhost:3443' },
  { PUBLIC_ORIGIN: 'https://example.test' },
  { RUNTIME_NETWORK: 'public' },
  { BFF_TOKEN: 'short' },
  { BFF_TOKEN: 'A'.repeat(40) },
  { TOKEN_ENCRYPTION_KEY: 'ab'.repeat(32) },
  { TOKEN_ENCRYPTION_KEY: 'ABAb aBab ACAc aCac'.replaceAll(' ', '').repeat(4) },
  { STRIPE_SECRET_KEY: 'synthetic' },
  { OTEL_EXPORTER_OTLP_ENDPOINT: 'https://example.test' },
  { AUTH_DATABASE_URL: 'postgresql://p9_auth:synthetic@127.0.0.1:5439/projet9_local' },
  { AUTH_DATABASE_URL: 'postgresql://p9_auth:synthetic@example.test:55439/projet9_local' },
  { AUTH_DATABASE_URL: 'postgresql://p9_auth:synthetic@127.0.0.1:55439/projet9_local?options=x' },
  { AUTH_DATABASE_URL: 'postgresql://p9_migrator:synthetic@127.0.0.1:55439/projet9_local' },
])('rejects unsafe configuration without including values in errors (%j)', (patch) => {
  expect(() => apiRuntime({ ...fixture(), ...patch })).toThrow(/^RUNTIME_CONFIG_INVALID$/);
});
it('refuses extra serving privileges and unsafe local mail endpoints', () => {
  expect(() =>
    apiRuntime({ ...fixture(), NODE_ENV: 'production', MIGRATOR_DATABASE_URL: 'synthetic' }),
  ).toThrow('RUNTIME_CONFIG_INVALID');
  expect(() => workerRuntime({ ...fixture(), SMTP_HOST: 'example.test' })).toThrow(
    'RUNTIME_CONFIG_INVALID',
  );
});
it('accepts a narrow BFF environment and refuses privileged or unknown upstreams', () => {
  const env = {
    APP_MODE: 'local',
    PUBLIC_ORIGIN: 'https://localhost:3443',
    BFF_TOKEN: fixture().BFF_TOKEN,
    API_INTERNAL_URL: 'http://127.0.0.1:4100',
  };
  expect(webRuntime(env).apiOrigin).toBe(env.API_INTERNAL_URL);
  expect(() => webRuntime({ ...env, AUTH_DATABASE_URL: 'synthetic' })).toThrow(
    'RUNTIME_CONFIG_INVALID',
  );
  expect(() => webRuntime({ ...env, PG_ADMIN_PASSWORD: 'synthetic' })).toThrow(
    'RUNTIME_CONFIG_INVALID',
  );
  expect(() => webRuntime({ ...env, API_INTERNAL_URL: 'http://localhost:9999' })).toThrow(
    'RUNTIME_CONFIG_INVALID',
  );
});
