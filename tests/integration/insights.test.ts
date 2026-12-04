import 'dotenv/config';
import { randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { createApi } from '../../apps/api/src/app';
import { digest } from '../../apps/api/src/identity/security';
import { InsightsService } from '../../apps/api/src/insights/service';
import { AUDIT_RESPONSE_BYTES } from '../../apps/api/src/insights/rules';
import { SIMULATION_PRO_PRICE } from '../../apps/api/src/entitlements/policy';

const database = new Pool({ connectionString: process.env.MIGRATOR_DATABASE_URL });
let app: INestApplication;
const users: string[] = [],
  organizations: string[] = [];
type Actor = { id: string; cookie: string; token: string };
let owner: Actor;
async function actor(): Promise<Actor> {
  const id = randomUUID(),
    token = randomBytes(32).toString('base64url'),
    csrf = randomBytes(32).toString('base64url');
  users.push(id);
  await database.query(
    "INSERT INTO users(id,email,display_name,password_hash,verified_at) VALUES($1,$2,'Synthetic insights actor','not-login',now())",
    [id, `insights-${id}@example.test`],
  );
  await database.query(
    "INSERT INTO sessions(token_hash,user_id,credential_version,csrf_token,idle_expires_at,absolute_expires_at) VALUES($1,$2,1,$3,now()+interval '24 hours',now()+interval '7 days')",
    [digest(token), id, csrf],
  );
  return { id, token, cookie: `__Host-session=${token}` };
}
function get(path: string, who = owner) {
  return request(app.getHttpServer())
    .get(`/api/v1${path}`)
    .set('X-BFF-Token', process.env.BFF_TOKEN!)
    .set('Cookie', who.cookie);
}
async function org() {
  const c = await database.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.user_id',$1,true)", [owner.id]);
    const id = (
      await c.query<{ id: string }>(
        "SELECT public.create_organization('Synthetic insights',$1) AS id",
        [`insights-${randomUUID()}`],
      )
    ).rows[0]!.id;
    await c.query('COMMIT');
    organizations.push(id);
    return id;
  } finally {
    c.release();
  }
}
async function member(id: string, role: 'ADMIN' | 'MEMBER' | 'VIEWER') {
  const who = await actor();
  await database.query('INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,$3)', [
    id,
    who.id,
    role,
  ]);
  return who;
}
async function team(id: string, who: Actor[] = [], archived = false) {
  const result = randomUUID();
  await database.query(
    "INSERT INTO teams(id,organization_id,name,archived_at) VALUES($1,$2,'Synthetic insight team',CASE WHEN $3 THEN clock_timestamp() ELSE NULL END)",
    [result, id, archived],
  );
  for (const person of who)
    await database.query(
      'INSERT INTO team_members(organization_id,team_id,user_id) VALUES($1,$2,$3)',
      [id, result, person.id],
    );
  return result;
}
async function project(id: string, teamId: string, archived = false) {
  const result = randomUUID();
  await database.query(
    "INSERT INTO projects(id,organization_id,team_id,title,archived_at) VALUES($1,$2,$3,'Synthetic insight project',CASE WHEN $4 THEN clock_timestamp() ELSE NULL END)",
    [result, id, teamId, archived],
  );
  return result;
}
const numbers = new Map<string, number>();
async function task(
  id: string,
  teamId: string,
  projectId: string,
  options: {
    status?: 'TODO' | 'IN_PROGRESS' | 'DONE';
    due?: string | null;
    assignee?: Actor;
    deleted?: boolean;
    created?: string;
    title?: string;
    priority?: string;
  } = {},
) {
  const result = randomUUID(),
    number = (numbers.get(id) ?? 0) + 1;
  numbers.set(id, number);
  await database.query(
    'INSERT INTO tasks(id,organization_id,team_id,project_id,number,title,status,priority,due_date,assignee_user_id,created_by_user_id,deleted_at,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::date,$10,$11,CASE WHEN $12 THEN clock_timestamp() ELSE NULL END,COALESCE($13::timestamptz,clock_timestamp()))',
    [
      result,
      id,
      teamId,
      projectId,
      number,
      options.title ?? 'Synthetic insight task',
      options.status ?? 'TODO',
      options.priority ?? 'MEDIUM',
      options.due ?? null,
      options.assignee?.id ?? null,
      owner.id,
      options.deleted ?? false,
      options.created ?? null,
    ],
  );
  return result;
}
async function audit(
  id: string,
  options: {
    id?: string;
    at?: string;
    actorType?: 'USER' | 'SYSTEM';
    actorId?: string | null;
    action?: string;
    resourceType?: string;
    resourceId?: string | null;
    summary?: object;
  } = {},
) {
  const result = options.id ?? randomUUID();
  await database.query(
    'INSERT INTO audit_events(id,organization_id,actor_type,actor_id,action,resource_type,resource_id,created_at,summary,request_id) VALUES($1,$2,$3,$4,$5,$6,$7,COALESCE($8::timestamptz,clock_timestamp()),$9::jsonb,$10)',
    [
      result,
      id,
      options.actorType ?? 'USER',
      options.actorId === undefined ? owner.id : options.actorId,
      options.action ?? 'task.created',
      options.resourceType ?? 'task',
      options.resourceId ?? null,
      options.at ?? null,
      JSON.stringify(options.summary ?? {}),
      randomUUID(),
    ],
  );
  return result;
}
async function waitForLock(pid: number) {
  const until = performance.now() + 1500;
  do {
    const r = await database.query(
      "SELECT 1 FROM pg_stat_activity WHERE usename='p9_tenant' AND wait_event_type='Lock' AND $1::integer=ANY(pg_blocking_pids(pid))",
      [pid],
    );
    if (r.rowCount) return;
    await new Promise<void>((resolve) => setImmediate(resolve));
  } while (performance.now() < until);
  throw new Error('Expected observed tenant Org lock wait');
}
beforeAll(async () => {
  owner = await actor();
  app = await createApi();
  await app.init();
});
afterAll(async () => {
  await app?.close();
  const c = await database.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET CONSTRAINTS ALL DEFERRED');
    for (const table of [
      'outbox_jobs',
      'idempotency_records',
      'comments',
      'tasks',
      'projects',
      'team_members',
      'teams',
      'invitations',
      'audit_events',
      'billing_operations',
      'billing_accounts',
      'memberships',
    ])
      await c.query(`DELETE FROM ${table} WHERE organization_id=ANY($1::uuid[])`, [organizations]);
    await c.query('DELETE FROM organizations WHERE id=ANY($1::uuid[])', [organizations]);
    await c.query('DELETE FROM sessions WHERE user_id=ANY($1::uuid[])', [users]);
    await c.query('DELETE FROM users WHERE id=ANY($1::uuid[])', [users]);
    await c.query('COMMIT');
  } catch (error) {
    await c.query('ROLLBACK');
    throw error;
  } finally {
    c.release();
    await database.end();
  }
});
it('provides a scoped dashboard to a verified current organization member', async () => {
  const id = await org(),
    response = await get(`/organizations/${id}/dashboard`);
  expect(response.status).toBe(200);
  expect(response.body.scope).toBe('VISIBLE_WORK');
  expect(response.body.totals).toEqual({ projects: 0, tasks: 0, overdueTasks: 0, assignedToMe: 0 });
});
it('scopes every total and first-five assignment to current visible active work for all four roles', async () => {
  const id = await org(),
    bob = await member(id, 'MEMBER'),
    viewer = await member(id, 'VIEWER'),
    admin = await member(id, 'ADMIN'),
    visible = await team(id, [owner, bob, viewer]),
    hidden = await team(id, [owner]),
    archived = await team(id, [owner, bob], true),
    p = await project(id, visible),
    hiddenP = await project(id, hidden),
    archivedP = await project(id, visible, true),
    archivedTeamP = await project(id, archived);
  const service = app.get(InsightsService),
    clock = service.now;
  service.now = () => new Date('2026-03-29T00:00:00.000Z');
  try {
    const assigned: string[] = [];
    for (let i = 0; i < 7; i++)
      assigned.push(
        await task(id, visible, p, {
          assignee: bob,
          due: i < 6 ? '2026-03-28' : null,
          status: i === 1 ? 'IN_PROGRESS' : 'TODO',
          created: `2026-03-27T00:00:00.00000${i}Z`,
        }),
      );
    await task(id, visible, p, { assignee: bob, status: 'DONE', due: '2026-03-28' });
    await task(id, visible, p, { due: '2026-03-29' });
    await task(id, visible, p, { due: '2026-03-30' });
    await task(id, visible, p, { assignee: bob, deleted: true, due: '2026-03-28' });
    await task(id, visible, archivedP, { assignee: bob, due: '2026-03-28' });
    await task(id, archived, archivedTeamP, { assignee: bob, due: '2026-03-28' });
    await task(id, hidden, hiddenP, {
      assignee: owner,
      due: '2026-03-28',
      title: 'Private other-team marker',
    });
    const mine = await get(`/organizations/${id}/dashboard`, bob);
    expect(mine.status).toBe(200);
    expect(mine.body.asOf).toBe('2026-03-29T00:00:00.000Z');
    expect(mine.body.totals).toEqual({ projects: 1, tasks: 10, overdueTasks: 6, assignedToMe: 7 });
    expect(mine.body.taskStatuses).toEqual({ TODO: 8, IN_PROGRESS: 1, DONE: 1 });
    expect(mine.body.myTasks.map((t: { id: string }) => t.id)).toEqual(
      assigned.slice(1, 6).reverse(),
    );
    expect(JSON.stringify(mine.body)).not.toContain('Private other-team marker');
    expect(Object.keys(mine.body.myTasks[0]).sort()).toEqual([
      'dueDate',
      'id',
      'priority',
      'projectId',
      'status',
      'title',
    ]);
    const view = await get(`/organizations/${id}/dashboard`, viewer);
    expect(view.body.totals).toEqual({ ...mine.body.totals, assignedToMe: 0 });
    expect(view.body.myTasks).toEqual([]);
    for (const who of [owner, admin]) {
      const all = await get(`/organizations/${id}/dashboard`, who);
      expect(all.status).toBe(200);
      expect(all.body.totals).toEqual({
        projects: 2,
        tasks: 11,
        overdueTasks: 7,
        assignedToMe: who === owner ? 1 : 0,
      });
    }
    const second = await org(),
      secondT = await team(second, [owner]),
      secondP = await project(second, secondT);
    await task(second, secondT, secondP, { assignee: owner, title: 'Foreign organization marker' });
    expect((await get(`/organizations/${id}/dashboard`, bob)).body.totals).toEqual(
      mine.body.totals,
    );
  } finally {
    service.now = clock;
  }
});
it('returns organization-only administration totals, current invitations and redacted clock-based billing', async () => {
  const id = await org(),
    admin = await member(id, 'ADMIN'),
    bob = await member(id, 'MEMBER'),
    viewer = await member(id, 'VIEWER'),
    t = await team(id, [owner]),
    archived = await team(id, [], true),
    p = await project(id, t),
    old = await project(id, t, true),
    oldTeam = await project(id, archived),
    service = app.get(InsightsService),
    clock = service.now;
  service.now = () => new Date('2026-12-04T10:00:00.000Z');
  try {
    await task(id, t, p, { due: '2026-12-03' });
    await task(id, t, p, { status: 'DONE', due: '2026-12-03' });
    await task(id, t, p, { deleted: true, due: '2026-12-03' });
    await task(id, t, old);
    await task(id, archived, oldTeam);
    for (const [status, expires] of [
      ['PENDING', '2026-12-05T00:00:00Z'],
      ['PENDING', '2026-12-04T10:00:00Z'],
      ['PENDING', '2026-12-01T00:00:00Z'],
      ['REVOKED', '2026-12-05T00:00:00Z'],
    ] as const)
      await database.query(
        'INSERT INTO invitations(organization_id,email,role,token_hash,expires_at,inviter_id,status) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [
          id,
          `invite-${randomUUID()}@example.test`,
          'MEMBER',
          digest(randomUUID()),
          expires,
          owner.id,
          status,
        ],
      );
    await database.query(
      "UPDATE billing_accounts SET customer_id=$2,subscription_id=$3,status='past_due',price_id=$4,last_synced_at='2026-12-03T10:00:00Z',delinquency_since='2026-12-01T10:00:00Z',checkout_operation_id=NULL WHERE organization_id=$1",
      [
        id,
        `cus_sim_${randomUUID().replaceAll('-', '')}`,
        `sub_sim_${randomUUID().replaceAll('-', '')}`,
        SIMULATION_PRO_PRICE,
      ],
    );
    for (const who of [owner, admin]) {
      const response = await get(`/organizations/${id}/admin-dashboard`, who);
      expect(response.status).toBe(200);
      expect(response.body.scope).toBe('ORGANIZATION');
      expect(response.body.totals).toEqual({
        members: 4,
        pendingInvitations: 1,
        activeTeams: 1,
        activeProjects: 1,
        activeTasks: 2,
        overdueTasks: 1,
      });
      expect(response.body.taskStatuses).toEqual({ TODO: 1, IN_PROGRESS: 0, DONE: 1 });
      expect(response.body.billing).toEqual({
        mode: 'SIMULATION',
        plan: 'FREE',
        growthAllowed: false,
        reason: 'BILLING_STALE',
        limits: { members: 5, teams: 2, projects: 3 },
        graceEndsAt: '2026-12-04T10:00:00.000Z',
        staleAt: '2026-12-04T10:00:00.000Z',
      });
    }
    for (const who of [bob, viewer]) {
      expect((await get(`/organizations/${id}/admin-dashboard`, who)).status).toBe(403);
      expect((await get(`/organizations/${id}/audit-events`, who)).status).toBe(403);
    }
    const mine = await get(`/organizations/${id}/dashboard`, bob);
    expect(Object.keys(mine.body.billing).sort()).toEqual([
      'graceEndsAt',
      'growthAllowed',
      'limits',
      'mode',
      'plan',
      'reason',
      'staleAt',
    ]);
    expect(mine.body).not.toHaveProperty('usage');
  } finally {
    service.now = clock;
  }
});
it('rejects unauthenticated, foreign and ambiguous read requests without requiring mutation credentials', async () => {
  const id = await org(),
    stranger = await actor();
  for (const route of ['dashboard', 'admin-dashboard', 'audit-events']) {
    expect((await get(`/organizations/${id}/${route}`, stranger)).status).toBe(404);
    expect((await get(`/organizations/${randomUUID()}/${route}`)).status).toBe(404);
    expect(
      (
        await request(app.getHttpServer())
          .get(`/api/v1/organizations/${id}/${route}`)
          .set('X-BFF-Token', process.env.BFF_TOKEN!)
      ).status,
    ).toBe(401);
  }
  for (const route of ['dashboard', 'admin-dashboard'])
    for (const q of ['?limit=1', '?unknown=x', '?x=1&x=2'])
      expect((await get(`/organizations/${id}/${route}${q}`)).status).toBe(422);
  for (const q of [
    'limit=0',
    'limit=101',
    'limit=2&limit=3',
    'action=task.created&action=task.deleted',
    'actorType=user',
    'fromDate=2025-02-29',
    'fromDate=2026-12-01&toDate=2026-01-01',
    'resourceType%5Bfoo%5D=task',
    'unknown=x',
    'cursor=',
  ])
    expect((await get(`/organizations/${id}/audit-events?${q}`)).status).toBe(422);
  const valid = await get(`/organizations/${id}/dashboard`);
  expect(valid.status).toBe(200);
  expect(valid.headers['cache-control']).toBe('private, no-store');
  expect(valid.headers.vary).toContain('Cookie');
});
it('exposes an explicit redacted audit projection and exact inclusive UTC filters', async () => {
  const id = await org(),
    other = await org(),
    admin = await member(id, 'ADMIN'),
    foreignUser = randomUUID(),
    secret = 'synthetic-private-summary-marker';
  const first = await audit(id, {
      at: '2026-02-28T23:59:59.999999Z',
      summary: {
        token: secret,
        email: 'private@example.test',
        providerUrl: 'https://synthetic.invalid/private',
      },
    }),
    inside = await audit(id, {
      at: '2026-03-01T00:00:00.000000Z',
      actorId: foreignUser,
      summary: { private: secret },
    }),
    last = await audit(id, {
      at: '2026-03-01T23:59:59.999999Z',
      actorType: 'SYSTEM',
      actorId: null,
      action: 'billing.updated',
      resourceType: 'organization',
    }),
    after = await audit(id, { at: '2026-03-02T00:00:00.000000Z' });
  await audit(other, { at: '2026-03-01T12:00:00Z' });
  const response = await get(
    `/organizations/${id}/audit-events?fromDate=2026-03-01&toDate=2026-03-01`,
    admin,
  );
  expect(response.status).toBe(200);
  expect(response.body.items.map((row: { id: string }) => row.id)).toEqual([last, inside]);
  expect(response.body.items[1].actorId).toBe(foreignUser);
  expect(response.body.items[0].actorId).toBeNull();
  for (const row of response.body.items)
    expect(Object.keys(row).sort()).toEqual([
      'action',
      'actorId',
      'actorType',
      'createdAt',
      'id',
      'resourceId',
      'resourceType',
    ]);
  expect(JSON.stringify(response.body)).not.toContain(secret);
  expect(JSON.stringify(response.body)).not.toContain('private@example.test');
  expect(
    (
      await get(
        `/organizations/${id}/audit-events?action=task.created&resourceType=task&actorType=USER&fromDate=2026-03-01&toDate=2026-03-01`,
      )
    ).body.items.map((row: { id: string }) => row.id),
  ).toEqual([inside]);
  expect((await get(`/organizations/${id}/audit-events?action=task.creat`)).body.items).toEqual([]);
  expect(
    (
      await get(`/organizations/${id}/audit-events?fromDate=2026-02-28&toDate=2026-03-02`)
    ).body.items.map((row: { id: string }) => row.id),
  ).toEqual([after, last, inside, first]);
});
it('retains microseconds and UUID ties without duplicate or missing audit entries across live keyset pages', async () => {
  const id = await org(),
    ids = [
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
      '33333333-3333-4333-8333-333333333333',
      '44444444-4444-4444-8444-444444444444',
    ];
  for (let i = 0; i < ids.length; i++)
    await audit(id, {
      id: ids[i],
      at: i < 2 ? '2026-01-01T00:00:00.123455Z' : '2026-01-01T00:00:00.123456Z',
    });
  let cursor: string | null = null;
  const received: string[] = [];
  do {
    const response = await get(
      `/organizations/${id}/audit-events?action=task.created&limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    expect(response.status).toBe(200);
    expect(response.body.items).toHaveLength(1);
    expect(response.body.items[0].createdAt).toMatch(/\.12345[56]Z$/);
    received.push(response.body.items[0].id);
    cursor = response.body.nextCursor;
  } while (cursor);
  expect(received).toEqual([...ids].reverse());
  expect(new Set(received).size).toBe(4);
});
it('binds HTTP audit cursors to public session, user, organization and every filter while keeping read rights current', async () => {
  const id = await org(),
    other = await org(),
    admin = await member(id, 'ADMIN');
  for (let i = 0; i < 3; i++) await audit(id, { at: `2026-01-01T00:00:00.00000${i}Z` });
  const path = `/organizations/${id}/audit-events?action=task.created&resourceType=task&actorType=USER&fromDate=2026-01-01&toDate=2026-12-31&limit=1`,
    first = await get(path),
    cursor = encodeURIComponent(first.body.nextCursor as string);
  expect(first.status).toBe(200);
  for (const change of [
    path.replace('limit=1', 'limit=2'),
    path.replace('task.created', 'task.updated'),
    path.replace('resourceType=task', 'resourceType=project'),
    path.replace('actorType=USER', 'actorType=SYSTEM'),
    path.replace('fromDate=2026-01-01', 'fromDate=2026-01-02'),
    path.replace('toDate=2026-12-31', 'toDate=2026-12-30'),
    path.replace(id, other),
  ])
    expect((await get(`${change}&cursor=${cursor}`)).status).toBe(422);
  expect((await get(`${path}&cursor=${cursor}`, admin)).status).toBe(422);
  const token = randomBytes(32).toString('base64url');
  await database.query(
    "INSERT INTO sessions(token_hash,user_id,credential_version,csrf_token,idle_expires_at,absolute_expires_at) VALUES($1,$2,1,$3,now()+interval '24 hours',now()+interval '7 days')",
    [digest(token), owner.id, randomBytes(32).toString('base64url')],
  );
  expect(
    (await get(`${path}&cursor=${cursor}`, { ...owner, token, cookie: `__Host-session=${token}` }))
      .status,
  ).toBe(422);
  expect((await get(`${path}&cursor=${cursor}x`)).status).toBe(422);
  expect((await get(`${path}&cursor=${cursor}`)).status).toBe(200);
});
it('rechecks administrator rights after an observed Org wait even with a previously valid audit cursor', async () => {
  const id = await org(),
    admin = await member(id, 'ADMIN');
  for (let i = 0; i < 3; i++) await audit(id);
  const page = await get(`/organizations/${id}/audit-events?limit=1`, admin);
  expect(page.status).toBe(200);
  expect(page.body.nextCursor).toBeTruthy();
  const blocker = await database.connect();
  let pending: Promise<request.Response> | undefined;
  try {
    await blocker.query('BEGIN');
    await blocker.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE', [id]);
    const pid = (await blocker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid as number;
    await blocker.query(
      "UPDATE memberships SET role='VIEWER' WHERE organization_id=$1 AND user_id=$2",
      [id, admin.id],
    );
    pending = Promise.resolve(
      get(
        `/organizations/${id}/audit-events?limit=1&cursor=${encodeURIComponent(page.body.nextCursor as string)}`,
        admin,
      ),
    );
    await waitForLock(pid);
    await blocker.query('COMMIT');
    const response = await pending;
    expect(response.status).toBe(403);
    expect(response.body).not.toHaveProperty('items');
    expect((await get(`/organizations/${id}/admin-dashboard`, admin)).status).toBe(403);
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
    if (pending) await Promise.allSettled([pending]);
  }
});
it('takes the dashboard clock and team scope only after a controlled Org wait and committed team revocation', async () => {
  const id = await org(),
    bob = await member(id, 'MEMBER'),
    t = await team(id, [owner, bob]),
    p = await project(id, t);
  await task(id, t, p, { assignee: owner, due: '2026-03-29', title: 'Revoked team marker' });
  const service = app.get(InsightsService),
    clock = service.now;
  let time = '2026-03-29T23:59:59.999Z',
    reads = 0;
  service.now = () => {
    reads++;
    return new Date(time);
  };
  const blocker = await database.connect();
  let pending: Promise<request.Response> | undefined;
  try {
    await blocker.query('BEGIN');
    await blocker.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE', [id]);
    const pid = (await blocker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid as number;
    await blocker.query(
      'DELETE FROM team_members WHERE organization_id=$1 AND team_id=$2 AND user_id=$3',
      [id, t, bob.id],
    );
    pending = Promise.resolve(get(`/organizations/${id}/dashboard`, bob));
    await waitForLock(pid);
    expect(reads).toBe(0);
    time = '2026-03-30T00:00:00.000Z';
    await blocker.query('COMMIT');
    const response = await pending;
    expect(response.status).toBe(200);
    expect(response.body.asOf).toBe(time);
    expect(response.body.totals).toEqual({
      projects: 0,
      tasks: 0,
      overdueTasks: 0,
      assignedToMe: 0,
    });
    expect(response.body.myTasks).toEqual([]);
    expect(JSON.stringify(response.body)).not.toContain('Revoked team marker');
    expect(reads).toBe(1);
  } finally {
    service.now = clock;
    await blocker.query('ROLLBACK');
    blocker.release();
    if (pending) await Promise.allSettled([pending]);
  }
});
it('refuses a dashboard read whose organization membership was removed while waiting', async () => {
  const id = await org(),
    bob = await member(id, 'MEMBER'),
    blocker = await database.connect();
  let pending: Promise<request.Response> | undefined;
  try {
    await blocker.query('BEGIN');
    await blocker.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE', [id]);
    const pid = (await blocker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid as number;
    await blocker.query('DELETE FROM memberships WHERE organization_id=$1 AND user_id=$2', [
      id,
      bob.id,
    ]);
    pending = Promise.resolve(get(`/organizations/${id}/dashboard`, bob));
    await waitForLock(pid);
    await blocker.query('COMMIT');
    const response = await pending;
    expect(response.status).toBe(404);
    expect(response.body).not.toHaveProperty('totals');
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
    if (pending) await Promise.allSettled([pending]);
  }
});
it('bounds complete audit pages including UTF8 JSON and cursor without skipping remaining entries', async () => {
  const id = await org(),
    first = await audit(id, { at: '2099-01-01T00:00:00.000002Z', action: 'a'.repeat(300000) }),
    second = await audit(id, { at: '2099-01-01T00:00:00.000001Z', action: 'b'.repeat(300000) });
  const path = `/organizations/${id}/audit-events?limit=100`,
    page = await get(path);
  expect(page.status).toBe(200);
  expect(page.body.items.map((row: { id: string }) => row.id)).toEqual([first]);
  expect(page.body.nextCursor).toBeTruthy();
  expect(Buffer.byteLength(JSON.stringify(page.body), 'utf8')).toBeLessThanOrEqual(
    AUDIT_RESPONSE_BYTES,
  );
  const next = await get(`${path}&cursor=${encodeURIComponent(page.body.nextCursor as string)}`);
  expect(next.status).toBe(200);
  expect(next.body.items[0].id).toBe(second);
  expect(Buffer.byteLength(JSON.stringify(next.body), 'utf8')).toBeLessThanOrEqual(
    AUDIT_RESPONSE_BYTES,
  );
  expect(next.body.nextCursor).toBeNull();
});
it('returns a bounded explicit failure for a single oversized legacy audit row, including JSON escaping expansion', async () => {
  for (const action of ['😀'.repeat(130000), '\\'.repeat(260000)]) {
    const id = await org();
    await audit(id, { at: '2099-01-01T00:00:00.000001Z', action });
    const response = await get(`/organizations/${id}/audit-events`);
    expect(response.status).toBe(503);
    expect(response.body.code).toBe('AUDIT_ENTRY_TOO_LARGE');
    expect(response.body).not.toHaveProperty('items');
    expect(Buffer.byteLength(JSON.stringify(response.body), 'utf8')).toBeLessThan(2000);
  }
});
it('returns bounded dependency failure after an actual Org lock timeout and permits a fresh retry', async () => {
  const id = await org(),
    blocker = await database.connect();
  let pending: Promise<request.Response> | undefined;
  try {
    await blocker.query('BEGIN');
    await blocker.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE', [id]);
    const pid = (await blocker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid as number;
    pending = Promise.resolve(get(`/organizations/${id}/dashboard`));
    await waitForLock(pid);
    const response = await pending;
    expect(response.status).toBe(503);
    expect(response.body.code).toBe('INSIGHTS_UNAVAILABLE');
    expect(Object.keys(response.body).sort()).toEqual([
      'code',
      'requestId',
      'status',
      'title',
      'type',
    ]);
    await blocker.query('COMMIT');
    expect((await get(`/organizations/${id}/dashboard`)).status).toBe(200);
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
    if (pending) await Promise.allSettled([pending]);
  }
});
