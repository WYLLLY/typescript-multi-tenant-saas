import type { TenantTransaction } from '../database/tenant-database';
import type { EntitlementSnapshot } from './policy';

/** Always use the caller's authenticated, organization-locked transaction. */
export async function entitlementSnapshot(
  tx: TenantTransaction,
  organizationId: string,
): Promise<EntitlementSnapshot> {
  const [snapshot] = await tx.$queryRaw<
    EntitlementSnapshot[]
  >`SELECT customer_id,status,price_id,period_end,cancel_at_period_end,delinquency_since,last_synced_at FROM billing_accounts WHERE organization_id=${organizationId}::uuid`;
  if (!snapshot) throw new Error('Billing projection is required');
  return snapshot;
}
