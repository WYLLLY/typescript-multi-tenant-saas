import Stripe from 'stripe';
import { afterEach, expect, it, vi } from 'vitest';
import { signSyntheticEvent, verifySyntheticWebhook } from '../../apps/api/src/billing/webhook';
import {
  SIMULATION_ACCOUNT,
  simulationMode,
  type SyntheticEvent,
} from '../../apps/api/src/billing/types';
import { replayBilling } from '../../scripts/replay-billing';
const secret = 'synthetic-signing-secret-for-offline-fixtures';
const event: SyntheticEvent = {
  id: 'evt_sim_unit',
  object: 'event',
  account: SIMULATION_ACCOUNT,
  livemode: false,
  created: 1,
  type: 'invoice.paid',
  data: { object: { customer: 'cus_sim_unit', id: 'sub_sim_unit', object: 'subscription' } },
};
afterEach(() => vi.unstubAllEnvs());
it('verifies exact synthetic bytes without any provider API or event-created ordering', () => {
  const s = signSyntheticEvent(event, secret);
  expect(verifySyntheticWebhook(s.raw, s.signature, secret).id).toBe(event.id);
  expect(() =>
    verifySyntheticWebhook(Buffer.from(s.raw.toString() + ' '), s.signature, secret),
  ).toThrow('WEBHOOK_INVALID');
  expect(() => verifySyntheticWebhook(s.raw, s.signature, 'other-secret')).toThrow(
    'WEBHOOK_INVALID',
  );
});
it('rejects duplicate or malformed signature timestamps, stale/future headers, live events and malformed signed JSON', () => {
  const s = signSyntheticEvent(event, secret),
    now = Math.floor(Date.now() / 1000);
  for (const signature of [
    `t=${now},${s.signature}`,
    `t=invalid,${s.signature}`,
    s.signature.replace(`t=${now}`, `t=${now + 600}`),
    Stripe.webhooks.generateTestHeaderString({
      payload: s.raw.toString(),
      secret,
      timestamp: now - 600,
    }),
    Stripe.webhooks.generateTestHeaderString({
      payload: s.raw.toString(),
      secret,
      timestamp: now + 600,
    }),
  ])
    expect(() => verifySyntheticWebhook(s.raw, signature, secret)).toThrow('WEBHOOK_INVALID');
  for (const body of [
    '{',
    JSON.stringify({ ...event, livemode: true }),
    JSON.stringify({ ...event, account: 'acct_unrecognized' }),
    JSON.stringify({ ...event, data: { object: { customer: 'not-customer' } } }),
  ]) {
    const header = Stripe.webhooks.generateTestHeaderString({ payload: body, secret });
    expect(() => verifySyntheticWebhook(Buffer.from(body), header, secret)).toThrow(
      'WEBHOOK_INVALID',
    );
  }
});
it('only enables explicit local/CI simulation and refuses provider key configuration', () => {
  vi.stubEnv('BILLING_MODE', 'simulation');
  vi.stubEnv('APP_MODE', 'ci');
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', '');
  expect(() => simulationMode()).not.toThrow();
  vi.stubEnv('APP_MODE', 'production');
  expect(() => simulationMode()).toThrow();
  vi.stubEnv('APP_MODE', 'local');
  vi.stubEnv('BILLING_MODE', 'stripe');
  expect(() => simulationMode()).toThrow();
  vi.stubEnv('BILLING_MODE', 'simulation');
  vi.stubEnv('STRIPE_SECRET_KEY', 'synthetic-forbidden-key');
  expect(() => simulationMode()).toThrow();
});
it('refuses remote or ambiguous recovery targets before opening a database connection', async () => {
  vi.stubEnv('BILLING_MODE', 'simulation');
  vi.stubEnv('APP_MODE', 'test');
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', '');
  for (const name of ['QUEUE_DATABASE_URL', 'BILLING_DATABASE_URL', 'SIMULATOR_DATABASE_URL'])
    vi.stubEnv(name, 'postgresql://synthetic@127.0.0.1:55439/projet9_local');
  await expect(replayBilling([])).rejects.toThrow();
  await expect(
    replayBilling([
      '--organization',
      '00000000-0000-4000-8000-000000000000',
      '--unknown-event',
      'evt_sim_unit',
    ]),
  ).rejects.toThrow();
  for (const target of [
    'postgresql://synthetic@example.test/projet9_local',
    'postgresql://synthetic@127.0.0.1/other_project',
    'https://127.0.0.1/projet9_local',
  ]) {
    vi.stubEnv('QUEUE_DATABASE_URL', target);
    await expect(
      replayBilling(['--organization', '00000000-0000-4000-8000-000000000000']),
    ).rejects.toThrow('explicit local Project 9 database');
  }
});
it('rejects PostgreSQL query overrides, fragments and duplicate schema before the runtime guard', async () => {
  // Production mode prevents constructing database clients even before this guard exists.
  vi.stubEnv('BILLING_MODE', 'simulation');
  vi.stubEnv('APP_MODE', 'production');
  for (const name of ['QUEUE_DATABASE_URL', 'BILLING_DATABASE_URL', 'SIMULATOR_DATABASE_URL'])
    vi.stubEnv(name, 'postgresql://synthetic@127.0.0.1:55439/projet9_local');
  for (const suffix of [
    '?host=synthetic.invalid',
    '?database=other_project',
    '?schema=public&schema=public',
    '#ignored',
    '?schema=other',
  ]) {
    vi.stubEnv(
      'QUEUE_DATABASE_URL',
      `postgresql://synthetic@127.0.0.1:55439/projet9_local${suffix}`,
    );
    await expect(
      replayBilling(['--organization', '00000000-0000-4000-8000-000000000000']),
    ).rejects.toThrow('explicit local Project 9 database');
  }
});
