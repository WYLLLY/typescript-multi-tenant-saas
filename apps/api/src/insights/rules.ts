import { problem } from '../identity/security';
import { requestHash } from '../organizations/rules';
import { validDate } from '../work/rules';
export const AUDIT_RESPONSE_BYTES = 500000;
export interface AuditQuery {
  limit: number;
  cursor?: string;
  action?: string;
  resourceType?: string;
  actorType?: 'USER' | 'SYSTEM';
  fromDate?: string;
  toDate?: string;
}
export function noQuery(raw: Record<string, unknown>) {
  if (Object.keys(raw).length) problem(422, 'QUERY_INVALID');
}
export function auditQuery(raw: Record<string, unknown>): AuditQuery {
  const allowed = ['limit', 'cursor', 'action', 'resourceType', 'actorType', 'fromDate', 'toDate'];
  if (
    Object.keys(raw).some((key) => !allowed.includes(key)) ||
    Object.values(raw).some((value) => typeof value !== 'string')
  )
    problem(422, 'QUERY_INVALID');
  const value = raw as Record<string, string>,
    limit = value.limit === undefined ? 25 : Number(value.limit);
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    (value.limit !== undefined && !/^[1-9][0-9]{0,2}$/.test(value.limit))
  )
    problem(422, 'QUERY_INVALID');
  const q: AuditQuery = { limit };
  for (const key of allowed.filter((key) => key !== 'limit'))
    if (value[key] !== undefined) Object.assign(q, { [key]: value[key] });
  if (
    (q.action !== undefined && !/^[a-z0-9._-]{1,80}$/.test(q.action)) ||
    (q.resourceType !== undefined && !/^[a-z0-9._-]{1,40}$/.test(q.resourceType)) ||
    (q.actorType !== undefined && !['USER', 'SYSTEM'].includes(q.actorType)) ||
    [q.fromDate, q.toDate].some((date) => date !== undefined && !validDate(date)) ||
    (q.fromDate && q.toDate && q.fromDate > q.toDate)
  )
    problem(422, 'QUERY_INVALID');
  if (q.cursor !== undefined && (!q.cursor || q.cursor.length > 2048))
    problem(422, 'CURSOR_INVALID');
  return q;
}
export function auditBinding(
  userId: string,
  publicSessionId: string,
  organization: string,
  q: AuditQuery,
) {
  const { cursor: _cursor, ...filters } = q;
  void _cursor;
  return requestHash({ userId, publicSessionId, organization, resource: 'audit-events', filters });
}
