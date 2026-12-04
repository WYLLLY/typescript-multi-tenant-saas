export const FREE_QUOTAS = { members: 5, teams: 2, projects: 3 } as const;
export const PRO_QUOTAS = { members: 50, teams: 20, projects: 100 } as const;
export const SIMULATION_PRO_PRICE = 'price_sim_pro_29_eur';
export interface EntitlementSnapshot {
  customer_id: string | null;
  status: string;
  price_id: string | null;
  period_end: Date | null;
  cancel_at_period_end: boolean;
  delinquency_since: Date | null;
  last_synced_at: Date | null;
}
export interface Entitlements {
  plan: 'FREE' | 'PRO';
  growthAllowed: boolean;
  reason: 'BILLING_STALE' | null;
  limits: { readonly members: number; readonly teams: number; readonly projects: number };
  graceEndsAt: string | null;
  staleAt: string | null;
}
const milliseconds = (value: Date | null) =>
  value instanceof Date && Number.isFinite(value.getTime()) ? value.getTime() : null;
/** Time-sensitive authority: no cached boolean or worker event extends a deadline. */
export function resolveEntitlements(snapshot: EntitlementSnapshot, now: number): Entitlements {
  if (!Number.isFinite(now)) throw new Error('Invalid entitlement clock');
  const knownCustomer = Boolean(snapshot.customer_id);
  const synced = milliseconds(snapshot.last_synced_at);
  const delinquent = milliseconds(snapshot.delinquency_since);
  const graceDeadline =
    snapshot.status === 'past_due' && delinquent !== null ? delinquent + 72 * 3600000 : null;
  const staleDeadline = knownCustomer && synced !== null ? synced + 24 * 3600000 : null;
  const stale =
    knownCustomer &&
    (synced === null || staleDeadline === null || now >= staleDeadline || synced > now + 5 * 60000);
  const paid =
    knownCustomer &&
    snapshot.price_id === SIMULATION_PRO_PRICE &&
    (snapshot.status === 'active' ||
      (snapshot.status === 'past_due' &&
        delinquent !== null &&
        delinquent <= now &&
        graceDeadline !== null &&
        now < graceDeadline));
  return {
    plan: paid ? 'PRO' : 'FREE',
    growthAllowed: !stale,
    reason: stale ? 'BILLING_STALE' : null,
    limits: paid ? PRO_QUOTAS : FREE_QUOTAS,
    graceEndsAt: graceDeadline === null ? null : new Date(graceDeadline).toISOString(),
    staleAt: staleDeadline === null ? null : new Date(staleDeadline).toISOString(),
  };
}
