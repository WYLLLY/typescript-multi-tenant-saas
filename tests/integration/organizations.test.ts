import 'dotenv/config';
import { randomUUID, randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { createApi } from '../../apps/api/src/app';
import { digest } from '../../apps/api/src/identity/security';
const owner = new Pool({ connectionString: process.env.MIGRATOR_DATABASE_URL });
let app: INestApplication;
type Actor = { id: string; email: string; cookie: string; csrf: string };
const users: string[] = [];
const organizations: string[] = [];
let alice: Actor;
async function actor(): Promise<Actor> {
  const id = randomUUID(),
    email = `org-${id}@example.test`,
    token = randomBytes(32).toString('base64url'),
    csrf = randomBytes(32).toString('base64url');
  users.push(id);
  await owner.query(
    "INSERT INTO users(id,email,display_name,password_hash,verified_at) VALUES($1,$2,'Synthetic','not-login',now())",
    [id, email],
  );
  await owner.query(
    "INSERT INTO sessions(token_hash,user_id,credential_version,csrf_token,reauthenticated_at,idle_expires_at,absolute_expires_at) VALUES($1,$2,1,$3,now(),now()+interval '24 hours',now()+interval '7 days')",
    [digest(token), id, csrf],
  );
  return { id, email, cookie: `__Host-session=${token}`, csrf };
}
function call(
  method: 'get' | 'post' | 'patch' | 'delete',
  path: string,
  who: Actor,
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
beforeAll(async () => {
  alice = await actor();
  app = await createApi();
  await app.init();
});
afterAll(async () => {
  await app?.close();
  for (const id of organizations) {
    const c = await owner.connect();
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
        await c.query(`DELETE FROM ${table} WHERE organization_id=$1`, [id]);
      await c.query('DELETE FROM organizations WHERE id=$1', [id]);
      await c.query('COMMIT');
    } catch (error) {
      await c.query('ROLLBACK');
      throw error;
    } finally {
      c.release();
    }
  }
  for (const id of users) {
    await owner.query('DELETE FROM sessions WHERE user_id=$1', [id]);
    await owner.query('DELETE FROM users WHERE id=$1', [id]);
  }
  await owner.end();
});
it('lists organizations through HTTP for a verified current database session', async () => {
  const response = await call('get', '/me/organizations', alice);
  expect(response.status).toBe(200);
  expect(response.body).toEqual({ items: [] });
});

async function createOrg(who = alice) {
  const response = await call('post', '/organizations', who, {
    name: 'Synthetic organization',
    slug: `org-${randomUUID()}`,
  }).set('Idempotency-Key', randomUUID());
  expect(response.status).toBe(201);
  organizations.push(response.body.id);
  return response.body as { id: string; version: number; role: string; ownerUserId: string };
}
async function member(org: string, who: Actor, role = 'MEMBER') {
  await owner.query('INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,$3)', [
    org,
    who.id,
    role,
  ]);
}
async function createTeam(org: string, name = 'Synthetic team', who = alice, key = randomUUID()) {
  const response = await call('post', `/organizations/${org}/teams`, who, { name }).set(
    'Idempotency-Key',
    key,
  );
  expect(response.status).toBe(201);
  return response.body as { id: string; name: string; version: number; archivedAt: string | null };
}
async function invitationToken(org: string, email: string) {
  const { decryptPayload } = await import('../../apps/api/src/jobs/encryption');
  const rows = await owner.query<{ encrypted_payload: string }>(
    'SELECT encrypted_payload FROM outbox_jobs WHERE organization_id=$1 ORDER BY created_at DESC',
    [org],
  );
  for (const row of rows.rows) {
    const payload = decryptPayload<{ to: string; text: string }>(row.encrypted_payload);
    if (payload.to === email) return new URL(payload.text).hash.slice('#token='.length);
  }
  throw new Error('Synthetic invitation mail fixture missing');
}
it('creates organizations idempotently and validates DTOs and optimistic versions', async () => {
  const input = { name: 'Synthetic keyed organization', slug: `org-${randomUUID()}` },
    key = randomUUID();
  const first = await call('post', '/organizations', alice, input).set('Idempotency-Key', key);
  expect(first.status).toBe(201);
  organizations.push(first.body.id);
  const replay = await call('post', '/organizations', alice, {
    slug: input.slug,
    name: input.name,
  }).set('Idempotency-Key', key);
  expect(replay.status).toBe(201);
  expect(replay.body.id).toBe(first.body.id);
  expect(
    (await call('post', '/organizations', alice, input).set('Idempotency-Key', randomUUID()))
      .status,
  ).toBe(409);
  expect(
    (
      await call('post', '/organizations', alice, { ...input, name: 'Changed' }).set(
        'Idempotency-Key',
        key,
      )
    ).status,
  ).toBe(409);
  expect(
    (
      await call('post', '/organizations', alice, { ...input, ownerUserId: randomUUID() }).set(
        'Idempotency-Key',
        randomUUID(),
      )
    ).status,
  ).toBe(422);
  const path = `/organizations/${first.body.id}`;
  expect((await call('patch', path, alice, { name: 'Changed' })).status).toBe(428);
  const changed = await call('patch', path, alice, { name: 'Changed' }).set('If-Match', '"1"');
  expect(changed.status).toBe(200);
  expect(changed.headers.etag).toBe('"2"');
  expect((await call('patch', path, alice, { name: 'Stale' }).set('If-Match', '"1"')).status).toBe(
    412,
  );
  expect((await call('get', path, await actor())).status).toBe(404);
});
it('restricts role changes and projects directory emails only to administrators', async () => {
  const org = await createOrg(),
    admin = await actor(),
    regular = await actor(),
    viewer = await actor();
  await member(org.id, admin, 'ADMIN');
  await member(org.id, regular);
  await member(org.id, viewer, 'VIEWER');
  const directory = await call('get', `/organizations/${org.id}/members`, regular);
  expect(directory.status).toBe(200);
  expect(directory.body.items.every((x: Record<string, unknown>) => !('email' in x))).toBe(true);
  expect(
    (await call('get', `/organizations/${org.id}/members`, admin)).body.items.every(
      (x: Record<string, unknown>) => typeof x.email === 'string',
    ),
  ).toBe(true);
  const path = `/organizations/${org.id}/members/${regular.id}`;
  expect((await call('patch', path, admin, { role: 'VIEWER' }).set('If-Match', '"1"')).status).toBe(
    200,
  );
  expect((await call('patch', path, admin, { role: 'ADMIN' }).set('If-Match', '"2"')).status).toBe(
    403,
  );
  expect(
    (
      await call('patch', `/organizations/${org.id}/members/${alice.id}`, admin, {
        role: 'VIEWER',
      }).set('If-Match', '"1"')
    ).status,
  ).toBe(403);
  expect(
    (await call('patch', path, viewer, { role: 'MEMBER' }).set('If-Match', '"2"')).status,
  ).toBe(403);
  expect((await call('patch', path, alice, { role: 'ADMIN' }).set('If-Match', '"2"')).status).toBe(
    200,
  );
});
it('transfers derived ownership only after recent reauthentication and allows former owner self-leave with audit', async () => {
  const org = await createOrg(),
    target = await actor();
  await member(org.id, target);
  await owner.query(
    "UPDATE sessions SET reauthenticated_at=now()-interval '11 minutes' WHERE user_id=$1",
    [alice.id],
  );
  expect(
    (
      await call('post', `/organizations/${org.id}/ownership-transfer`, alice, {
        userId: target.id,
      }).set('If-Match', '"1"')
    ).status,
  ).toBe(403);
  await owner.query('UPDATE sessions SET reauthenticated_at=now() WHERE user_id=$1', [alice.id]);
  expect((await call('delete', `/organizations/${org.id}/members/${alice.id}`, alice)).status).toBe(
    409,
  );
  const transferred = await call('post', `/organizations/${org.id}/ownership-transfer`, alice, {
    userId: target.id,
  }).set('If-Match', '"1"');
  expect(transferred.status).toBe(200);
  expect(transferred.body.role).toBe('ADMIN');
  expect(transferred.body.ownerUserId).toBe(target.id);
  expect((await call('get', `/organizations/${org.id}`, target)).body.role).toBe('OWNER');
  expect((await call('delete', `/organizations/${org.id}/members/${alice.id}`, alice)).status).toBe(
    200,
  );
  expect((await call('get', `/organizations/${org.id}`, alice)).status).toBe(404);
  expect(
    (
      await owner.query<{ n: string }>(
        "SELECT count(*) AS n FROM audit_events WHERE organization_id=$1 AND action='membership.removed'",
        [org.id],
      )
    ).rows[0]!.n,
  ).toBe('1');
});
it('enforces active-team quotas and archives child projects atomically without restoring them', async () => {
  const org = await createOrg(),
    first = await createTeam(org.id),
    second = await createTeam(org.id, 'Second');
  expect(
    (
      await call('post', `/organizations/${org.id}/teams`, alice, { name: 'Third' }).set(
        'Idempotency-Key',
        randomUUID(),
      )
    ).status,
  ).toBe(409);
  const project = randomUUID();
  await owner.query(
    "INSERT INTO projects(id,organization_id,team_id,title) VALUES($1,$2,$3,'Synthetic project')",
    [project, org.id, first.id],
  );
  const path = `/organizations/${org.id}/teams/${first.id}`;
  expect((await call('post', `${path}/archive`, alice, {}).set('If-Match', '"1"')).status).toBe(
    200,
  );
  await createTeam(org.id, 'Third');
  expect((await call('post', `${path}/restore`, alice, {}).set('If-Match', '"2"')).status).toBe(
    409,
  );
  expect(
    (
      await call('post', `/organizations/${org.id}/teams/${second.id}/archive`, alice, {}).set(
        'If-Match',
        '"1"',
      )
    ).status,
  ).toBe(200);
  expect((await call('post', `${path}/restore`, alice, {}).set('If-Match', '"2"')).status).toBe(
    200,
  );
  const child = await owner.query<{ archived: boolean; version: number }>(
    'SELECT archived_at IS NOT NULL AS archived,version FROM projects WHERE id=$1',
    [project],
  );
  expect(child.rows[0]).toEqual({ archived: true, version: 2 });
  expect((await call('patch', path, alice, { name: 'Stale' }).set('If-Match', '"2"')).status).toBe(
    412,
  );
});
it('verifies matching invitation email, encrypted link, one-time acceptance and pending seat reservations', async () => {
  const org = await createOrg(),
    bob = await actor(),
    wrong = await actor();
  const path = `/organizations/${org.id}/invitations`,
    key = randomUUID();
  const invited = await call('post', path, alice, {
    email: bob.email.toUpperCase(),
    role: 'MEMBER',
  }).set('Idempotency-Key', key);
  expect(invited.status).toBe(201);
  const replay = await call('post', path, alice, { email: bob.email, role: 'MEMBER' }).set(
    'Idempotency-Key',
    key,
  );
  expect(replay.status).toBe(201);
  expect(replay.body.id).toBe(invited.body.id);
  const raw = await invitationToken(org.id, bob.email);
  expect((await call('post', '/invitations/accept', wrong, { token: raw })).status).toBe(400);
  expect((await call('post', '/invitations/accept', bob, { token: raw })).status).toBe(200);
  expect((await call('post', '/invitations/accept', bob, { token: raw })).status).toBe(400);
  expect((await call('get', `/organizations/${org.id}`, bob)).status).toBe(200);
  for (let i = 0; i < 3; i++)
    expect(
      (
        await call('post', path, alice, {
          email: `pending-${randomUUID()}@example.test`,
          role: 'VIEWER',
        }).set('Idempotency-Key', randomUUID())
      ).status,
    ).toBe(201);
  expect(
    (
      await call('post', path, alice, {
        email: `overflow-${randomUUID()}@example.test`,
        role: 'MEMBER',
      }).set('Idempotency-Key', randomUUID())
    ).status,
  ).toBe(409);
});
it('allows structural access revocation on archived teams and unassigns tasks before membership deletion', async () => {
  const org = await createOrg(),
    bob = await actor();
  await member(org.id, bob);
  const team = await createTeam(org.id);
  expect(
    (
      await call('post', `/organizations/${org.id}/teams/${team.id}/members`, alice, {
        userId: bob.id,
      })
    ).status,
  ).toBe(201);
  const project = randomUUID(),
    task = randomUUID();
  await owner.query(
    "INSERT INTO projects(id,organization_id,team_id,title) VALUES($1,$2,$3,'Synthetic project')",
    [project, org.id, team.id],
  );
  const insertTask = (id: string, n: number) =>
    owner.query(
      "INSERT INTO tasks(id,organization_id,team_id,project_id,number,title,assignee_user_id,created_by_user_id) VALUES($1,$2,$3,$4,$5,'Assigned synthetic task',$6,$7)",
      [id, org.id, team.id, project, n, bob.id, alice.id],
    );
  await insertTask(task, 1);
  expect(
    (
      await call('post', `/organizations/${org.id}/teams/${team.id}/archive`, alice, {}).set(
        'If-Match',
        '"1"',
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await call('post', `/organizations/${org.id}/teams/${team.id}/members`, alice, {
        userId: bob.id,
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await call('patch', `/organizations/${org.id}/teams/${team.id}`, alice, {
        name: 'Blocked archived edit',
      }).set('If-Match', '"2"')
    ).status,
  ).toBe(409);
  expect(
    (await call('delete', `/organizations/${org.id}/teams/${team.id}/members/${bob.id}`, alice))
      .status,
  ).toBe(200);
  expect(
    (
      await owner.query<{ assignee_user_id: string | null; version: number }>(
        'SELECT assignee_user_id,version FROM tasks WHERE id=$1',
        [task],
      )
    ).rows[0],
  ).toEqual({ assignee_user_id: null, version: 2 });
  expect(
    (
      await call('post', `/organizations/${org.id}/teams/${team.id}/restore`, alice, {}).set(
        'If-Match',
        '"2"',
      )
    ).status,
  ).toBe(200);
  await call('post', `/organizations/${org.id}/teams/${team.id}/members`, alice, {
    userId: bob.id,
  });
  const second = randomUUID();
  await insertTask(second, 2);
  expect((await call('delete', `/organizations/${org.id}/members/${bob.id}`, alice)).status).toBe(
    200,
  );
  expect(
    (
      await owner.query<{ assignee_user_id: string | null; version: number }>(
        'SELECT assignee_user_id,version FROM tasks WHERE id=$1',
        [second],
      )
    ).rows[0],
  ).toEqual({ assignee_user_id: null, version: 2 });
  expect(
    (
      await owner.query<{ n: string }>(
        "SELECT count(*) AS n FROM audit_events WHERE organization_id=$1 AND action='task.unassigned'",
        [org.id],
      )
    ).rows[0]!.n,
  ).toBe('2');
});

it('exposes only organization directory metadata for teams to ordinary members, never foreign organizations', async () => {
  const org = await createOrg(),
    regular = await actor(),
    team = await createTeam(org.id);
  await member(org.id, regular, 'VIEWER');
  await call('post', `/organizations/${org.id}/teams/${team.id}/members`, alice, {
    userId: alice.id,
  });
  expect((await call('get', `/organizations/${org.id}/teams`, regular)).status).toBe(200);
  const roster = await call('get', `/organizations/${org.id}/teams/${team.id}/members`, regular);
  expect(roster.status).toBe(200);
  expect(roster.body).toEqual({ items: [{ userId: alice.id, displayName: 'Synthetic' }] });
  const foreign = await createOrg(await actor());
  expect(
    (await call('get', `/organizations/${foreign.id}/teams/${team.id}/members`, regular)).status,
  ).toBe(404);
});

async function lockOrganization(org: string) {
  const client = await owner.connect();
  await client.query('BEGIN');
  await client.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE', [org]);
  const pid = (await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
  let released = false;
  return {
    pid,
    release: async () => {
      if (released) return;
      released = true;
      try {
        await client.query('ROLLBACK');
      } finally {
        client.release();
      }
    },
  };
}
async function waitForTenantWaiters(pid: number, n: number) {
  const deadline = performance.now() + 1500;
  do {
    const result = await owner.query<{ n: number }>(
      `WITH RECURSIVE waiting(pid) AS (
   SELECT pid FROM pg_stat_activity WHERE $1::integer=ANY(pg_blocking_pids(pid))
   UNION SELECT a.pid FROM pg_stat_activity a JOIN waiting w ON w.pid=ANY(pg_blocking_pids(a.pid))
  ) SELECT count(*)::integer AS n FROM pg_stat_activity a JOIN waiting w USING(pid) WHERE a.usename='p9_tenant' AND a.wait_event_type='Lock'`,
      [pid],
    );
    if (result.rows[0]!.n >= n) return;
    await new Promise<void>((resolve) => setImmediate(resolve));
  } while (performance.now() < deadline);
  throw new Error(`Expected ${n} controlled tenant lock waiters`);
}
async function queued(
  org: string,
  first: () => PromiseLike<{ status: number }>,
  second: () => PromiseLike<{ status: number }>,
) {
  const blocker = await lockOrganization(org);
  const requests: Promise<number>[] = [];
  try {
    requests.push(Promise.resolve(first()).then((x) => x.status));
    await waitForTenantWaiters(blocker.pid, 1);
    requests.push(Promise.resolve(second()).then((x) => x.status));
    await waitForTenantWaiters(blocker.pid, 2);
    await blocker.release();
    return await Promise.all(requests);
  } finally {
    await blocker.release();
    await Promise.allSettled(requests);
  }
}
it('serializes competing active-team allocations at the last Free slot', async () => {
  const org = await createOrg();
  await createTeam(org.id);
  const create = (name: string) =>
    call('post', `/organizations/${org.id}/teams`, alice, { name }).set(
      'Idempotency-Key',
      randomUUID(),
    );
  expect(
    await queued(
      org.id,
      () => create('Contender one'),
      () => create('Contender two'),
    ),
  ).toEqual([201, 409]);
  expect(
    (
      await owner.query<{ n: number }>(
        'SELECT count(*)::integer AS n FROM teams WHERE organization_id=$1 AND archived_at IS NULL',
        [org.id],
      )
    ).rows[0]!.n,
  ).toBe(2);
});
it('reserves the final member seat exactly once under concurrent invitations', async () => {
  const org = await createOrg();
  for (let i = 0; i < 3; i++) await member(org.id, await actor());
  const invite = () =>
    call('post', `/organizations/${org.id}/invitations`, alice, {
      email: `last-seat-${randomUUID()}@example.test`,
      role: 'MEMBER',
    }).set('Idempotency-Key', randomUUID());
  expect(await queued(org.id, invite, invite)).toEqual([201, 409]);
  expect(
    (
      await owner.query<{ n: number }>(
        "SELECT count(*)::integer AS n FROM invitations WHERE organization_id=$1 AND status='PENDING'",
        [org.id],
      )
    ).rows[0]!.n,
  ).toBe(1);
});
it('rechecks membership after a lock wait and denies a revoked administrator creation', async () => {
  const org = await createOrg(),
    admin = await actor();
  await member(org.id, admin, 'ADMIN');
  expect(
    await queued(
      org.id,
      () => call('delete', `/organizations/${org.id}/members/${admin.id}`, alice),
      () =>
        call('post', `/organizations/${org.id}/teams`, admin, { name: 'Must not allocate' }).set(
          'Idempotency-Key',
          randomUUID(),
        ),
    ),
  ).toEqual([200, 404]);
  expect(
    (
      await owner.query<{ n: number }>(
        'SELECT count(*)::integer AS n FROM teams WHERE organization_id=$1',
        [org.id],
      )
    ).rows[0]!.n,
  ).toBe(0);
});
it('serializes ownership transfers and rejects authority lost while waiting', async () => {
  const org = await createOrg(),
    first = await actor(),
    second = await actor();
  await member(org.id, first);
  await member(org.id, second);
  const transfer = (id: string) =>
    call('post', `/organizations/${org.id}/ownership-transfer`, alice, { userId: id }).set(
      'If-Match',
      '"1"',
    );
  expect(
    await queued(
      org.id,
      () => transfer(first.id),
      () => transfer(second.id),
    ),
  ).toEqual([200, 403]);
  const state = await owner.query<{ owner_user_id: string; version: number }>(
    'SELECT owner_user_id,version FROM organizations WHERE id=$1',
    [org.id],
  );
  expect(state.rows[0]).toEqual({ owner_user_id: first.id, version: 2 });
});
it('rechecks invitation state after competing acceptance and revocation lock waits', async () => {
  for (const acceptFirst of [false, true]) {
    const org = await createOrg(),
      bob = await actor();
    const invitation = await call('post', `/organizations/${org.id}/invitations`, alice, {
      email: bob.email,
      role: 'VIEWER',
    }).set('Idempotency-Key', randomUUID());
    expect(invitation.status).toBe(201);
    const raw = await invitationToken(org.id, bob.email);
    const accept = () => call('post', '/invitations/accept', bob, { token: raw });
    const revoke = () =>
      call('delete', `/organizations/${org.id}/invitations/${invitation.body.id}`, alice);
    expect(
      await queued(org.id, acceptFirst ? accept : revoke, acceptFirst ? revoke : accept),
    ).toEqual(acceptFirst ? [200, 409] : [200, 400]);
    expect(
      (
        await owner.query<{ n: number }>(
          'SELECT count(*)::integer AS n FROM memberships WHERE organization_id=$1 AND user_id=$2',
          [org.id, bob.id],
        )
      ).rows[0]!.n,
    ).toBe(acceptFirst ? 1 : 0);
  }
});
it('allows only one concurrent acceptance of the same invitation token', async () => {
  const org = await createOrg(),
    bob = await actor();
  await call('post', `/organizations/${org.id}/invitations`, alice, {
    email: bob.email,
    role: 'MEMBER',
  }).set('Idempotency-Key', randomUUID());
  const raw = await invitationToken(org.id, bob.email);
  const accept = () => call('post', '/invitations/accept', bob, { token: raw });
  expect(await queued(org.id, accept, accept)).toEqual([200, 400]);
  expect(
    (
      await owner.query<{ n: number }>(
        'SELECT count(*)::integer AS n FROM memberships WHERE organization_id=$1 AND user_id=$2',
        [org.id, bob.id],
      )
    ).rows[0]!.n,
  ).toBe(1);
});
it('rejects an invitation that expires while acceptance waits for its organization lock', async () => {
  const org = await createOrg(),
    bob = await actor();
  const invitation = await call('post', `/organizations/${org.id}/invitations`, alice, {
    email: bob.email,
    role: 'MEMBER',
  }).set('Idempotency-Key', randomUUID());
  expect(invitation.status).toBe(201);
  const raw = await invitationToken(org.id, bob.email);
  const blocker = await lockOrganization(org.id);
  const acceptance = Promise.resolve(call('post', '/invitations/accept', bob, { token: raw }));
  try {
    await waitForTenantWaiters(blocker.pid, 1);
    // Controlled clock boundary: expire the row while the request is observed
    // waiting, then commit before releasing the parent lock. No timed sleep.
    await owner.query(
      "UPDATE invitations SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
      [invitation.body.id],
    );
    await blocker.release();
    expect((await acceptance).status).toBe(400);
    expect(
      (
        await owner.query('SELECT 1 FROM memberships WHERE organization_id=$1 AND user_id=$2', [
          org.id,
          bob.id,
        ])
      ).rowCount,
    ).toBe(0);
    expect(
      (
        await owner.query(
          "SELECT 1 FROM audit_events WHERE organization_id=$1 AND action='invitation.accepted'",
          [org.id],
        )
      ).rowCount,
    ).toBe(0);
    expect(
      (await owner.query('SELECT status FROM invitations WHERE id=$1', [invitation.body.id]))
        .rows[0].status,
    ).toBe('PENDING');
  } finally {
    await blocker.release();
    await Promise.allSettled([acceptance]);
  }
});
it('rechecks rights before cached creation replay and rejects expired or admin-controlled invitations', async () => {
  const org = await createOrg(),
    admin = await actor(),
    bob = await actor();
  await member(org.id, admin, 'ADMIN');
  const key = randomUUID();
  await createTeam(org.id, 'Admin-created', admin, key);
  expect(
    (
      await call('post', `/organizations/${org.id}/invitations`, admin, {
        email: bob.email,
        role: 'ADMIN',
      }).set('Idempotency-Key', randomUUID())
    ).status,
  ).toBe(403);
  await owner.query(
    "UPDATE memberships SET role='MEMBER',version=version+1 WHERE organization_id=$1 AND user_id=$2",
    [org.id, admin.id],
  );
  expect(
    (
      await call('post', `/organizations/${org.id}/teams`, admin, { name: 'Admin-created' }).set(
        'Idempotency-Key',
        key,
      )
    ).status,
  ).toBe(403);
  const invited = await call('post', `/organizations/${org.id}/invitations`, alice, {
    email: bob.email,
    role: 'MEMBER',
  }).set('Idempotency-Key', randomUUID());
  expect(invited.status).toBe(201);
  const raw = await invitationToken(org.id, bob.email);
  await owner.query("UPDATE invitations SET expires_at=now()-interval '1 second' WHERE id=$1", [
    invited.body.id,
  ]);
  expect((await call('post', '/invitations/accept', bob, { token: raw })).status).toBe(400);
});
it('keeps global identities and creation keys private while scoped directory helpers enforce context and projection', async () => {
  const org = await createOrg(),
    regular = await actor();
  await member(org.id, regular);
  const runtime = new Pool({ connectionString: process.env.TENANT_DATABASE_URL, max: 1 });
  const client = await runtime.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      "SELECT set_config('app.user_id',$1,true),set_config('app.organization_id',$2,true)",
      [regular.id, org.id],
    );
    const own = await client.query<{ email: string | null }>(
      'SELECT email FROM public.organization_directory($1)',
      [org.id],
    );
    expect(own.rows.length).toBe(2);
    expect(own.rows.every((x) => x.email === null)).toBe(true);
    expect(
      (await client.query('SELECT * FROM public.organization_directory($1)', [randomUUID()]))
        .rowCount,
    ).toBe(0);
    await client.query('ROLLBACK');
    const grants = await client.query<{ keys: boolean; users: boolean; sessions: boolean }>(
      "SELECT has_table_privilege(current_user,'organization_creation_keys','SELECT') AS keys,has_column_privilege(current_user,'users','email','SELECT') AS users,has_table_privilege(current_user,'sessions','SELECT') AS sessions",
    );
    expect(grants.rows[0]).toEqual({ keys: false, users: false, sessions: false });
    const helpers = await client.query<{
      safe: boolean;
    }>(`SELECT bool_and(p.prosecdef AND NOT r.rolcanlogin AND NOT r.rolsuper AND r.rolbypassrls
   AND p.proconfig=ARRAY['search_path=pg_catalog']::text[]
   AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')) AS safe
   FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner WHERE p.oid IN (
    'public.organization_directory(uuid)'::regprocedure,'public.create_organization_once(text,text,text,text)'::regprocedure,'public.accept_invitation(text)'::regprocedure)`);
    expect(helpers.rows[0]!.safe).toBe(true);
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await runtime.end();
  }
});
it('keeps team relations idempotent and rejects cross-organization team IDs and read-only writes', async () => {
  const org = await createOrg(),
    otherOrg = await createOrg(),
    viewer = await actor();
  await member(org.id, viewer, 'VIEWER');
  const team = await createTeam(org.id);
  const path = `/organizations/${org.id}/teams/${team.id}/members`;
  expect((await call('post', path, alice, { userId: viewer.id })).status).toBe(201);
  expect((await call('post', path, alice, { userId: viewer.id })).status).toBe(201);
  expect((await call('get', path, viewer)).body.items.length).toBe(1);
  expect(
    (
      await call('post', `/organizations/${org.id}/teams`, viewer, { name: 'Forbidden' }).set(
        'Idempotency-Key',
        randomUUID(),
      )
    ).status,
  ).toBe(403);
  expect((await call('get', `/organizations/${otherOrg.id}/teams/${team.id}`, alice)).status).toBe(
    404,
  );
  expect((await call('get', `/organizations/${org.id}/invitations`, viewer)).status).toBe(403);
  expect(
    (await call('delete', `/organizations/${org.id}/members/${viewer.id}`, viewer)).status,
  ).toBe(200);
});
