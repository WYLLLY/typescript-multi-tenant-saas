import 'dotenv/config';
import { randomUUID, randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { createApi } from '../../apps/api/src/app';
import { digest } from '../../apps/api/src/identity/security';
const database = new Pool({ connectionString: process.env.MIGRATOR_DATABASE_URL });
type Actor = { id: string; cookie: string; csrf: string };
const users: string[] = [],
  organizations: string[] = [];
let app: INestApplication, owner: Actor;
async function actor(): Promise<Actor> {
  const id = randomUUID(),
    token = randomBytes(32).toString('base64url'),
    csrf = randomBytes(32).toString('base64url');
  users.push(id);
  await database.query(
    "INSERT INTO users(id,email,display_name,password_hash,verified_at) VALUES($1,$2,'Synthetic Worker','not-login',now())",
    [id, `work-${id}@example.test`],
  );
  await database.query(
    "INSERT INTO sessions(token_hash,user_id,credential_version,csrf_token,idle_expires_at,absolute_expires_at) VALUES($1,$2,1,$3,now()+interval '24 hours',now()+interval '7 days')",
    [digest(token), id, csrf],
  );
  return { id, cookie: `__Host-session=${token}`, csrf };
}
function call(
  method: 'get' | 'post' | 'patch' | 'delete',
  path: string,
  who = owner,
  body?: unknown,
) {
  const pending = request(app.getHttpServer())
    [method](`/api/v1${path}`)
    .set('X-BFF-Token', process.env.BFF_TOKEN!)
    .set('Cookie', who.cookie);
  if (method !== 'get')
    pending.set('Origin', process.env.PUBLIC_ORIGIN!).set('X-CSRF-Token', who.csrf);
  return body === undefined ? pending : pending.send(body);
}
async function fixture() {
  const org = (
    await call('post', '/organizations', owner, {
      name: 'Synthetic work',
      slug: `work-${randomUUID()}`,
    }).set('Idempotency-Key', randomUUID())
  ).body.id as string;
  organizations.push(org);
  const team = (
    await call('post', `/organizations/${org}/teams`, owner, { name: 'Synthetic delivery' }).set(
      'Idempotency-Key',
      randomUUID(),
    )
  ).body.id as string;
  return { org, team };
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
      'organization_creation_keys',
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
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
    await database.end();
  }
});
it('lists a real scoped project through HTTP for a verified current session', async () => {
  const { org, team } = await fixture(),
    id = randomUUID();
  await database.query(
    "INSERT INTO projects(id,organization_id,team_id,title) VALUES($1,$2,$3,'Scoped project')",
    [id, org, team],
  );
  const response = await call('get', `/organizations/${org}/projects`);
  expect(response.status).toBe(200);
  expect(response.body.items.map((p: { id: string }) => p.id)).toEqual([id]);
  expect(response.body.nextCursor).toBeNull();
});
it('rejects presentation-selector text exceeding PostgreSQL character bounds before storage', async () => {
  const { org, team } = await fixture();
  const response = await call('post', `/organizations/${org}/projects`, owner, {
    teamId: team,
    title: 'a\uFE0F'.repeat(160),
  }).set('Idempotency-Key', randomUUID());
  expect(response.status).toBe(422);
  const accepted = await call('post', `/organizations/${org}/projects`, owner, {
    teamId: team,
    title: '😀'.repeat(160),
    description: 'a\uFE0F'.repeat(5000),
  }).set('Idempotency-Key', randomUUID());
  expect(accepted.status).toBe(201);
  expect(Array.from(accepted.body.title as string)).toHaveLength(160);
  for (const body of [{ description: 'a\uFE0F'.repeat(5001) }, { title: 'a\uFE0E'.repeat(81) }])
    expect(
      (
        await call('patch', `/organizations/${org}/projects/${accepted.body.id}`, owner, body).set(
          'If-Match',
          '"1"',
        )
      ).status,
    ).toBe(422);
  const work = await task(org, accepted.body.id);
  expect(
    (
      await call('post', `/organizations/${org}/tasks/${work.id}/comments`, owner, {
        body: 'a\uFE0F'.repeat(5001),
      }).set('Idempotency-Key', randomUUID())
    ).status,
  ).toBe(422);
  expect(
    (
      await call('post', `/organizations/${org}/tasks/${work.id}/comments`, owner, {
        body: '😀'.repeat(10000),
      }).set('Idempotency-Key', randomUUID())
    ).status,
  ).toBe(201);
  expect(
    (
      await call('patch', `/organizations/${org}/tasks/${work.id}`, owner, {
        title: 'a\uFE0E'.repeat(81),
      }).set('If-Match', '"1"')
    ).status,
  ).toBe(422);
  expect(
    (
      await call(
        'get',
        `/organizations/${org}/tasks?${new URLSearchParams({ q: '😀'.repeat(100) })}`,
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await call(
        'get',
        `/organizations/${org}/tasks?${new URLSearchParams({ q: '😀'.repeat(101) })}`,
      )
    ).status,
  ).toBe(422);
});

async function project(
  org: string,
  team: string,
  title = 'Synthetic project',
  who = owner,
  key = randomUUID(),
) {
  const res = await call('post', `/organizations/${org}/projects`, who, {
    teamId: team,
    title,
  }).set('Idempotency-Key', key);
  expect(res.status).toBe(201);
  return res.body as { id: string; version: number; teamId: string };
}
async function task(
  org: string,
  projectId: string,
  who = owner,
  title = 'Synthetic task',
  key = randomUUID(),
) {
  const res = await call('post', `/organizations/${org}/projects/${projectId}/tasks`, who, {
    title,
  }).set('Idempotency-Key', key);
  expect(res.status).toBe(201);
  return res.body as { id: string; version: number; number: number };
}
async function comment(
  org: string,
  taskId: string,
  who = owner,
  body = 'Synthetic comment',
  key = randomUUID(),
) {
  const res = await call('post', `/organizations/${org}/tasks/${taskId}/comments`, who, {
    body,
  }).set('Idempotency-Key', key);
  expect(res.status).toBe(201);
  return res.body as { id: string; version: number; body: string | null };
}
async function addMember(org: string, who: Actor, team: string, role = 'MEMBER') {
  await database.query('INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,$3)', [
    org,
    who.id,
    role,
  ]);
  await database.query(
    'INSERT INTO team_members(organization_id,team_id,user_id) VALUES($1,$2,$3)',
    [org, team, who.id],
  );
}
it('creates and edits projects idempotently with exact ETags and server-owned immutable scope', async () => {
  const { org, team } = await fixture(),
    key = randomUUID(),
    p = await project(org, team, 'Initial project', owner, key),
    path = `/organizations/${org}/projects/${p.id}`;
  expect((await project(org, team, 'Initial project', owner, key)).id).toBe(p.id);
  expect(
    (
      await call('post', `/organizations/${org}/projects`, owner, {
        teamId: team,
        title: 'Changed intent',
      }).set('Idempotency-Key', key)
    ).status,
  ).toBe(409);
  expect((await call('get', path)).headers.etag).toBe('"1"');
  expect((await call('patch', path, owner, { title: 'Changed' })).status).toBe(428);
  expect(
    (await call('patch', path, owner, { title: 'Changed' }).set('If-Match', '"2"')).status,
  ).toBe(412);
  for (const body of [
    {},
    { title: null },
    { description: null },
    { teamId: randomUUID() },
    { title: ' ' },
    { description: 'x'.repeat(10001) },
    { title: 'bad\0text' },
  ])
    expect((await call('patch', path, owner, body).set('If-Match', '"1"')).status).toBe(422);
  const changed = await call('patch', path, owner, {
    title: 'Changed',
    description: 'Text <script> is plain text',
  }).set('If-Match', '"1"');
  expect(changed.status).toBe(200);
  expect(changed.body.version).toBe(2);
  expect(changed.headers.etag).toBe('"2"');
  expect((await project(org, team, 'Initial project', owner, key)) as unknown).toMatchObject({
    id: p.id,
    version: 2,
    title: 'Changed',
  });
});
it('updates task fields and actual calendar dates without shifting or accepting mass assignment', async () => {
  const { org, team } = await fixture(),
    member = await actor();
  await addMember(org, member, team);
  const p = await project(org, team),
    t = await task(org, p.id),
    path = `/organizations/${org}/tasks/${t.id}`;
  const updated = await call('patch', path, owner, {
    status: 'DONE',
    priority: 'HIGH',
    dueDate: '2024-02-29',
    assigneeUserId: member.id,
    description: 'Work description',
  }).set('If-Match', '"1"');
  expect(updated.status).toBe(200);
  expect(updated.body).toMatchObject({
    status: 'DONE',
    priority: 'HIGH',
    dueDate: '2024-02-29',
    assigneeUserId: member.id,
    version: 2,
  });
  expect(
    (
      await call('patch', path, owner, { dueDate: null, assigneeUserId: null, status: 'TODO' }).set(
        'If-Match',
        '"2"',
      )
    ).body,
  ).toMatchObject({ dueDate: null, assigneeUserId: null, status: 'TODO', version: 3 });
  for (const body of [
    { dueDate: '2025-02-29' },
    { dueDate: '2026-04-31' },
    { title: null },
    { status: null },
    { status: 'INVALID' },
    { priority: 'URGENT' },
    { number: 99 },
    { projectId: randomUUID() },
    { description: 'x\0y' },
  ])
    expect((await call('patch', path, owner, body).set('If-Match', '"3"')).status).toBe(422);
  expect(
    (
      await call('patch', path, owner, { assigneeUserId: (await actor()).id }).set(
        'If-Match',
        '"3"',
      )
    ).status,
  ).toBe(404);
  expect((await call('patch', path, owner, { title: 'Stale' }).set('If-Match', '"1"')).status).toBe(
    412,
  );
  expect((await call('delete', path)).status).toBe(428);
});
it('enforces own-team scope before reads, searches, filters, assignees and nested comment access', async () => {
  const { org, team } = await fixture(),
    member = await actor(),
    viewer = await actor(),
    admin = await actor();
  await addMember(org, member, team);
  await addMember(org, viewer, team, 'VIEWER');
  await addMember(org, admin, team, 'ADMIN');
  const second = (
    await call('post', `/organizations/${org}/teams`, owner, { name: 'Other team' }).set(
      'Idempotency-Key',
      randomUUID(),
    )
  ).body.id as string;
  const visible = await project(org, team, 'Visible project'),
    hidden = await project(org, second, 'Private secret project');
  const shown = await task(org, visible.id, owner, 'Visible work'),
    secret = await task(org, hidden.id, owner, 'Private secret work'),
    c = await comment(org, secret.id);
  for (const path of [
    `/projects/${hidden.id}`,
    `/projects/${hidden.id}/tasks`,
    `/projects/${hidden.id}/assignees`,
    `/tasks/${secret.id}`,
    `/tasks/${secret.id}/comments`,
  ])
    expect((await call('get', `/organizations/${org}${path}`, member)).status).toBe(404);
  expect(
    (
      await call('patch', `/organizations/${org}/comments/${c.id}`, member, {
        body: 'Crossed',
      }).set('If-Match', '"1"')
    ).status,
  ).toBe(404);
  expect(
    (await call('get', `/organizations/${org}/projects`, member)).body.items.map(
      (p: { id: string }) => p.id,
    ),
  ).toEqual([visible.id]);
  expect((await call('get', `/organizations/${org}/tasks?q=Private`, member)).body.items).toEqual(
    [],
  );
  expect(
    (await call('get', `/organizations/${org}/tasks?projectId=${hidden.id}`, member)).body.items,
  ).toEqual([]);
  expect(
    (await call('get', `/organizations/${org}/tasks`, viewer)).body.items.map(
      (t: { id: string }) => t.id,
    ),
  ).toEqual([shown.id]);
  expect((await call('get', `/organizations/${org}/tasks`, admin)).body.items).toHaveLength(2);
  const choices = (
    await call('get', `/organizations/${org}/projects/${visible.id}/assignees`, member)
  ).body.items as Record<string, unknown>[];
  expect(choices.map((c) => c.userId).sort()).toEqual([member.id, viewer.id, admin.id].sort());
  expect(choices.every((c) => Object.keys(c).sort().join(',') === 'displayName,userId')).toBe(true);
  expect(
    (
      await call('post', `/organizations/${org}/projects/${visible.id}/tasks`, viewer, {
        title: 'Forbidden',
      }).set('Idempotency-Key', randomUUID())
    ).status,
  ).toBe(403);
  expect(
    (
      await call('post', `/organizations/${org}/tasks/${shown.id}/comments`, viewer, {
        body: 'Forbidden',
      }).set('Idempotency-Key', randomUUID())
    ).status,
  ).toBe(403);
  const foreign = await fixture();
  expect((await call('get', `/organizations/${foreign.org}/tasks/${shown.id}`)).status).toBe(404);
  expect(
    (
      await call('post', `/organizations/${foreign.org}/projects`, owner, {
        teamId: team,
        title: 'Crossed',
      }).set('Idempotency-Key', randomUUID())
    ).status,
  ).toBe(404);
});
it('permits only author or administrator comment moderation and never exposes tombstone text', async () => {
  const { org, team } = await fixture(),
    author = await actor(),
    other = await actor();
  await addMember(org, author, team);
  await addMember(org, other, team);
  const p = await project(org, team),
    t = await task(org, p.id),
    c = await comment(org, t.id, author, 'Private removed comment'),
    path = `/organizations/${org}/comments/${c.id}`;
  expect(
    (
      await call('post', `/organizations/${org}/tasks/${t.id}/comments`, author, {
        body: 'bad\0comment',
      }).set('Idempotency-Key', randomUUID())
    ).status,
  ).toBe(422);
  expect(
    (await call('patch', path, other, { body: 'Not own comment' }).set('If-Match', '"1"')).status,
  ).toBe(403);
  expect((await call('delete', path, other).set('If-Match', '"1"')).status).toBe(403);
  expect(
    (await call('patch', path, author, { body: 'Author edit' }).set('If-Match', '"1"')).body,
  ).toMatchObject({ body: 'Author edit', version: 2 });
  expect((await call('delete', path, owner).set('If-Match', '"2"')).body).toMatchObject({
    body: null,
    version: 3,
  });
  const rows = (await call('get', `/organizations/${org}/tasks/${t.id}/comments`, author)).body
    .items;
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ body: null, version: 3 });
  expect(JSON.stringify(rows)).not.toContain('Author edit');
  expect(
    (await call('patch', path, author, { body: 'Resurrect' }).set('If-Match', '"3"')).status,
  ).toBe(404);
});
it('does not resurrect deleted task/comment text on create replay and rechecks parent lifecycle and current rights', async () => {
  const { org, team } = await fixture(),
    member = await actor();
  await addMember(org, member, team);
  const p = await project(org, team),
    taskKey = randomUUID(),
    t = await task(org, p.id, member, 'Replay task', taskKey),
    commentKey = randomUUID(),
    c = await comment(org, t.id, member, 'Replay comment', commentKey);
  await call('delete', `/organizations/${org}/comments/${c.id}`, member).set('If-Match', '"1"');
  const replay = await call('post', `/organizations/${org}/tasks/${t.id}/comments`, member, {
    body: 'Replay comment',
  }).set('Idempotency-Key', commentKey);
  expect(replay.status).toBe(404);
  expect(JSON.stringify(replay.body)).not.toContain('Replay comment');
  const deleted = await call('delete', `/organizations/${org}/tasks/${t.id}`, member).set(
    'If-Match',
    '"1"',
  );
  expect(deleted.body).toEqual({ id: t.id, deleted: true, version: 2 });
  expect(
    (
      await call('post', `/organizations/${org}/projects/${p.id}/tasks`, member, {
        title: 'Replay task',
      }).set('Idempotency-Key', taskKey)
    ).status,
  ).toBe(404);
  expect((await call('get', `/organizations/${org}/tasks/${t.id}/comments`, member)).status).toBe(
    404,
  );
  const secondKey = randomUUID(),
    second = await task(org, p.id, member, 'Current replay', secondKey);
  await call('patch', `/organizations/${org}/tasks/${second.id}`, member, {
    description: 'Latest text',
  }).set('If-Match', '"1"');
  expect((await task(org, p.id, member, 'Current replay', secondKey)) as unknown).toMatchObject({
    description: 'Latest text',
    version: 2,
  });
  await call('post', `/organizations/${org}/projects/${p.id}/archive`, owner, {}).set(
    'If-Match',
    '"1"',
  );
  expect(
    (
      await call('post', `/organizations/${org}/projects/${p.id}/tasks`, member, {
        title: 'Current replay',
      }).set('Idempotency-Key', secondKey)
    ).status,
  ).toBe(409);
  await call('delete', `/organizations/${org}/members/${member.id}`);
  expect(
    (
      await call('post', `/organizations/${org}/projects/${p.id}/tasks`, member, {
        title: 'Current replay',
      }).set('Idempotency-Key', secondKey)
    ).status,
  ).toBe(404);
});

it('preserves PostgreSQL microseconds and stable descending IDs across signed project/task/comment pages', async () => {
  const { org, team } = await fixture(),
    p = await project(org, team),
    ids = [randomUUID(), randomUUID(), randomUUID()];
  const projectIds = [
    p.id,
    (await project(org, team, 'Second page project')).id,
    (await project(org, team, 'Third page project')).id,
  ];
  await database.query(
    "UPDATE projects SET created_at='2026-12-03T10:00:00.123456Z' WHERE organization_id=$1",
    [org],
  );
  const projectSeen: string[] = [];
  let projectCursor: string | null = null;
  do {
    const res = await call(
      'get',
      `/organizations/${org}/projects?limit=1${projectCursor ? `&cursor=${encodeURIComponent(projectCursor)}` : ''}`,
    );
    expect(res.status).toBe(200);
    projectSeen.push(...res.body.items.map((row: { id: string }) => row.id));
    projectCursor = res.body.nextCursor;
  } while (projectCursor);
  expect(projectSeen).toEqual(projectIds.sort().reverse());
  for (let i = 0; i < ids.length; i++)
    await database.query(
      "INSERT INTO tasks(id,organization_id,team_id,project_id,number,title,created_by_user_id,created_at) VALUES($1,$2,$3,$4,$5,'Paged work',$6,$7::timestamptz)",
      [ids[i], org, team, p.id, i + 1, owner.id, `2026-12-03T10:00:00.12345${i}Z`],
    );
  const seen: string[] = [];
  let cursor: string | null = null;
  do {
    const res = await call(
      'get',
      `/organizations/${org}/tasks?limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    expect(res.status).toBe(200);
    seen.push(...res.body.items.map((t: { id: string }) => t.id));
    cursor = res.body.nextCursor;
  } while (cursor);
  expect(seen).toEqual([...ids].reverse());
  await database.query(
    "UPDATE tasks SET created_at='2026-12-03T10:00:00.999999Z' WHERE organization_id=$1",
    [org],
  );
  const first = await call('get', `/organizations/${org}/tasks?limit=2`),
    token = first.body.nextCursor as string;
  const second = await call(
    'get',
    `/organizations/${org}/tasks?limit=2&cursor=${encodeURIComponent(token)}`,
  );
  expect([...first.body.items, ...second.body.items].map((t: { id: string }) => t.id)).toEqual(
    [...ids].sort().reverse(),
  );
  for (const path of [
    `tasks?limit=3&cursor=${encodeURIComponent(token)}`,
    `tasks?limit=2&q=changed&cursor=${encodeURIComponent(token)}`,
    `tasks?limit=2&cursor=x${encodeURIComponent(token)}`,
    `projects?limit=2&cursor=${encodeURIComponent(token)}`,
  ])
    expect((await call('get', `/organizations/${org}/${path}`)).status).toBe(422);
  const another = await actor();
  await addMember(org, another, team);
  expect(
    (
      await call(
        'get',
        `/organizations/${org}/tasks?limit=2&cursor=${encodeURIComponent(token)}`,
        another,
      )
    ).status,
  ).toBe(422);
  const comments = [
    await comment(org, ids[0]!, owner, 'First'),
    await comment(org, ids[0]!, owner, 'Second'),
  ];
  await database.query(
    "UPDATE comments SET created_at='2026-12-03T10:00:00.123456Z' WHERE organization_id=$1",
    [org],
  );
  const c1 = await call('get', `/organizations/${org}/tasks/${ids[0]}/comments?limit=1`),
    c2 = await call(
      'get',
      `/organizations/${org}/tasks/${ids[0]}/comments?limit=1&cursor=${encodeURIComponent(c1.body.nextCursor)}`,
    );
  expect([...c1.body.items, ...c2.body.items].map((c: { id: string }) => c.id)).toEqual(
    comments
      .map((c) => c.id)
      .sort()
      .reverse(),
  );
});
it('applies literal substring search and all bounded task filters without wildcard expansion', async () => {
  const { org, team } = await fixture(),
    p = await project(org, team),
    first = await task(org, p.id, owner, 'Literal 100%_\\ query'),
    second = await task(org, p.id, owner, 'Other work');
  const updated = await call('patch', `/organizations/${org}/tasks/${first.id}`, owner, {
    status: 'IN_PROGRESS',
    priority: 'HIGH',
    dueDate: '2026-12-15',
  }).set('If-Match', '"1"');
  expect(updated.status).toBe(200);
  expect(updated.body).toMatchObject({
    status: 'IN_PROGRESS',
    priority: 'HIGH',
    dueDate: '2026-12-15',
    assigneeUserId: null,
  });
  expect(
    (
      await call('get', `/organizations/${org}/tasks?${new URLSearchParams({ q: '100%_\\' })}`)
    ).body.items.map((row: { id: string }) => row.id),
  ).toEqual([first.id]);
  const q = new URLSearchParams({
    q: '100%_\\',
    status: 'IN_PROGRESS',
    priority: 'HIGH',
    assigneeUserId: 'unassigned',
    dueFrom: '2026-12-01',
    dueTo: '2026-12-31',
    projectId: p.id,
    teamId: team,
  });
  expect(
    (await call('get', `/organizations/${org}/tasks?${q}`)).body.items.map(
      (t: { id: string }) => t.id,
    ),
  ).toEqual([first.id]);
  expect(
    (await call('get', `/organizations/${org}/tasks?q=${encodeURIComponent("' OR true --")}`)).body
      .items,
  ).toEqual([]);
  expect((await call('get', `/organizations/${org}/tasks?dueTo=2026-12-01`)).body.items).toEqual(
    [],
  );
  for (const query of [
    'limit=0',
    'limit=101',
    'limit=1e2',
    'q=a&q=b',
    'unknown=true',
    'q=%00',
    'dueFrom=2025-02-29',
    'status=INVALID',
  ])
    expect((await call('get', `/organizations/${org}/tasks?${query}`)).status).toBe(422);
  expect(
    (await call('get', `/organizations/${org}/projects/${p.id}/tasks`)).body.items.map(
      (t: { id: string }) => t.id,
    ),
  ).toEqual([second.id, first.id]);
});
it('keeps full multibyte and JSON-escaped descriptions within the byte budget without skipping rows', async () => {
  const { org, team } = await fixture(),
    p = await project(org, team),
    text = '😀'.repeat(2500) + '\u0001'.repeat(5000);
  for (let i = 0; i < 15; i++)
    await database.query(
      'INSERT INTO tasks(organization_id,team_id,project_id,number,title,description,created_by_user_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [org, team, p.id, i + 1, `Large task ${i}`, text, owner.id],
    );
  const ids = new Set<string>();
  let cursor: string | null = null,
    pages = 0;
  do {
    const res = await call(
      'get',
      `/organizations/${org}/tasks?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    expect(res.status).toBe(200);
    expect(Buffer.byteLength(JSON.stringify(res.body))).toBeLessThanOrEqual(512 * 1024);
    expect(res.body.items.length).toBeGreaterThan(0);
    for (const row of res.body.items) {
      expect(row.description).toBe(text);
      expect(ids.has(row.id)).toBe(false);
      ids.add(row.id);
    }
    cursor = res.body.nextCursor;
    pages++;
  } while (cursor);
  expect(ids.size).toBe(15);
  expect(pages).toBeGreaterThan(1);
});
it('preserves archived content for reading and prevents writes/restoration under archived parents', async () => {
  const { org, team } = await fixture(),
    p = await project(org, team),
    t = await task(org, p.id),
    c = await comment(org, t.id);
  await call('post', `/organizations/${org}/projects/${p.id}/archive`, owner, {}).set(
    'If-Match',
    '"1"',
  );
  expect((await call('get', `/organizations/${org}/tasks/${t.id}`)).status).toBe(200);
  expect((await call('get', `/organizations/${org}/projects`)).body.items).toEqual([]);
  expect(
    (await call('get', `/organizations/${org}/projects?archived=archived`)).body.items[0].id,
  ).toBe(p.id);
  expect(
    (
      await call('patch', `/organizations/${org}/tasks/${t.id}`, owner, { title: 'Blocked' }).set(
        'If-Match',
        '"1"',
      )
    ).status,
  ).toBe(409);
  expect(
    (
      await call('patch', `/organizations/${org}/comments/${c.id}`, owner, { body: 'Blocked' }).set(
        'If-Match',
        '"1"',
      )
    ).status,
  ).toBe(409);
  await call('post', `/organizations/${org}/teams/${team}/archive`, owner, {}).set(
    'If-Match',
    '"1"',
  );
  expect(
    (
      await call('post', `/organizations/${org}/projects/${p.id}/restore`, owner, {}).set(
        'If-Match',
        '"2"',
      )
    ).status,
  ).toBe(409);
  await call('post', `/organizations/${org}/teams/${team}/restore`, owner, {}).set(
    'If-Match',
    '"2"',
  );
  expect(
    (await call('get', `/organizations/${org}/projects/${p.id}`)).body.archivedAt,
  ).not.toBeNull();
});

async function blocker(sql: string, params: unknown[]) {
  const c = await database.connect();
  await c.query('BEGIN');
  await c.query(sql, params);
  const pid = (await c.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
  let released = false;
  return {
    pid,
    release: async () => {
      if (released) return;
      released = true;
      try {
        await c.query('ROLLBACK');
      } finally {
        c.release();
      }
    },
  };
}
async function waiters(pid: number, n: number) {
  const deadline = performance.now() + 1500;
  do {
    const result = await database.query<{ n: number }>(
      `WITH RECURSIVE waiting(pid) AS (SELECT pid FROM pg_stat_activity WHERE $1::integer=ANY(pg_blocking_pids(pid)) UNION SELECT a.pid FROM pg_stat_activity a JOIN waiting w ON w.pid=ANY(pg_blocking_pids(a.pid))) SELECT count(*)::integer AS n FROM pg_stat_activity a JOIN waiting w USING(pid) WHERE a.usename='p9_tenant' AND a.wait_event_type='Lock'`,
      [pid],
    );
    if (result.rows[0]!.n >= n) return;
    await new Promise<void>((r) => setImmediate(r));
  } while (performance.now() < deadline);
  throw new Error(`Expected ${n} observed work lock waiters`);
}
async function queued(
  sql: string,
  params: unknown[],
  first: () => PromiseLike<{ status: number; body: unknown }>,
  second: () => PromiseLike<{ status: number; body: unknown }>,
) {
  const lock = await blocker(sql, params),
    pending: Promise<{ status: number; body: unknown }>[] = [];
  try {
    pending.push(Promise.resolve(first()));
    await waiters(lock.pid, 1);
    pending.push(Promise.resolve(second()));
    await waiters(lock.pid, 2);
    await lock.release();
    return await Promise.all(pending);
  } finally {
    await lock.release();
    await Promise.allSettled(pending);
  }
}
const orgLock = 'SELECT id FROM organizations WHERE id=$1 FOR UPDATE';
it('serializes the final project quota and concurrent organization task numbers', async () => {
  const { org, team } = await fixture(),
    p = await project(org, team);
  await project(org, team, 'Second');
  const create = (title: string) =>
    call('post', `/organizations/${org}/projects`, owner, { teamId: team, title }).set(
      'Idempotency-Key',
      randomUUID(),
    );
  expect(
    (
      await queued(
        orgLock,
        [org],
        () => create('Contender one'),
        () => create('Contender two'),
      )
    ).map((r) => r.status),
  ).toEqual([201, 409]);
  const makeTask = () =>
    call('post', `/organizations/${org}/projects/${p.id}/tasks`, owner, {
      title: 'Concurrent task',
    }).set('Idempotency-Key', randomUUID());
  const results = await queued(orgLock, [org], makeTask, makeTask);
  expect(results.map((r) => r.status)).toEqual([201, 201]);
  expect(results.map((r) => (r.body as { number: number }).number)).toEqual([1, 2]);
});
it('serializes create/archive in both orders without late child writes or lock upgrades', async () => {
  for (const archiveFirst of [false, true]) {
    const { org, team } = await fixture(),
      p = await project(org, team);
    const create = () =>
      call('post', `/organizations/${org}/projects/${p.id}/tasks`, owner, {
        title: 'Racing task',
      }).set('Idempotency-Key', randomUUID());
    const archive = () =>
      call('post', `/organizations/${org}/projects/${p.id}/archive`, owner, {}).set(
        'If-Match',
        '"1"',
      );
    expect(
      (
        await queued(
          orgLock,
          [org],
          archiveFirst ? archive : create,
          archiveFirst ? create : archive,
        )
      ).map((r) => r.status),
    ).toEqual(archiveFirst ? [200, 409] : [201, 200]);
    expect(
      (await database.query('SELECT 1 FROM tasks WHERE organization_id=$1', [org])).rowCount,
    ).toBe(archiveFirst ? 0 : 1);
  }
});
it('serializes ordinary task edits against project archival in both orders', async () => {
  for (const archiveFirst of [false, true]) {
    const { org, team } = await fixture(),
      p = await project(org, team),
      t = await task(org, p.id);
    const edit = () =>
      call('patch', `/organizations/${org}/tasks/${t.id}`, owner, { title: 'Racing edit' }).set(
        'If-Match',
        '"1"',
      );
    const archive = () =>
      call('post', `/organizations/${org}/projects/${p.id}/archive`, owner, {}).set(
        'If-Match',
        '"1"',
      );
    expect(
      (
        await queued(orgLock, [org], archiveFirst ? archive : edit, archiveFirst ? edit : archive)
      ).map((r) => r.status),
    ).toEqual(archiveFirst ? [200, 409] : [200, 200]);
  }
});
it('serializes comments with task deletion in both orders and hides removed parents', async () => {
  for (const deletionFirst of [false, true]) {
    const { org, team } = await fixture(),
      p = await project(org, team),
      t = await task(org, p.id);
    const create = () =>
      call('post', `/organizations/${org}/tasks/${t.id}/comments`, owner, {
        body: 'Racing comment',
      }).set('Idempotency-Key', randomUUID());
    const remove = () =>
      call('delete', `/organizations/${org}/tasks/${t.id}`).set('If-Match', '"1"');
    expect(
      (
        await queued(
          orgLock,
          [org],
          deletionFirst ? remove : create,
          deletionFirst ? create : remove,
        )
      ).map((r) => r.status),
    ).toEqual(deletionFirst ? [200, 404] : [201, 200]);
    expect((await call('get', `/organizations/${org}/tasks/${t.id}/comments`)).status).toBe(404);
  }
});
it('rechecks comment versions and deletion after observed resource-lock waits', async () => {
  for (const deletionFirst of [false, true]) {
    const { org, team } = await fixture(),
      p = await project(org, team),
      t = await task(org, p.id),
      c = await comment(org, t.id);
    const edit = () =>
      call('patch', `/organizations/${org}/comments/${c.id}`, owner, { body: 'Racing edit' }).set(
        'If-Match',
        '"1"',
      );
    const remove = () =>
      call('delete', `/organizations/${org}/comments/${c.id}`).set('If-Match', '"1"');
    expect(
      (
        await queued(
          'SELECT id FROM comments WHERE id=$1 FOR UPDATE',
          [c.id],
          deletionFirst ? remove : edit,
          deletionFirst ? edit : remove,
        )
      ).map((r) => r.status),
    ).toEqual(deletionFirst ? [200, 404] : [200, 412]);
  }
});
it('serializes concurrent same-key comment creation and commits one comment and audit', async () => {
  const { org, team } = await fixture(),
    p = await project(org, team),
    t = await task(org, p.id),
    key = randomUUID(),
    route = `work.comments:${t.id}`;
  const intent = JSON.stringify([org, owner.id, route, key]);
  const create = () =>
    call('post', `/organizations/${org}/tasks/${t.id}/comments`, owner, { body: 'One intent' }).set(
      'Idempotency-Key',
      key,
    );
  const results = await queued(
    'SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
    [intent],
    create,
    create,
  );
  expect(results.map((r) => r.status)).toEqual([201, 201]);
  expect((results[0]!.body as { id: string }).id).toBe((results[1]!.body as { id: string }).id);
  expect(
    (await database.query('SELECT 1 FROM comments WHERE organization_id=$1', [org])).rowCount,
  ).toBe(1);
  expect(
    (
      await database.query(
        "SELECT 1 FROM audit_events WHERE organization_id=$1 AND action='comment.created'",
        [org],
      )
    ).rowCount,
  ).toBe(1);
});
it('rolls back business writes and allocated task numbers when transactional audit fails', async () => {
  const { org, team } = await fixture(),
    p = await project(org, team);
  const c = await database.connect();
  try {
    await c.query(
      "CREATE FUNCTION public.test_work_audit_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.organization_id::text=TG_ARGV[0] THEN RAISE EXCEPTION 'synthetic audit failure'; END IF; RETURN NEW; END $$",
    );
    await c.query(
      `CREATE TRIGGER test_work_audit_failure BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION public.test_work_audit_failure('${org}')`,
    );
    const response = await call('post', `/organizations/${org}/projects/${p.id}/tasks`, owner, {
      title: 'Must roll back',
    }).set('Idempotency-Key', randomUUID());
    expect(response.status).toBe(500);
    expect(
      (await database.query('SELECT 1 FROM tasks WHERE organization_id=$1', [org])).rowCount,
    ).toBe(0);
    expect(
      (await database.query('SELECT next_task_number FROM organizations WHERE id=$1', [org]))
        .rows[0].next_task_number,
    ).toBe(1);
  } finally {
    await c.query('DROP TRIGGER IF EXISTS test_work_audit_failure ON audit_events');
    await c.query('DROP FUNCTION IF EXISTS public.test_work_audit_failure()');
    c.release();
  }
});
it('rechecks lost team access and a former author demoted to Viewer after organization lock waits', async () => {
  const { org, team } = await fixture(),
    member = await actor();
  await addMember(org, member, team);
  const p = await project(org, team),
    t = await task(org, p.id),
    c = await comment(org, t.id, member);
  await task(org, p.id, owner, 'Second cursor row');
  const savedCursor = (await call('get', `/organizations/${org}/tasks?limit=1`, member)).body
    .nextCursor as string;
  expect(typeof savedCursor).toBe('string');
  const demote = () =>
    call('patch', `/organizations/${org}/members/${member.id}`, owner, { role: 'VIEWER' }).set(
      'If-Match',
      '"1"',
    );
  const editComment = () =>
    call('patch', `/organizations/${org}/comments/${c.id}`, member, {
      body: 'No longer allowed',
    }).set('If-Match', '"1"');
  expect((await queued(orgLock, [org], demote, editComment)).map((r) => r.status)).toEqual([
    200, 403,
  ]);
  await call('patch', `/organizations/${org}/members/${member.id}`, owner, { role: 'MEMBER' }).set(
    'If-Match',
    '"2"',
  );
  const revoke = () => call('delete', `/organizations/${org}/teams/${team}/members/${member.id}`);
  const editTask = () =>
    call('patch', `/organizations/${org}/tasks/${t.id}`, member, { title: 'Lost team access' }).set(
      'If-Match',
      '"1"',
    );
  expect((await queued(orgLock, [org], revoke, editTask)).map((r) => r.status)).toEqual([200, 404]);
  expect(
    (await database.query('SELECT version FROM tasks WHERE id=$1', [t.id])).rows[0].version,
  ).toBe(1);
  expect(
    (
      await database.query(
        "SELECT 1 FROM audit_events WHERE organization_id=$1 AND action IN ('task.updated','comment.updated')",
        [org],
      )
    ).rowCount,
  ).toBe(0);
  const afterRevocation = await call(
    'get',
    `/organizations/${org}/tasks?limit=1&cursor=${encodeURIComponent(savedCursor)}`,
    member,
  );
  expect(afterRevocation.status).toBe(200);
  expect(afterRevocation.body.items).toEqual([]);
  expect((await call('get', `/organizations/${org}/tasks?q=Synthetic`, member)).body.items).toEqual(
    [],
  );
});
it('serializes project creation against team archival in both lock orders', async () => {
  for (const archiveFirst of [false, true]) {
    const { org, team } = await fixture();
    const create = () =>
      call('post', `/organizations/${org}/projects`, owner, {
        teamId: team,
        title: 'Racing project',
      }).set('Idempotency-Key', randomUUID());
    const archive = () =>
      call('post', `/organizations/${org}/teams/${team}/archive`, owner, {}).set('If-Match', '"1"');
    expect(
      (
        await queued(
          orgLock,
          [org],
          archiveFirst ? archive : create,
          archiveFirst ? create : archive,
        )
      ).map((r) => r.status),
    ).toEqual(archiveFirst ? [200, 409] : [201, 200]);
    const rows = await database.query('SELECT archived_at FROM projects WHERE organization_id=$1', [
      org,
    ]);
    expect(rows.rowCount).toBe(archiveFirst ? 0 : 1);
    if (rows.rowCount) expect(rows.rows[0].archived_at).not.toBeNull();
  }
});
it('applies project restore quotas without deleting preserved archived work', async () => {
  const { org, team } = await fixture(),
    p = await project(org, team);
  await project(org, team, 'Second');
  await project(org, team, 'Third');
  await call('post', `/organizations/${org}/projects/${p.id}/archive`, owner, {}).set(
    'If-Match',
    '"1"',
  );
  await project(org, team, 'Replacement');
  expect(
    (
      await call('post', `/organizations/${org}/projects/${p.id}/restore`, owner, {}).set(
        'If-Match',
        '"2"',
      )
    ).status,
  ).toBe(409);
  expect(
    (await call('get', `/organizations/${org}/projects?archived=all`)).body.items,
  ).toHaveLength(4);
  expect(
    (await call('get', `/organizations/${org}/projects/${p.id}`)).body.archivedAt,
  ).not.toBeNull();
});
