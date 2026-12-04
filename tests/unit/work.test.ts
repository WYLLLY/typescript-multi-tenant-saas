import { expect, it } from 'vitest';
import { literalSearch, validDate, workQuery, WorkCursor } from '../../apps/api/src/work/rules';
it('validates actual calendar days and bounded non-ambiguous filters', () => {
  expect(validDate('2024-02-29')).toBe(true);
  for (const value of ['2025-02-29', '2026-04-31', '0000-01-01', '2026-01-01T00:00:00Z', null])
    expect(validDate(value)).toBe(false);
  expect(workQuery({ q: '  a%_\\  ', limit: '100' }, 'projects')).toEqual({
    q: 'a%_\\',
    limit: 100,
    archived: 'active',
  });
  expect(literalSearch('a%_!')).toBe('%a!%!_!!%');
  for (const raw of [
    { limit: '0' },
    { limit: '101' },
    { limit: '1e1' },
    { q: ['a', 'b'] },
    { unknown: 'x' },
    { status: 'invalid' },
    { dueFrom: '2025-02-29' },
    { dueFrom: '2026-12-01', dueTo: '2026-01-01' },
  ])
    expect(() => workQuery(raw, 'tasks')).toThrow();
});
it('binds signed exact-microsecond cursors to principal, resource, filters and expiry', () => {
  let now = 1000;
  const cursor = new WorkCursor('synthetic-cursor-secret-at-least-32-chars', () => now),
    query = workQuery({ limit: '2' }, 'tasks');
  const binding = cursor.scope('user', 'org', 'tasks', query),
    position = {
      id: '11111111-1111-4111-8111-111111111111',
      createdAt: '2026-12-03T10:00:00.123456Z',
    },
    token = cursor.encode(position, binding);
  expect(cursor.decode(token, binding)).toEqual(position);
  expect(cursor.decode(undefined, binding)).toBeUndefined();
  for (const bad of [`x${token}`, token.slice(0, -1), token + 'x'])
    expect(() => cursor.decode(bad, binding)).toThrow();
  for (const other of [
    cursor.scope('other', 'org', 'tasks', query),
    cursor.scope('user', 'other', 'tasks', query),
    cursor.scope('user', 'org', 'comments', query),
    cursor.scope('user', 'org', 'tasks', { limit: 3 }),
  ])
    expect(() => cursor.decode(token, other)).toThrow();
  now += 3600000;
  expect(() => cursor.decode(token, binding)).toThrow();
});
