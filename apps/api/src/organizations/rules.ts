import { createHash } from 'node:crypto';
import { problem } from '../identity/security';
export type Role = 'OWNER' | 'ADMIN' | 'MEMBER' | 'VIEWER';
export const FREE_QUOTAS = { members: 5, teams: 2, projects: 3 } as const;
export const isAdministrator = (role: Role) => role === 'OWNER' || role === 'ADMIN';
export function requireAdministrator(role: Role) {
  if (!isAdministrator(role)) problem(403, 'FORBIDDEN');
}
export function requireRoleChange(actor: Role, target: Role, next?: Exclude<Role, 'OWNER'>) {
  if (
    target === 'OWNER' ||
    (actor !== 'OWNER' && (actor !== 'ADMIN' || target === 'ADMIN' || next === 'ADMIN'))
  )
    problem(403, 'FORBIDDEN');
}
export function expectedVersion(value: string | undefined) {
  if (value === undefined) problem(428, 'IF_MATCH_REQUIRED');
  if (!/^"[1-9][0-9]{0,8}"$/.test(value)) problem(412, 'VERSION_STALE');
  return Number(value.slice(1, -1));
}
export function idempotencyKey(value: string | undefined) {
  if (!value || !/^[A-Za-z0-9_-]{16,128}$/.test(value)) problem(422, 'IDEMPOTENCY_KEY_INVALID');
  return value;
}
export function requestHash(value: unknown) {
  const canonical = (item: unknown): unknown =>
    Array.isArray(item)
      ? item.map(canonical)
      : item !== null && typeof item === 'object'
        ? Object.fromEntries(
            Object.entries(item)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([key, val]) => [key, canonical(val)]),
          )
        : item;
  return createHash('sha256')
    .update(JSON.stringify(canonical(value)))
    .digest('hex');
}
export function matchVersion(current: number, expected: number) {
  if (current !== expected) problem(412, 'VERSION_STALE');
}
export function resourceId(value: string) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)) problem(404, 'NOT_FOUND');
  return value;
}
