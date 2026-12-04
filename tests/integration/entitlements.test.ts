import 'dotenv/config';
import { randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { createApi } from '../../apps/api/src/app';
import { digest } from '../../apps/api/src/identity/security';
import { SIMULATION_PRO_PRICE } from '../../apps/api/src/entitlements/policy';

const database = new Pool({ connectionString: process.env.MIGRATOR_DATABASE_URL });
let app: INestApplication;
const users: string[] = [],
  organizations: string[] = [];
type Actor = { id: string; email: string; cookie: string; csrf: string };
let owner: Actor;
async function actor(): Promise<Actor> {
  const id = randomUUID(),
    email = `entitlement-${id}@example.test`,
    token = randomBytes(32).toString('base64url'),
    csrf = randomBytes(32).toString('base64url');
  users.push(id);
  await database.query(
    "INSERT INTO users(id,email,display_name,password_hash,verified_at) VALUES($1,$2,'Synthetic quota actor','not-login',now())",
    [id, email],
  );
  await database.query(
    "INSERT INTO sessions(token_hash,user_id,credential_version,csrf_token,idle_expires_at,absolute_expires_at) VALUES($1,$2,1,$3,now()+interval '24 hours',now()+interval '7 days')",
    [digest(token), id, csrf],
  );
  return { id, email, cookie: `__Host-session=${token}`, csrf };
}
function call(method: 'get' | 'post' | 'patch', path: string, body?: unknown, who = owner) {
  const pending = request(app.getHttpServer())
    [method](`/api/v1${path}`)
    .set('X-BFF-Token', process.env.BFF_TOKEN!)
    .set('Cookie', who.cookie);
  if (method !== 'get')
    pending.set('Origin', process.env.PUBLIC_ORIGIN!).set('X-CSRF-Token', who.csrf);
  return body === undefined ? pending : pending.send(body);
}
async function org() {
  const response = await call('post', '/organizations', {
    name: 'Synthetic entitlement scope',
    slug: `quota-${randomUUID()}`,
  }).set('Idempotency-Key', randomUUID());
  expect(response.status).toBe(201);
  organizations.push(response.body.id as string);
  return response.body.id as string;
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
    await c.query(
      'UPDATE billing_accounts SET checkout_operation_id=NULL WHERE organization_id=ANY($1::uuid[])',
      [organizations],
    );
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
  } catch (error) {
    await c.query('ROLLBACK');
    throw error;
  } finally {
    c.release();
    await database.end();
  }
});
it('refuses a new team when a known-customer projection is stale even below the Free quota', async () => {
  const id = await org();
  await database.query(
    "UPDATE billing_accounts SET customer_id=$2,last_synced_at=clock_timestamp()-interval '25 hours' WHERE organization_id=$1",
    [id, `cus_sim_${randomUUID().replaceAll('-', '')}`],
  );
  const response = await call('post', `/organizations/${id}/teams`, {
    name: 'Must remain unallocated',
  }).set('Idempotency-Key', randomUUID());
  expect(response.status).toBe(409);
  expect(response.body.code).toBe('BILLING_STALE');
  expect(
    (await database.query('SELECT 1 FROM teams WHERE organization_id=$1', [id])).rowCount,
  ).toBe(0);
});

async function paid(id: string) {
  await database.query(
    "UPDATE billing_accounts SET customer_id=$2,price_id=$3,status='active',plan='PRO',last_synced_at=clock_timestamp() WHERE organization_id=$1",
    [id, `cus_sim_${randomUUID().replaceAll('-', '')}`, SIMULATION_PRO_PRICE],
  );
}
async function createTeam(id: string, name: string, key = randomUUID()) {
  const res = await call('post', `/organizations/${id}/teams`, { name }).set(
    'Idempotency-Key',
    key,
  );
  expect(res.status).toBe(201);
  return { id: res.body.id as string, key, name };
}
async function createProject(id: string, teamId: string, title: string, key = randomUUID()) {
  const res = await call('post', `/organizations/${id}/projects`, { teamId, title }).set(
    'Idempotency-Key',
    key,
  );
  expect(res.status).toBe(201);
  return { id: res.body.id as string, key, title };
}
async function pendingInvitation(id: string, who: Actor) {
  const token = randomBytes(32).toString('base64url'),
    invitation = randomUUID();
  await database.query(
    "INSERT INTO invitations(id,organization_id,email,role,token_hash,expires_at,inviter_id) VALUES($1,$2,$3,'MEMBER',$4,clock_timestamp()+interval '7 days',$5)",
    [invitation, id, who.email, digest(token), owner.id],
  );
  return { token, id: invitation };
}
it('admits a sixth member on current Pro after invitation consumption in the same transaction', async () => {
  const id = await org();
  await paid(id);
  for (let i = 0; i < 4; i++) {
    const member = await actor();
    await database.query(
      "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'MEMBER')",
      [id, member.id],
    );
  }
  const bob = await actor(),
    invite = await pendingInvitation(id, bob);
  const accepted = await call('post', '/invitations/accept', { token: invite.token }, bob);
  expect(accepted.status).toBe(200);
  expect(
    (
      await database.query(
        'SELECT count(*)::integer AS n FROM memberships WHERE organization_id=$1',
        [id],
      )
    ).rows[0].n,
  ).toBe(6);
  expect(
    (await database.query('SELECT status FROM invitations WHERE id=$1', [invite.id])).rows[0]
      .status,
  ).toBe('ACCEPTED');
});
it('checks stale projection on every growth path and rolls back an invitation without stopping existing task work', async () => {
  const id = await org(),
    team = await createTeam(id, 'Existing active'),
    archivedTeam = await createTeam(id, 'Existing archived');
  const work = await createProject(id, team.id, 'Existing work'),
    archivedProject = await createProject(id, team.id, 'Archived work');
  expect(
    (
      await call('post', `/organizations/${id}/teams/${archivedTeam.id}/archive`, {}).set(
        'If-Match',
        '"1"',
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await call('post', `/organizations/${id}/projects/${archivedProject.id}/archive`, {}).set(
        'If-Match',
        '"1"',
      )
    ).status,
  ).toBe(200);
  const bob = await actor(),
    invite = await pendingInvitation(id, bob);
  await database.query(
    "UPDATE billing_accounts SET customer_id=$2,last_synced_at=clock_timestamp()-interval '25 hours' WHERE organization_id=$1",
    [id, `cus_sim_${randomUUID().replaceAll('-', '')}`],
  );
  const paths = [
    () =>
      call('post', `/organizations/${id}/teams`, { name: 'Denied team' }).set(
        'Idempotency-Key',
        randomUUID(),
      ),
    () =>
      call('post', `/organizations/${id}/teams/${archivedTeam.id}/restore`, {}).set(
        'If-Match',
        '"2"',
      ),
    () =>
      call('post', `/organizations/${id}/projects`, {
        teamId: team.id,
        title: 'Denied project',
      }).set('Idempotency-Key', randomUUID()),
    () =>
      call('post', `/organizations/${id}/projects/${archivedProject.id}/restore`, {}).set(
        'If-Match',
        '"2"',
      ),
    () =>
      call('post', `/organizations/${id}/invitations`, {
        email: `blocked-${randomUUID()}@example.test`,
        role: 'MEMBER',
      }).set('Idempotency-Key', randomUUID()),
    () => call('post', '/invitations/accept', { token: invite.token }, bob),
  ];
  for (const action of paths) {
    const res = await action();
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('BILLING_STALE');
  }
  expect(
    (
      await database.query('SELECT 1 FROM memberships WHERE organization_id=$1 AND user_id=$2', [
        id,
        bob.id,
      ])
    ).rowCount,
  ).toBe(0);
  expect(
    (await database.query('SELECT status FROM invitations WHERE id=$1', [invite.id])).rows[0]
      .status,
  ).toBe('PENDING');
  expect(
    (
      await database.query(
        "SELECT 1 FROM audit_events WHERE organization_id=$1 AND action='invitation.accepted'",
        [id],
      )
    ).rowCount,
  ).toBe(0);
  const task = await call('post', `/organizations/${id}/projects/${work.id}/tasks`, {
    title: 'Existing work continues',
  }).set('Idempotency-Key', randomUUID());
  expect(task.status).toBe(201);
  expect(
    (
      await call('post', `/organizations/${id}/tasks/${task.body.id}/comments`, {
        body: 'Still available',
      }).set('Idempotency-Key', randomUUID())
    ).status,
  ).toBe(201);
});
it('preserves over-quota work and successful replay after downgrade while denying new growth and restores', async () => {
  const id = await org();
  await paid(id);
  const teams = await Promise.all(['One', 'Two', 'Three'].map((name) => createTeam(id, name)));
  const projects = [];
  for (let i = 0; i < 4; i++)
    projects.push(await createProject(id, teams[0]!.id, `Pro project ${i}`));
  await database.query(
    "UPDATE billing_accounts SET status='canceled',plan='FREE',last_synced_at=clock_timestamp() WHERE organization_id=$1",
    [id],
  );
  expect(
    (
      await call('post', `/organizations/${id}/teams`, { name: 'Over Free' }).set(
        'Idempotency-Key',
        randomUUID(),
      )
    ).body.code,
  ).toBe('TEAM_QUOTA');
  expect(
    (
      await call('post', `/organizations/${id}/projects`, {
        teamId: teams[0]!.id,
        title: 'Over Free',
      }).set('Idempotency-Key', randomUUID())
    ).body.code,
  ).toBe('PROJECT_QUOTA');
  const replay = await call('post', `/organizations/${id}/teams`, { name: teams[0]!.name }).set(
    'Idempotency-Key',
    teams[0]!.key,
  );
  expect(replay.status).toBe(201);
  expect(replay.body.id).toBe(teams[0]!.id);
  expect(
    (
      await call('patch', `/organizations/${id}/projects/${projects[0]!.id}`, {
        description: 'Preserved and editable',
      }).set('If-Match', '"1"')
    ).status,
  ).toBe(200);
  expect(
    (
      await call('post', `/organizations/${id}/teams/${teams[2]!.id}/archive`, {}).set(
        'If-Match',
        '"1"',
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await call('post', `/organizations/${id}/teams/${teams[2]!.id}/restore`, {}).set(
        'If-Match',
        '"2"',
      )
    ).body.code,
  ).toBe('TEAM_QUOTA');
  expect(
    (
      await call('post', `/organizations/${id}/projects/${projects[3]!.id}/archive`, {}).set(
        'If-Match',
        '"1"',
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await call('post', `/organizations/${id}/projects/${projects[3]!.id}/restore`, {}).set(
        'If-Match',
        '"2"',
      )
    ).body.code,
  ).toBe('PROJECT_QUOTA');
  await database.query(
    "UPDATE billing_accounts SET last_synced_at=clock_timestamp()-interval '25 hours' WHERE organization_id=$1",
    [id],
  );
  const staleReplay = await call('post', `/organizations/${id}/projects`, {
    teamId: teams[0]!.id,
    title: projects[0]!.title,
  }).set('Idempotency-Key', projects[0]!.key);
  expect(staleReplay.status).toBe(201);
  expect(staleReplay.body.id).toBe(projects[0]!.id);
  expect(
    (
      await database.query('SELECT count(*)::integer AS n FROM projects WHERE organization_id=$1', [
        id,
      ])
    ).rows[0].n,
  ).toBe(4);
});
it('rechecks projection downgrade after a controlled organization lock wait before allocating', async () => {
  const id = await org();
  await paid(id);
  await createTeam(id, 'First');
  await createTeam(id, 'Second');
  const blocker = await database.connect();
  let action: Promise<request.Response> | undefined;
  try {
    await blocker.query('BEGIN');
    await blocker.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE', [id]);
    const pid = (await blocker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid as number;
    await blocker.query(
      "UPDATE billing_accounts SET status='canceled',plan='FREE' WHERE organization_id=$1",
      [id],
    );
    action = Promise.resolve(
      call('post', `/organizations/${id}/teams`, { name: 'Must see committed downgrade' }).set(
        'Idempotency-Key',
        randomUUID(),
      ),
    );
    const deadline = performance.now() + 1500;
    let waiting = false;
    do {
      const result = await database.query(
        "SELECT 1 FROM pg_stat_activity WHERE usename='p9_tenant' AND wait_event_type='Lock' AND $1::integer=ANY(pg_blocking_pids(pid))",
        [pid],
      );
      if (result.rowCount) {
        waiting = true;
        break;
      }
      await new Promise<void>((resolve) => setImmediate(resolve));
    } while (performance.now() < deadline);
    expect(waiting, 'The allocation must actually wait on the controlled Org lock').toBe(true);
    await blocker.query('COMMIT');
    const res = await action;
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('TEAM_QUOTA');
    expect(
      (
        await database.query('SELECT count(*)::integer AS n FROM teams WHERE organization_id=$1', [
          id,
        ])
      ).rows[0].n,
    ).toBe(2);
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
    if (action) await Promise.allSettled([action]);
  }
});
