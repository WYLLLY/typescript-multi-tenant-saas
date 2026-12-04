import { expect, it } from 'vitest';
import { auditBinding, auditQuery, noQuery } from '../../apps/api/src/insights/rules';
import { WorkCursor } from '../../apps/api/src/work/rules';
it('normalizes exact audit filters and rejects ambiguous, unknown or invalid values', () => {
  expect(auditQuery({})).toEqual({ limit: 25 });
  expect(
    auditQuery({
      limit: '100',
      action: 'task.created',
      resourceType: 'task',
      actorType: 'USER',
      fromDate: '2024-02-29',
      toDate: '2024-03-01',
    }),
  ).toEqual({
    limit: 100,
    action: 'task.created',
    resourceType: 'task',
    actorType: 'USER',
    fromDate: '2024-02-29',
    toDate: '2024-03-01',
  });
  for (const raw of [
    { limit: '0' },
    { limit: '101' },
    { limit: '025' },
    { limit: '1e1' },
    { limit: ['1', '2'] },
    { action: ' Task.Created ' },
    { action: '' },
    { action: 'a'.repeat(81) },
    { resourceType: 'a'.repeat(41) },
    { actorType: 'user' },
    { fromDate: '2025-02-29' },
    { toDate: '0000-01-01' },
    { fromDate: '2026-12-01', toDate: '2026-01-01' },
    { cursor: '' },
    { cursor: 'x'.repeat(2049) },
    { unknown: 'x' },
    { action: { name: 'task.created' } },
  ])
    expect(() => auditQuery(raw)).toThrow();
  expect(() => noQuery({})).not.toThrow();
  expect(() => noQuery({ limit: '1' })).toThrow();
});
it('binds exact-microsecond audit cursor to user, public session, organization, route and all normalized filters', () => {
  const q = auditQuery({
      limit: '2',
      action: 'task.created',
      resourceType: 'task',
      actorType: 'USER',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    }),
    binding = auditBinding('user', 'session', 'org', q),
    cursor = new WorkCursor('synthetic-insights-cursor-secret-at-least32chars', () => 1000),
    position = {
      createdAt: '2026-12-04T00:00:00.123456Z',
      id: '11111111-1111-4111-8111-111111111111',
    },
    token = cursor.encode(position, binding);
  expect(cursor.decode(token, binding)).toEqual(position);
  expect(auditBinding('user', 'session', 'org', { ...q, cursor: token })).toBe(binding);
  expect(
    auditBinding(
      'user',
      'session',
      'org',
      auditQuery({
        toDate: '2026-12-31',
        fromDate: '2026-01-01',
        actorType: 'USER',
        resourceType: 'task',
        action: 'task.created',
        limit: '2',
      }),
    ),
  ).toBe(binding);
  for (const changed of [
    auditBinding('other', 'session', 'org', q),
    auditBinding('user', 'other', 'org', q),
    auditBinding('user', 'session', 'other', q),
    ...Object.entries({
      limit: 3,
      action: 'other',
      resourceType: 'other',
      actorType: 'SYSTEM',
      fromDate: '2026-01-02',
      toDate: '2026-12-30',
    }).map(([key, value]) => auditBinding('user', 'session', 'org', { ...q, [key]: value })),
  ])
    expect(() => cursor.decode(token, changed)).toThrow();
  expect(() => cursor.decode(token, cursor.scope('user', 'org', 'tasks', { limit: 2 }))).toThrow();
});
it('rejects altered, overlong and expired audit cursors', () => {
  let now = 1000;
  const cursor = new WorkCursor('synthetic-insights-cursor-secret-at-least32chars', () => now),
    binding = auditBinding('u', 's', 'o', auditQuery({})),
    token = cursor.encode(
      { createdAt: '2026-12-04T00:00:00.000001Z', id: '11111111-1111-4111-8111-111111111111' },
      binding,
    );
  for (const value of [token + 'x', 'x'.repeat(2049), token.slice(0, -5), 'invalid'])
    expect(() => cursor.decode(value, binding)).toThrow();
  now += 3600000;
  expect(() => cursor.decode(token, binding)).toThrow();
});
