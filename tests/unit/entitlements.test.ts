import { expect, it } from 'vitest';
import {
  resolveEntitlements,
  SIMULATION_PRO_PRICE,
  type EntitlementSnapshot,
} from '../../apps/api/src/entitlements/policy';

const now = Date.parse('2026-12-04T12:00:00Z');
const active: EntitlementSnapshot = {
  customer_id: 'cus_sim_synthetic',
  status: 'active',
  price_id: SIMULATION_PRO_PRICE,
  period_end: new Date(now + 30 * 86400000),
  cancel_at_period_end: false,
  delinquency_since: null,
  last_synced_at: new Date(now),
};
it('grants the simulated known active Pro plan its server-owned organization limits', () => {
  const resolved = resolveEntitlements(active, now);
  expect(resolved.plan).toBe('PRO');
  expect(resolved.limits).toEqual({ members: 50, teams: 20, projects: 100 });
  expect(resolved.growthAllowed).toBe(true);
});
it('keeps new customerless accounts on Free and refuses corrupted or unrecognized paid authority', () => {
  for (const snapshot of [
    { ...active, customer_id: null },
    { ...active, price_id: 'price_unknown' },
    { ...active, status: 'trialing' },
    { ...active, status: 'canceled' },
  ]) {
    expect(resolveEntitlements(snapshot, now).plan).toBe('FREE');
  }
  expect(
    resolveEntitlements({ ...active, customer_id: null, last_synced_at: null }, now),
  ).toMatchObject({
    plan: 'FREE',
    growthAllowed: true,
    limits: { members: 5, teams: 2, projects: 3 },
  });
});
it('ends delinquency grace at its exact server-clock deadline without a worker event', () => {
  const deadline = now + 72 * 3600000,
    snapshot = { ...active, status: 'past_due', delinquency_since: new Date(now) };
  for (const offset of [-1, 0, 1])
    expect(
      resolveEntitlements(
        { ...snapshot, last_synced_at: new Date(deadline + offset) },
        deadline + offset,
      ).plan,
    ).toBe(offset < 0 ? 'PRO' : 'FREE');
  expect(resolveEntitlements({ ...snapshot, delinquency_since: null }, now).plan).toBe('FREE');
  expect(resolveEntitlements({ ...active, cancel_at_period_end: true }, now).plan).toBe('PRO');
});
it('freezes new allocations exactly at snapshot age 24h and never treats missing sync as fresh', () => {
  const deadline = now + 24 * 3600000;
  for (const offset of [-1, 0, 1])
    expect(resolveEntitlements(active, deadline + offset).growthAllowed).toBe(offset < 0);
  expect(resolveEntitlements(active, deadline)).toMatchObject({
    plan: 'PRO',
    growthAllowed: false,
    reason: 'BILLING_STALE',
  });
  for (const last_synced_at of [null, new Date('invalid')])
    expect(resolveEntitlements({ ...active, last_synced_at }, now).growthAllowed).toBe(false);
});
