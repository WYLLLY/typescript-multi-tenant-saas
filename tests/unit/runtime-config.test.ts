import { afterEach, expect, it, vi } from 'vitest';
import { createApi } from '../../apps/api/src/app';
import request from 'supertest';

function fixture() {
  vi.stubEnv('APP_MODE', 'local');
  vi.stubEnv('BILLING_MODE', 'simulation');
  vi.stubEnv('PUBLIC_ORIGIN', 'http://localhost:3443');
  vi.stubEnv('BFF_TOKEN', 'synthetic-bff-key-for-closed-runtime-tests');
  vi.stubEnv('CURSOR_SECRET', 'synthetic-cursor-key-for-closed-runtime-tests');
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', '0123456789abcdef'.repeat(4));
  vi.stubEnv('SIMULATION_WEBHOOK_SECRET', 'synthetic-signing-key-for-closed-runtime-tests');
  for (const name of ['AUTH', 'TENANT', 'WEBHOOK', 'SIMULATOR'])
    vi.stubEnv(
      `${name}_DATABASE_URL`,
      `postgresql://p9_${name.toLowerCase()}:synthetic@127.0.0.1:55439/projet9_local`,
    );
}
afterEach(() => vi.unstubAllEnvs());
it('refuses an insecure public origin before constructing a serving API', async () => {
  fixture();
  let accepted = false;
  try {
    const app = await createApi();
    accepted = true;
    await app.close();
  } catch {
    /* Refusal is the required behavior. */
  }
  expect(accepted, 'An HTTP public origin must never be accepted').toBe(false);
});
it('emits bounded operational HTTP metadata without private request values', async () => {
  fixture();
  vi.stubEnv('PUBLIC_ORIGIN', 'https://localhost:3443');
  const logs: string[] = [];
  const app = await createApi({
    operationSink: {
      write: (chunk: string) => {
        logs.push(chunk);
      },
    },
  });
  try {
    await app.init();
    expect(
      (
        await request(app.getHttpServer())
          .get('/api/v1/health/live?token=synthetic-private-url')
          .set('X-BFF-Token', process.env.BFF_TOKEN!)
          .set('Cookie', '__Host-session=synthetic-private-cookie')
          .set('Authorization', 'Bearer synthetic-private-authorization')
      ).status,
    ).toBe(200);
    await request(app.getHttpServer())
      .get('/api/v1/health/live')
      .set('X-BFF-Token', process.env.BFF_TOKEN!)
      .expect(200);
    expect(logs.filter((line) => JSON.parse(line).event === 'trace.finished')).toHaveLength(2);
    expect(logs.length, 'Serving requests must emit safe operational evidence').toBeGreaterThan(0);
    expect(logs.join('')).not.toMatch(/synthetic-private|Bearer|__Host-session|token=/);
  } finally {
    await app.close();
  }
});
