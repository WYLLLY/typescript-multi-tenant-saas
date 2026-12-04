import { createHmac, timingSafeEqual } from 'node:crypto';
import { problem } from '../identity/security';
import { requestHash } from '../organizations/rules';
export const STATUSES = ['TODO', 'IN_PROGRESS', 'DONE'] as const;
export const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH'] as const;
/** PostgreSQL length(text) and JSON Schema maxLength count Unicode code points. */
export function textLength(value: unknown, minimum: number, maximum: number): boolean {
  if (typeof value !== 'string') return false;
  const size = Array.from(value).length;
  return size >= minimum && size <= maximum;
}
export type Status = (typeof STATUSES)[number];
export type Priority = (typeof PRIORITIES)[number];
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export function validDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) &&
    value.slice(0, 4) !== '0000' &&
    Number.isFinite(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
  );
}
export interface WorkQuery {
  limit: number;
  cursor?: string;
  q?: string;
  teamId?: string;
  projectId?: string;
  archived?: 'active' | 'archived' | 'all';
  status?: Status;
  priority?: Priority;
  assigneeUserId?: string;
  dueFrom?: string;
  dueTo?: string;
}
export function workQuery(
  raw: Record<string, unknown>,
  kind: 'projects' | 'tasks' | 'projectTasks' | 'comments',
): WorkQuery {
  const allowed = [
    'limit',
    'cursor',
    ...(kind === 'comments' ? [] : ['q']),
    ...(kind === 'projects' ? ['teamId', 'archived'] : []),
    ...(kind === 'tasks' ? ['teamId', 'projectId'] : []),
    ...(['tasks', 'projectTasks'].includes(kind)
      ? ['status', 'priority', 'assigneeUserId', 'dueFrom', 'dueTo']
      : []),
  ];
  if (
    Object.keys(raw).some((k) => !allowed.includes(k)) ||
    Object.values(raw).some((v) => typeof v !== 'string')
  )
    problem(422, 'QUERY_INVALID');
  const values = raw as Record<string, string>;
  const limit = values.limit === undefined ? 25 : Number(values.limit);
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    (values.limit !== undefined && !/^[1-9][0-9]{0,2}$/.test(values.limit))
  )
    problem(422, 'QUERY_INVALID');
  const query: WorkQuery = { limit };
  for (const key of allowed.filter((k) => k !== 'limit'))
    if (values[key] !== undefined)
      Object.assign(query, { [key]: key === 'q' ? values[key]!.trim() : values[key] });
  if (query.q !== undefined && (!textLength(query.q, 0, 100) || query.q.includes('\0')))
    problem(422, 'QUERY_INVALID');
  if (query.q === '') delete query.q;
  for (const value of [query.teamId, query.projectId])
    if (value !== undefined && !UUID.test(value)) problem(422, 'QUERY_INVALID');
  if (query.archived !== undefined && !['active', 'archived', 'all'].includes(query.archived))
    problem(422, 'QUERY_INVALID');
  if (kind === 'projects') query.archived ??= 'active';
  if (query.status !== undefined && !STATUSES.includes(query.status)) problem(422, 'QUERY_INVALID');
  if (query.priority !== undefined && !PRIORITIES.includes(query.priority))
    problem(422, 'QUERY_INVALID');
  if (
    query.assigneeUserId !== undefined &&
    query.assigneeUserId !== 'unassigned' &&
    !UUID.test(query.assigneeUserId)
  )
    problem(422, 'QUERY_INVALID');
  if (
    [query.dueFrom, query.dueTo].some((v) => v !== undefined && !validDate(v)) ||
    (query.dueFrom && query.dueTo && query.dueFrom > query.dueTo)
  )
    problem(422, 'QUERY_INVALID');
  if (query.cursor !== undefined && (query.cursor.length > 2048 || !query.cursor))
    problem(422, 'CURSOR_INVALID');
  return query;
}
export function literalSearch(value: string) {
  return `%${value.replace(/[!%_]/g, '!$&')}%`;
}
export interface CursorPosition {
  createdAt: string;
  id: string;
}
export class WorkCursor {
  constructor(
    private readonly secret: string,
    private readonly now: () => number = Date.now,
  ) {
    if (secret.length < 32) throw new Error('Missing work cursor signing configuration');
  }
  scope(userId: string, org: string, resource: string, query: WorkQuery) {
    const { cursor: _cursor, ...filters } = query;
    void _cursor;
    return requestHash({ userId, org, resource, filters });
  }
  encode(position: CursorPosition, binding: string): string {
    const body = Buffer.from(
      JSON.stringify({
        v: 1,
        t: position.createdAt,
        i: position.id,
        b: binding,
        e: this.now() + 3600000,
      }),
    ).toString('base64url');
    return `${body}.${createHmac('sha256', this.secret).update(body).digest('base64url')}`;
  }
  decode(token: string | undefined, binding: string): CursorPosition | undefined {
    if (token === undefined) return;
    try {
      if (token.length > 2048 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token))
        throw new Error();
      const [body, signature] = token.split('.');
      const expected = createHmac('sha256', this.secret).update(body!).digest(),
        actual = Buffer.from(signature!, 'base64url');
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
        throw new Error();
      const value = JSON.parse(Buffer.from(body!, 'base64url').toString('utf8')) as Record<
        string,
        unknown
      >;
      if (
        Object.keys(value).sort().join(',') !== 'b,e,i,t,v' ||
        value.v !== 1 ||
        value.b !== binding ||
        typeof value.e !== 'number' ||
        !Number.isSafeInteger(value.e) ||
        value.e <= this.now() ||
        value.e > this.now() + 3600000 ||
        typeof value.i !== 'string' ||
        !UUID.test(value.i) ||
        typeof value.t !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value.t) ||
        !Number.isFinite(Date.parse(value.t))
      )
        throw new Error();
      return { id: value.i, createdAt: value.t };
    } catch {
      problem(422, 'CURSOR_INVALID');
    }
  }
}
