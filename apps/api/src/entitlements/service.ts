import type { TenantTransaction } from '../database/tenant-database';
import { problem } from '../identity/security';
import { entitlementSnapshot } from './repository';
import { resolveEntitlements } from './policy';

export type AllocationDimension = 'members' | 'teams' | 'projects';
const quotaCode = {
  members: 'MEMBER_QUOTA',
  teams: 'TEAM_QUOTA',
  projects: 'PROJECT_QUOTA',
} as const;
/** Replays bypass this allocation-only gate; accepting a reserved seat uses delta0. */
export async function requireCapacity(
  tx: TenantTransaction,
  organizationId: string,
  dimension: AllocationDimension,
  used: number,
  delta = 1,
) {
  const snapshot = await entitlementSnapshot(tx, organizationId);
  const current = resolveEntitlements(snapshot, Date.now());
  if (!current.growthAllowed) problem(409, 'BILLING_STALE');
  if (used + delta > current.limits[dimension]) problem(409, quotaCode[dimension]);
  return current;
}
