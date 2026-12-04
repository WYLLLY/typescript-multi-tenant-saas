import { Prisma } from '@prisma/client';

/** Shared by direct work reads and derived insights; aliases are fixed SQL identifiers. */
export function workVisibility(alias: 'p' | 't', org: string, user: string, admin: boolean) {
  const a = Prisma.raw(alias);
  return Prisma.sql`${a}.organization_id=${org}::uuid AND (${admin} OR EXISTS(SELECT 1 FROM team_members access WHERE access.organization_id=${org}::uuid AND access.team_id=${a}.team_id AND access.user_id=${user}::uuid))`;
}
