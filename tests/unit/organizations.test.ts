import { expect, it } from 'vitest';
import {
  expectedVersion,
  FREE_QUOTAS,
  idempotencyKey,
  matchVersion,
  requireRoleChange,
  requestHash,
  type Role,
} from '../../apps/api/src/organizations/rules';
it('derives role-management privileges without letting administrators manage owners or admins', () => {
  const roles: Role[] = ['OWNER', 'ADMIN', 'MEMBER', 'VIEWER'];
  for (const actor of roles)
    for (const target of roles)
      for (const next of ['ADMIN', 'MEMBER', 'VIEWER'] as const) {
        const allowed =
          target !== 'OWNER' &&
          (actor === 'OWNER' || (actor === 'ADMIN' && target !== 'ADMIN' && next !== 'ADMIN'));
        if (allowed) expect(() => requireRoleChange(actor, target, next)).not.toThrow();
        else expect(() => requireRoleChange(actor, target, next)).toThrow();
      }
});
it('requires exact resource versions and bounded idempotency keys', () => {
  expect(expectedVersion('"12"')).toBe(12);
  expect(() => expectedVersion(undefined)).toThrow();
  for (const value of ['*', 'W/"1"', '1', '"0"']) expect(() => expectedVersion(value)).toThrow();
  expect(() => matchVersion(2, 1)).toThrow();
  expect(() => matchVersion(2, 2)).not.toThrow();
  expect(idempotencyKey('synthetic-key-123456')).toBe('synthetic-key-123456');
  for (const value of [undefined, 'short', 'x'.repeat(129), 'invalid key spaces'])
    expect(() => idempotencyKey(value)).toThrow();
});
it('hashes semantically equal creation bodies equally and keeps the Free plan server-owned', () => {
  expect(requestHash({ name: 'A', slug: 'a' })).toBe(requestHash({ slug: 'a', name: 'A' }));
  expect(requestHash({ name: 'A', slug: 'a' }) === requestHash({ name: 'B', slug: 'a' })).toBe(
    false,
  );
  expect(FREE_QUOTAS).toEqual({ members: 5, teams: 2, projects: 3 });
});
