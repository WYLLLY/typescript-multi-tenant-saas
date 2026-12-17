import 'dotenv/config';
import { randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { createApi } from '../../apps/api/src/app';
import { digest } from '../../apps/api/src/identity/security';
import { BillingWorker } from '../../apps/worker/src/billing-worker';
import { LocalSimulationProvider } from '../../apps/api/src/billing/provider-repository';
import { signSyntheticEvent } from '../../apps/api/src/billing/webhook';
import { SIMULATION_ACCOUNT, type SyntheticEvent } from '../../apps/api/src/billing/types';
import { replayBilling } from '../../scripts/replay-billing';
import { BillingService } from '../../apps/api/src/billing/service';

const database = new Pool({ connectionString: process.env.MIGRATOR_DATABASE_URL });
const user = randomUUID(),
  token = randomBytes(32).toString('base64url'),
  csrf = randomBytes(32).toString('base64url');
let app: INestApplication, org: string, worker: BillingWorker, provider: LocalSimulationProvider;
const orgs: string[] = [];
const extraUsers: string[] = [];
const eventIds: string[] = [];
function barrier() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => (release = resolve));
  return { promise, release };
}
async function waitForLock(blocker: number, role: string) {
  const deadline = performance.now() + 1500;
  do {
    const r = await database.query(
      "SELECT 1 FROM pg_stat_activity WHERE usename=$2 AND wait_event_type='Lock' AND $1::integer=ANY(pg_blocking_pids(pid))",
      [blocker, role],
    );
    if (r.rowCount) return;
    await new Promise<void>((resolve) => setImmediate(resolve));
  } while (performance.now() < deadline);
  throw new Error(`Expected observed ${role} lock wait`);
}
async function due(id: string) {
  await database.query(
    "UPDATE outbox_jobs SET available_at=clock_timestamp() WHERE organization_id=$1 AND kind='BILLING_SYNC' AND state='PENDING'",
    [id],
  );
}
async function activate(id: string) {
  const created = await call('post', `/organizations/${id}/billing/checkout-sessions`, {});
  expect(created.status).toBe(202);
  await drain();
  expect(
    (
      await call('post', `/organizations/${id}/billing/simulation-events`, {
        operationId: created.body.operationId,
        scenario: 'CHECKOUT_SUCCESS',
      })
    ).status,
  ).toBe(202);
  await drain();
  return created.body.operationId as string;
}
async function event(customer: string) {
  const e: SyntheticEvent = {
    id: `evt_sim_${randomUUID().replaceAll('-', '')}`,
    object: 'event',
    account: SIMULATION_ACCOUNT,
    livemode: false,
    created: Math.floor(Date.now() / 1000),
    type: 'customer.subscription.updated',
    data: { object: { customer, id: 'sub_sim_historical', object: 'subscription' } },
  };
  eventIds.push(e.id);
  const signed = signSyntheticEvent(e, process.env.SIMULATION_WEBHOOK_SECRET!);
  expect(
    (
      await request(app.getHttpServer())
        .post('/webhooks/stripe')
        .set('Content-Type', 'application/json')
        .set('Stripe-Signature', signed.signature)
        .send(signed.raw.toString())
    ).status,
  ).toBe(200);
  return e.id;
}
async function actor(id: string, role: 'ADMIN' | 'MEMBER' | 'VIEWER') {
  const member = randomUUID(),
    memberToken = randomBytes(32).toString('base64url'),
    memberCsrf = randomBytes(32).toString('base64url');
  extraUsers.push(member);
  await database.query(
    "INSERT INTO users(id,email,display_name,password_hash,verified_at) VALUES($1,$2,'Synthetic billing member','not-login',now())",
    [member, `billing-${member}@example.test`],
  );
  await database.query(
    "INSERT INTO sessions(token_hash,user_id,credential_version,csrf_token,reauthenticated_at,idle_expires_at,absolute_expires_at) VALUES($1,$2,1,$3,now(),now()+interval '24 hours',now()+interval '7 days')",
    [digest(memberToken), member, memberCsrf],
  );
  await database.query('INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,$3)', [
    id,
    member,
    role,
  ]);
  return {
    id: member,
    call: (method: 'get' | 'post', path: string, body?: unknown) => {
      const r = request(app.getHttpServer())
        [method](`/api/v1${path}`)
        .set('X-BFF-Token', process.env.BFF_TOKEN!)
        .set('Cookie', `__Host-session=${memberToken}`);
      if (method === 'post')
        r.set('Origin', process.env.PUBLIC_ORIGIN!)
          .set('X-CSRF-Token', memberCsrf)
          .set('Idempotency-Key', randomUUID());
      return body === undefined ? r : r.send(body);
    },
  };
}
function call(method: 'get' | 'post', path: string, body?: unknown, key = randomUUID()) {
  const req = request(app.getHttpServer())
    [method](`/api/v1${path}`)
    .set('X-BFF-Token', process.env.BFF_TOKEN!)
    .set('Cookie', `__Host-session=${token}`);
  if (method === 'post')
    req
      .set('Origin', process.env.PUBLIC_ORIGIN!)
      .set('X-CSRF-Token', csrf)
      .set('Idempotency-Key', key);
  return body === undefined ? req : req.send(body);
}
async function newOrg() {
  const c = await database.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.user_id',$1,true)", [user]);
    const id = (
      await c.query<{ id: string }>(
        "SELECT public.create_organization('Synthetic billing',$1) AS id",
        [`billing-${randomUUID()}`],
      )
    ).rows[0]!.id;
    await c.query('COMMIT');
    orgs.push(id);
    return id;
  } finally {
    c.release();
  }
}
async function drain(max = 15) {
  for (let i = 0; i < max; i++) {
    const result = await worker.runOnce();
    if (!result.claimed) return;
  }
  throw new Error('Synthetic billing queue did not become idle');
}
beforeAll(async () => {
  await database.query(
    "INSERT INTO users(id,email,display_name,password_hash,verified_at) VALUES($1,$2,'Synthetic billing owner','not-login',now())",
    [user, `billing-${user}@example.test`],
  );
  await database.query(
    "INSERT INTO sessions(token_hash,user_id,credential_version,csrf_token,reauthenticated_at,idle_expires_at,absolute_expires_at) VALUES($1,$2,1,$3,now(),now()+interval '24 hours',now()+interval '7 days')",
    [digest(token), user, csrf],
  );
  const c = await database.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.user_id',$1,true)", [user]);
    org = (
      await c.query<{ id: string }>(
        "SELECT public.create_organization('Synthetic billing',$1) AS id",
        [`billing-${randomUUID()}`],
      )
    ).rows[0]!.id;
    orgs.push(org);
    await c.query('COMMIT');
  } finally {
    c.release();
  }
  app = await createApi();
  await app.init();
  provider = new LocalSimulationProvider(process.env.SIMULATOR_DATABASE_URL!);
  worker = new BillingWorker(
    process.env.QUEUE_DATABASE_URL!,
    process.env.BILLING_DATABASE_URL!,
    provider,
  );
});
afterAll(async () => {
  await app?.close();
  await worker?.close();
  const c = await database.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET CONSTRAINTS ALL DEFERRED');
    await c.query(
      "DELETE FROM billing_sim_requests WHERE key IN(SELECT r.key FROM billing_sim_requests r JOIN billing_sim_sessions s ON r.key LIKE 'action:'||s.operation_id::text||':%' JOIN billing_sim_customers c ON c.id=s.customer_id WHERE c.request_key=ANY($1::text[]))",
      [orgs.map((id) => `organization:${id}`)],
    );
    await c.query(
      'DELETE FROM billing_sim_subscriptions WHERE customer_id IN(SELECT id FROM billing_sim_customers WHERE request_key=ANY($1::text[]))',
      [orgs.map((id) => `organization:${id}`)],
    );
    await c.query(
      'DELETE FROM billing_sim_sessions WHERE customer_id IN(SELECT id FROM billing_sim_customers WHERE request_key=ANY($1::text[]))',
      [orgs.map((id) => `organization:${id}`)],
    );
    await c.query('DELETE FROM billing_sim_customers WHERE request_key=ANY($1::text[])', [
      orgs.map((id) => `organization:${id}`),
    ]);
    await c.query('DELETE FROM webhook_inbox WHERE event_id=ANY($1::text[])', [eventIds]);
    for (const table of [
      'outbox_jobs',
      'webhook_inbox',
      'billing_operations',
      'billing_accounts',
      'audit_events',
      'memberships',
    ])
      await c.query(`DELETE FROM ${table} WHERE organization_id=ANY($1::uuid[])`, [orgs]);
    await c.query('DELETE FROM organizations WHERE id=ANY($1::uuid[])', [orgs]);
    await c.query('DELETE FROM sessions WHERE user_id=ANY($1::uuid[])', [[user, ...extraUsers]]);
    await c.query('DELETE FROM users WHERE id=ANY($1::uuid[])', [[user, ...extraUsers]]);
    await c.query('COMMIT');
  } finally {
    c.release();
    await database.end();
  }
});
it('keeps intent pending until durable worker/provider/inbox projection confirms Pro and cancellation preserves work', async () => {
  const id = await newOrg();
  const started = await call('post', `/organizations/${id}/billing/checkout-sessions`, {});
  expect(started.status).toBe(202);
  expect(started.body.state).toBe('PENDING');
  expect((await call('get', `/organizations/${id}/billing`)).body.plan).toBe('FREE');
  await drain();
  const operation = await call(
    'get',
    `/organizations/${id}/billing/operations/${started.body.operationId}`,
  );
  expect(operation.status).toBe(200);
  expect(operation.body.state).toBe('OPEN');
  expect(new URL(operation.body.url).origin).toBe(process.env.PUBLIC_ORIGIN);
  expect((await call('get', `/organizations/${id}/billing`)).body.plan).toBe('FREE');
  const confirm = await call('post', `/organizations/${id}/billing/simulation-events`, {
    operationId: started.body.operationId,
    scenario: 'CHECKOUT_SUCCESS',
  });
  expect(confirm.status).toBe(202);
  expect((await call('get', `/organizations/${id}/billing`)).body.plan).toBe('FREE');
  await drain();
  const pro = (await call('get', `/organizations/${id}/billing`)).body;
  expect(pro.plan).toBe('PRO');
  expect(pro.limits.members).toBe(50);
  expect(pro.operationId).toBe(started.body.operationId);
  expect(
    (await call('post', `/organizations/${id}/billing/checkout-sessions`, {})).body.operationId,
  ).toBe(started.body.operationId);
  const portal = await call('post', `/organizations/${id}/billing/portal-sessions`, {});
  expect(portal.status).toBe(202);
  await drain();
  const cancel = await call('post', `/organizations/${id}/billing/simulation-events`, {
    operationId: portal.body.operationId,
    scenario: 'CANCEL_NOW',
  });
  expect(cancel.status).toBe(202);
  await drain();
  const free = (await call('get', `/organizations/${id}/billing`)).body;
  expect(free.plan).toBe('FREE');
  expect(free.operationId).toBeNull();
  expect(
    (
      await database.query(
        "SELECT count(*)::int AS n FROM billing_sim_subscriptions WHERE status='canceled'",
      )
    ).rows[0].n,
  ).toBeGreaterThan(0);
});
it('recovers provider-success/local-persistence failure without another checkout allocation or expired-key blind retry', async () => {
  const id = await newOrg(),
    created = await call('post', `/organizations/${id}/billing/checkout-sessions`, {});
  worker.beforeSessionPersist = async () => {
    throw new Error('Synthetic local commit failure');
  };
  expect((await worker.runOnce()).outcome).toBe('UNKNOWN');
  worker.beforeSessionPersist = undefined;
  const pending = (
    await call('get', `/organizations/${id}/billing/operations/${created.body.operationId}`)
  ).body;
  expect(pending.state).toBe('UNKNOWN');
  expect((await call('get', `/organizations/${id}/billing`)).body.operationId).toBe(
    created.body.operationId,
  );
  await database.query(
    "UPDATE billing_operations SET created_at=clock_timestamp()-interval '25 hours' WHERE id=$1",
    [created.body.operationId],
  );
  await database.query(
    "UPDATE outbox_jobs SET available_at=clock_timestamp() WHERE organization_id=$1 AND state='PENDING'",
    [id],
  );
  await drain();
  expect(
    (await call('get', `/organizations/${id}/billing/operations/${created.body.operationId}`)).body
      .state,
  ).toBe('OPEN');
  expect(
    (
      await database.query(
        'SELECT count(*)::int AS n FROM billing_sim_sessions WHERE operation_id=$1',
        [created.body.operationId],
      )
    ).rows[0].n,
  ).toBe(1);
});
it('verifies raw signatures, rejects live/malformed payloads and durably deduplicates events', async () => {
  const id = await newOrg(),
    created = await call('post', `/organizations/${id}/billing/checkout-sessions`, {});
  await drain();
  const account = (
    await database.query<{ customer_id: string }>(
      'SELECT customer_id FROM billing_accounts WHERE organization_id=$1',
      [id],
    )
  ).rows[0]!;
  const event: SyntheticEvent = {
    id: `evt_sim_${randomUUID().replaceAll('-', '')}`,
    object: 'event',
    account: SIMULATION_ACCOUNT,
    livemode: false,
    created: Math.floor(Date.now() / 1000),
    type: 'customer.subscription.updated',
    data: {
      object: { customer: account.customer_id, id: 'sub_sim_unknown', object: 'subscription' },
    },
  };
  const signed = signSyntheticEvent(event, process.env.SIMULATION_WEBHOOK_SECRET!);
  const send = (raw: Buffer, sig: string) =>
    request(app.getHttpServer())
      .post('/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', sig)
      .send(raw.toString());
  expect((await send(signed.raw, 'invalid')).status).toBe(400);
  expect((await send(signed.raw, signed.signature)).status).toBe(200);
  expect((await send(signed.raw, signed.signature)).status).toBe(200);
  expect(
    (
      await database.query('SELECT count(*)::int AS n FROM webhook_inbox WHERE event_id=$1', [
        event.id,
      ])
    ).rows[0].n,
  ).toBe(1);
  await drain();
  const audits = (
    await database.query(
      "SELECT count(*)::int AS n FROM audit_events WHERE organization_id=$1 AND action='billing.updated'",
      [id],
    )
  ).rows[0].n;
  expect((await send(signed.raw, signed.signature)).status).toBe(200);
  await drain();
  expect(
    (
      await database.query(
        "SELECT count(*)::int AS n FROM audit_events WHERE organization_id=$1 AND action='billing.updated'",
        [id],
      )
    ).rows[0].n,
  ).toBe(audits);
  expect(created.body.operationId).toBeTruthy();
});
it('invalidates an old canonical lease when a newer dirty generation arrives and never loses the current sync', async () => {
  const id = await newOrg(),
    created = await call('post', `/organizations/${id}/billing/checkout-sessions`, {});
  await drain();
  expect(
    (
      await call('post', `/organizations/${id}/billing/simulation-events`, {
        operationId: created.body.operationId,
        scenario: 'CHECKOUT_SUCCESS',
      })
    ).status,
  ).toBe(202);
  expect((await worker.runOnce()).outcome).toBe('DIRTY');
  let arrived!: () => void, release!: () => void;
  const paused = new Promise<void>((r) => (arrived = r)),
    gate = new Promise<void>((r) => (release = r));
  worker.afterSnapshotFetch = async () => {
    arrived();
    await gate;
  };
  const older = worker.runOnce();
  const second = new BillingWorker(
    process.env.QUEUE_DATABASE_URL!,
    process.env.BILLING_DATABASE_URL!,
    provider,
  );
  try {
    await paused;
    expect(
      (
        await call('post', `/organizations/${id}/billing/simulation-events`, {
          operationId: created.body.operationId,
          scenario: 'PAYMENT_FAILED',
        })
      ).status,
    ).toBe(202);
    expect((await second.runOnce()).outcome).toBe('DIRTY');
    expect((await second.runOnce()).outcome).toBe('SYNCED');
    expect(
      (await database.query('SELECT status FROM billing_accounts WHERE organization_id=$1', [id]))
        .rows[0].status,
    ).toBe('past_due');
    release();
    expect((await older).outcome).toBe('STALE');
    expect(
      (await database.query('SELECT status FROM billing_accounts WHERE organization_id=$1', [id]))
        .rows[0].status,
    ).toBe('past_due');
    expect(
      (
        await database.query(
          "SELECT count(*)::int AS n FROM audit_events WHERE organization_id=$1 AND action='billing.updated'",
          [id],
        )
      ).rows[0].n,
    ).toBe(1);
  } finally {
    release();
    await Promise.allSettled([older]);
    worker.afterSnapshotFetch = undefined;
    await second.close();
  }
});
it('marks canonical expired checkout and portal operations terminal while releasing only proven reservations', async () => {
  const id = await newOrg(),
    created = await call('post', `/organizations/${id}/billing/checkout-sessions`, {});
  await drain();
  await database.query(
    "UPDATE billing_sim_sessions SET expires_at=clock_timestamp()-interval '1 second' WHERE operation_id=$1",
    [created.body.operationId],
  );
  await database.query(
    "UPDATE outbox_jobs SET available_at=clock_timestamp() WHERE organization_id=$1 AND kind='BILLING_SYNC' AND state='PENDING'",
    [id],
  );
  await drain();
  expect(
    (await call('get', `/organizations/${id}/billing/operations/${created.body.operationId}`)).body
      .state,
  ).toBe('EXPIRED');
  expect((await call('get', `/organizations/${id}/billing`)).body.operationId).toBeNull();
  const portal = await call('post', `/organizations/${id}/billing/portal-sessions`, {});
  await drain();
  await database.query(
    "UPDATE billing_sim_sessions SET expires_at=clock_timestamp()-interval '1 second' WHERE operation_id=$1",
    [portal.body.operationId],
  );
  await database.query(
    "UPDATE outbox_jobs SET available_at=clock_timestamp() WHERE organization_id=$1 AND kind='BILLING_SYNC' AND state='PENDING'",
    [id],
  );
  await drain();
  expect(
    (await call('get', `/organizations/${id}/billing/operations/${portal.body.operationId}`)).body
      .state,
  ).toBe('EXPIRED');
  expect(
    (await call('post', `/organizations/${id}/billing/checkout-sessions`, {})).body.operationId,
  ).not.toBe(created.body.operationId);
});
it('coalesces repeated portal and unchanged snapshot work into one durable future reconciliation chain', async () => {
  const id = await newOrg();
  await call('post', `/organizations/${id}/billing/checkout-sessions`, {});
  await drain();
  for (let i = 0; i < 3; i++) {
    expect((await call('post', `/organizations/${id}/billing/portal-sessions`, {})).status).toBe(
      202,
    );
    await drain();
  }
  expect(
    (
      await database.query(
        "SELECT count(*)::int AS n FROM outbox_jobs WHERE organization_id=$1 AND kind='BILLING_SYNC' AND state='PENDING'",
        [id],
      )
    ).rows[0].n,
  ).toBe(1);
  expect(
    (
      await database.query(
        "SELECT count(*)::int AS n FROM audit_events WHERE organization_id=$1 AND action='billing.updated'",
        [id],
      )
    ).rows[0].n,
  ).toBe(0);
});
it('reads simulated billing through HTTP for a verified current organization member', async () => {
  const res = await request(app.getHttpServer())
    .get(`/api/v1/organizations/${org}/billing`)
    .set('X-BFF-Token', process.env.BFF_TOKEN!)
    .set('Cookie', `__Host-session=${token}`);
  expect(res.status).toBe(200);
  expect(res.body.mode).toBe('SIMULATION');
  expect(res.body.plan).toBe('FREE');
});
it('reserves one durable checkout across simultaneous distinct and repeated intent keys', async () => {
  const id = await newOrg(),
    key = randomUUID();
  const results = await Promise.all([
    call('post', `/organizations/${id}/billing/checkout-sessions`, {}, key),
    call('post', `/organizations/${id}/billing/checkout-sessions`, {}, key),
    call('post', `/organizations/${id}/billing/checkout-sessions`, {}),
  ]);
  expect(results.map((r) => r.status)).toEqual([202, 202, 202]);
  expect(new Set(results.map((r) => r.body.operationId)).size).toBe(1);
  await drain();
  expect(
    (
      await database.query(
        'SELECT count(*)::int AS n FROM billing_operations WHERE organization_id=$1',
        [id],
      )
    ).rows[0].n,
  ).toBe(1);
  expect(
    (
      await database.query(
        'SELECT count(*)::int AS n FROM billing_sim_sessions WHERE operation_id=$1',
        [results[0]!.body.operationId],
      )
    ).rows[0].n,
  ).toBe(1);
});
it('serializes a busy same-generation retry with a paused canonical apply and keeps one future chain', async () => {
  const id = await newOrg();
  await call('post', `/organizations/${id}/billing/checkout-sessions`, {});
  await drain();
  await due(id);
  const fetched = barrier(),
    resumeFetch = barrier(),
    busy = barrier(),
    resumeBusy = barrier();
  const second = new BillingWorker(
    process.env.QUEUE_DATABASE_URL!,
    process.env.BILLING_DATABASE_URL!,
    provider,
  );
  worker.afterSnapshotFetch = async () => {
    fetched.release();
    await resumeFetch.promise;
  };
  const first = worker.runOnce();
  let other: ReturnType<BillingWorker['runOnce']> | undefined;
  try {
    await fetched.promise;
    expect((await call('post', `/organizations/${id}/billing/portal-sessions`, {})).status).toBe(
      202,
    );
    expect((await second.runOnce()).outcome).toBe('OPEN');
    second.system.beforeBusyRetry = async () => {
      busy.release();
      await resumeBusy.promise;
    };
    other = second.runOnce();
    await busy.promise;
    const blocker = (
      await database.query(
        "SELECT pid FROM pg_stat_activity WHERE usename='p9_billing' AND state='idle in transaction' AND query LIKE '%billing_accounts%'",
      )
    ).rows[0]?.pid as number | undefined;
    expect(blocker).toBeTruthy();
    resumeFetch.release();
    await waitForLock(blocker!, 'p9_billing');
    resumeBusy.release();
    expect((await other).outcome).toBe('STALE');
    expect((await first).outcome).toBe('SYNCED');
    expect(
      (
        await database.query(
          "SELECT count(*)::int AS n FROM outbox_jobs WHERE organization_id=$1 AND kind='BILLING_SYNC' AND state='PENDING'",
          [id],
        )
      ).rows[0].n,
    ).toBe(1);
  } finally {
    resumeFetch.release();
    resumeBusy.release();
    worker.afterSnapshotFetch = undefined;
    await Promise.allSettled([first, ...(other ? [other] : [])]);
    await second.close();
  }
});
it('fences a lease-expired fetch even without a new dirty generation', async () => {
  const id = await newOrg(),
    op = await activate(id);
  await due(id);
  const fetched = barrier(),
    resume = barrier();
  worker.afterSnapshotFetch = async () => {
    fetched.release();
    await resume.promise;
  };
  const older = worker.runOnce(),
    second = new BillingWorker(
      process.env.QUEUE_DATABASE_URL!,
      process.env.BILLING_DATABASE_URL!,
      provider,
    );
  try {
    await fetched.promise;
    await provider.action(op, 'PAYMENT_FAILED', randomUUID());
    await database.query(
      "UPDATE billing_accounts SET lease_until=clock_timestamp()-interval '1 second' WHERE organization_id=$1",
      [id],
    );
    await database.query(
      "UPDATE outbox_jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE organization_id=$1 AND state='PROCESSING'",
      [id],
    );
    expect((await second.runOnce()).outcome).toBe('SYNCED');
    resume.release();
    expect((await older).outcome).toBe('STALE');
    expect(
      (await database.query('SELECT status FROM billing_accounts WHERE organization_id=$1', [id]))
        .rows[0].status,
    ).toBe('past_due');
  } finally {
    resume.release();
    worker.afterSnapshotFetch = undefined;
    await Promise.allSettled([older]);
    await second.close();
  }
});
it('rolls back projection, audit and follow-up if the queue lease is lost during apply', async () => {
  const id = await newOrg(),
    created = await call('post', `/organizations/${id}/billing/checkout-sessions`, {});
  await drain();
  await call('post', `/organizations/${id}/billing/simulation-events`, {
    operationId: created.body.operationId,
    scenario: 'CHECKOUT_SUCCESS',
  });
  expect((await worker.runOnce()).outcome).toBe('DIRTY');
  const c = await database.connect(),
    name = `billing_fault_${randomUUID().replaceAll('-', '')}`;
  try {
    await c.query(
      `CREATE FUNCTION pg_temp.${name}() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$ BEGIN UPDATE public.outbox_jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE organization_id=NEW.organization_id AND state='PROCESSING' AND kind='BILLING_SYNC'; RETURN NEW; END $$`,
    );
    await c.query(
      `CREATE TRIGGER ${name} AFTER UPDATE ON billing_accounts FOR EACH ROW WHEN(NEW.organization_id='${id}'::uuid AND NEW.status='active') EXECUTE FUNCTION pg_temp.${name}()`,
    );
    expect((await worker.runOnce()).outcome).toBe('RETRY');
    expect(
      (await database.query('SELECT status FROM billing_accounts WHERE organization_id=$1', [id]))
        .rows[0].status,
    ).toBe('free');
    expect(
      (
        await database.query(
          "SELECT count(*)::int AS n FROM audit_events WHERE organization_id=$1 AND action='billing.updated'",
          [id],
        )
      ).rows[0].n,
    ).toBe(0);
    expect(
      (
        await database.query(
          "SELECT count(*)::int AS n FROM outbox_jobs WHERE organization_id=$1 AND kind='BILLING_SYNC' AND state='PENDING'",
          [id],
        )
      ).rows[0].n,
    ).toBe(1);
  } finally {
    await c.query(`DROP TRIGGER IF EXISTS ${name} ON billing_accounts`);
    await c.query(`DROP FUNCTION IF EXISTS pg_temp.${name}()`);
    c.release();
  }
  await due(id);
  await drain();
  expect((await call('get', `/organizations/${id}/billing`)).body.plan).toBe('PRO');
});
it('keeps canonical delinquency episodes stable and prevents historical checkout management from mutating a replacement subscription', async () => {
  const id = await newOrg(),
    first = await activate(id);
  const scenario = async (operationId: string, scenario: string) => {
    const r = await call('post', `/organizations/${id}/billing/simulation-events`, {
      operationId,
      scenario,
    });
    expect(r.status).toBe(202);
    await drain();
    return r;
  };
  await scenario(first, 'PAYMENT_FAILED');
  const since = (
    await database.query(
      'SELECT delinquency_since FROM billing_accounts WHERE organization_id=$1',
      [id],
    )
  ).rows[0].delinquency_since as Date;
  await scenario(first, 'PAYMENT_FAILED');
  expect(
    (
      await database.query(
        'SELECT delinquency_since FROM billing_accounts WHERE organization_id=$1',
        [id],
      )
    ).rows[0].delinquency_since,
  ).toEqual(since);
  await scenario(first, 'INVOICE_PAID');
  expect(
    (
      await database.query(
        'SELECT delinquency_since FROM billing_accounts WHERE organization_id=$1',
        [id],
      )
    ).rows[0].delinquency_since,
  ).toBeNull();
  await scenario(first, 'PAYMENT_FAILED');
  expect(
    (
      await database.query(
        'SELECT delinquency_since FROM billing_accounts WHERE organization_id=$1',
        [id],
      )
    ).rows[0].delinquency_since.getTime(),
  ).toBeGreaterThan(since.getTime());
  await scenario(first, 'INVOICE_PAID');
  await scenario(first, 'CANCEL_AT_PERIOD_END');
  await scenario(first, 'REACTIVATE');
  await scenario(first, 'CANCEL_NOW');
  expect(
    (
      await call('post', `/organizations/${id}/billing/simulation-events`, {
        operationId: first,
        scenario: 'REACTIVATE',
      })
    ).status,
  ).toBe(409);
  const replacement = await activate(id);
  expect(replacement).not.toBe(first);
  const before = await provider.snapshot(
    (
      await database.query('SELECT customer_id FROM billing_accounts WHERE organization_id=$1', [
        id,
      ])
    ).rows[0].customer_id,
  );
  for (const action of ['CANCEL_NOW', 'PAYMENT_FAILED', 'INVOICE_PAID', 'REACTIVATE'])
    expect(
      (
        await call('post', `/organizations/${id}/billing/simulation-events`, {
          operationId: first,
          scenario: action,
        })
      ).status,
    ).toBe(409);
  await event(before.customerId);
  await drain();
  const after = await provider.snapshot(before.customerId);
  expect(after.subscriptions).toEqual(before.subscriptions);
  expect((await call('get', `/organizations/${id}/billing`)).body.plan).toBe('PRO');
});
it('retries a provider fetch failure durably, then exhausts expired tenth leases and explicitly replays local scope', async () => {
  const id = await newOrg();
  await activate(id);
  await due(id);
  const original = provider.snapshot.bind(provider);
  provider.snapshot = async () => {
    throw new Error('Synthetic unavailable canonical provider');
  };
  try {
    expect((await worker.runOnce()).outcome).toBe('RETRY');
  } finally {
    provider.snapshot = original;
  }
  const retry = (
    await database.query(
      "SELECT attempts,state FROM outbox_jobs WHERE organization_id=$1 AND kind='BILLING_SYNC' AND state='PENDING'",
      [id],
    )
  ).rows[0];
  expect(retry).toEqual({ attempts: 1, state: 'PENDING' });
  expect(
    (
      await database.query('SELECT lease_until FROM billing_accounts WHERE organization_id=$1', [
        id,
      ])
    ).rows[0].lease_until,
  ).toBeNull();
  await due(id);
  await drain();
  await database.query(
    "UPDATE outbox_jobs SET attempts=10,state='PROCESSING',lease_until=clock_timestamp()-interval '1 second' WHERE organization_id=$1 AND kind='BILLING_SYNC' AND state='PENDING'",
    [id],
  );
  await worker.runOnce();
  expect(
    (
      await database.query(
        "SELECT state FROM outbox_jobs WHERE organization_id=$1 AND kind='BILLING_SYNC' ORDER BY created_at DESC LIMIT 1",
        [id],
      )
    ).rows[0].state,
  ).toBe('FAILED');
  await replayBilling(['--organization', id]);
  await drain();
  expect(
    (
      await database.query(
        "SELECT count(*)::int AS n FROM outbox_jobs WHERE organization_id=$1 AND kind='BILLING_SYNC' AND state='PENDING'",
        [id],
      )
    ).rows[0].n,
  ).toBe(1);
  await expect(replayBilling(['--organization', 'invalid'])).rejects.toThrow();
  await expect(
    replayBilling(['--organization', id, '--unknown-event', 'anything']),
  ).rejects.toThrow();
});
it('quarantines unmapped customers and requires an explicit synthetic event replay before mapping recovery', async () => {
  const id = await newOrg(),
    customer = await provider.customer(`organization:${id}`),
    eid = await event(customer);
  expect((await worker.runOnce()).outcome).toBe('QUARANTINED');
  const before = (
    await database.query('SELECT organization_id,state FROM webhook_inbox WHERE event_id=$1', [eid])
  ).rows[0];
  expect(before).toEqual({ organization_id: null, state: 'QUARANTINED' });
  await database.query(
    "UPDATE webhook_inbox SET attempts=10,state='PROCESSING',lease_until=clock_timestamp()-interval '1 second' WHERE event_id=$1",
    [eid],
  );
  await worker.runOnce();
  expect(
    (await database.query('SELECT state FROM webhook_inbox WHERE event_id=$1', [eid])).rows[0]
      .state,
  ).toBe('FAILED');
  await database.query('UPDATE billing_accounts SET customer_id=$2 WHERE organization_id=$1', [
    id,
    customer,
  ]);
  await replayBilling(['--unknown-event', eid]);
  await drain();
  expect(
    (
      await database.query('SELECT organization_id,state FROM webhook_inbox WHERE event_id=$1', [
        eid,
      ])
    ).rows[0],
  ).toEqual({ organization_id: id, state: 'DONE' });
  await expect(replayBilling(['--unknown-event', eid])).rejects.toThrow();
});
it('enforces owner mutations, principal-specific reads, cross-org operation scope and recent reauthentication', async () => {
  const id = await newOrg(),
    op = await activate(id),
    foreign = await newOrg();
  expect((await call('get', `/organizations/${foreign}/billing/operations/${op}`)).status).toBe(
    404,
  );
  for (const role of ['ADMIN', 'MEMBER', 'VIEWER'] as const) {
    const member = await actor(id, role),
      state = await member.call('get', `/organizations/${id}/billing`);
    expect(state.status).toBe(200);
    expect(state.body.canManage).toBe(false);
    expect(state.body).not.toHaveProperty('operationId');
    if (role === 'ADMIN') expect(state.body).toHaveProperty('usage');
    else expect(state.body).not.toHaveProperty('usage');
    for (const route of ['checkout-sessions', 'portal-sessions', 'simulation-events'])
      expect(
        (
          await member.call(
            'post',
            `/organizations/${id}/billing/${route}`,
            route === 'simulation-events' ? { operationId: op, scenario: 'CANCEL_NOW' } : {},
          )
        ).status,
      ).toBe(403);
    expect((await member.call('get', `/organizations/${id}/billing/operations/${op}`)).status).toBe(
      403,
    );
  }
  await database.query(
    "UPDATE sessions SET reauthenticated_at=clock_timestamp()-interval '11 minutes' WHERE token_hash=$1",
    [digest(token)],
  );
  try {
    expect((await call('get', `/organizations/${id}/billing/operations/${op}`)).status).toBe(200);
    expect((await call('post', `/organizations/${id}/billing/portal-sessions`, {})).status).toBe(
      403,
    );
    expect(
      (
        await call('post', `/organizations/${id}/billing/simulation-events`, {
          operationId: op,
          scenario: 'CANCEL_NOW',
        })
      ).status,
    ).toBe(403);
  } finally {
    await database.query(
      'UPDATE sessions SET reauthenticated_at=clock_timestamp() WHERE token_hash=$1',
      [digest(token)],
    );
  }
});
it('denies a queued old-owner simulation after ownership transfer commits without mutating provider truth', async () => {
  const id = await newOrg(),
    op = await activate(id),
    replacement = await actor(id, 'ADMIN'),
    blocker = await database.connect();
  let action: Promise<request.Response> | undefined;
  const before = await provider.snapshot(
    (
      await database.query('SELECT customer_id FROM billing_accounts WHERE organization_id=$1', [
        id,
      ])
    ).rows[0].customer_id,
  );
  try {
    await blocker.query('BEGIN');
    await blocker.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE', [id]);
    const pid = (await blocker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid as number;
    await blocker.query('UPDATE organizations SET owner_user_id=$2 WHERE id=$1', [
      id,
      replacement.id,
    ]);
    action = Promise.resolve(
      call('post', `/organizations/${id}/billing/simulation-events`, {
        operationId: op,
        scenario: 'CANCEL_NOW',
      }),
    );
    await waitForLock(pid, 'p9_tenant');
    await blocker.query('COMMIT');
    expect((await action).status).toBe(403);
    expect((await provider.snapshot(before.customerId)).subscriptions).toEqual(
      before.subscriptions,
    );
    expect(
      (
        await replacement.call('post', `/organizations/${id}/billing/simulation-events`, {
          operationId: op,
          scenario: 'CANCEL_NOW',
        })
      ).status,
    ).toBe(202);
    await drain();
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
    if (action) await Promise.allSettled([action]);
  }
});
it('retries a transient inbox lock failure instead of dropping the event', async () => {
  const id = await newOrg();
  await activate(id);
  const customer = (
      await database.query('SELECT customer_id FROM billing_accounts WHERE organization_id=$1', [
        id,
      ])
    ).rows[0].customer_id,
    eid = await event(customer),
    blocker = await database.connect();
  let processing: ReturnType<BillingWorker['runOnce']> | undefined;
  try {
    await blocker.query('BEGIN');
    await blocker.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE', [id]);
    const pid = (await blocker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid as number;
    processing = worker.runOnce();
    await waitForLock(pid, 'p9_billing');
    expect((await processing).outcome).toBe('FAILED');
    expect(
      (
        await database.query(
          'SELECT state,attempts,last_error FROM webhook_inbox WHERE event_id=$1',
          [eid],
        )
      ).rows[0],
    ).toEqual({ state: 'PENDING', attempts: 1, last_error: 'INBOX_FAILED' });
    await blocker.query('COMMIT');
    await database.query(
      'UPDATE webhook_inbox SET available_at=clock_timestamp() WHERE event_id=$1',
      [eid],
    );
    await drain();
    expect(
      (await database.query('SELECT state FROM webhook_inbox WHERE event_id=$1', [eid])).rows[0]
        .state,
    ).toBe('DONE');
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
    if (processing) await Promise.allSettled([processing]);
  }
});
it('quarantines ambiguous subscriptions without arbitrary management and recovers only after canonical repair', async () => {
  const id = await newOrg(),
    op = await activate(id),
    customer = (
      await database.query('SELECT customer_id FROM billing_accounts WHERE organization_id=$1', [
        id,
      ])
    ).rows[0].customer_id,
    duplicate = `sub_sim_${randomUUID().replaceAll('-', '')}`;
  await database.query(
    "INSERT INTO billing_sim_subscriptions(id,customer_id,price_id,status,period_end) SELECT $2,customer_id,price_id,'active',period_end FROM billing_sim_subscriptions WHERE customer_id=$1 LIMIT 1",
    [customer, duplicate],
  );
  expect(
    (
      await call('post', `/organizations/${id}/billing/simulation-events`, {
        operationId: op,
        scenario: 'CANCEL_NOW',
      })
    ).status,
  ).toBe(409);
  await event(customer);
  await drain();
  const state = (await call('get', `/organizations/${id}/billing`)).body;
  expect(state.reason).toBe('BILLING_STALE');
  expect(state.growthAllowed).toBe(false);
  expect(state.lastSyncedAt).toBeNull();
  expect(
    (
      await database.query(
        "SELECT count(*)::int AS n FROM outbox_jobs WHERE organization_id=$1 AND last_error='DUPLICATE_SUBSCRIPTIONS' AND state='FAILED'",
        [id],
      )
    ).rows[0].n,
  ).toBe(1);
  await database.query('DELETE FROM billing_sim_subscriptions WHERE id=$1', [duplicate]);
  await replayBilling(['--organization', id]);
  await drain();
  expect((await call('get', `/organizations/${id}/billing`)).body.growthAllowed).toBe(true);
});
it('never blindly recreates a checkout whose provider proof window has elapsed', async () => {
  const id = await newOrg(),
    created = await call('post', `/organizations/${id}/billing/checkout-sessions`, {});
  await database.query(
    "UPDATE billing_operations SET created_at=clock_timestamp()-interval '25 hours' WHERE id=$1",
    [created.body.operationId],
  );
  expect((await worker.runOnce()).outcome).toBe('UNKNOWN');
  expect(await provider.findSession(created.body.operationId)).toBeNull();
  expect(
    (await call('post', `/organizations/${id}/billing/checkout-sessions`, {})).body.operationId,
  ).toBe(created.body.operationId);
  expect(
    (
      await database.query(
        "SELECT state,last_error FROM outbox_jobs WHERE organization_id=$1 AND kind='BILLING_OPERATION'",
        [id],
      )
    ).rows[0],
  ).toEqual({ state: 'FAILED', last_error: 'PROVIDER_PROOF_REQUIRED' });
});
it('replays an admitted simulation intent after provider success and inbox failure without repeating its side effect', async () => {
  const id = await newOrg(),
    created = await call('post', `/organizations/${id}/billing/checkout-sessions`, {});
  await drain();
  const service = app.get(BillingService),
    original = service.inbox.ingest.bind(service.inbox),
    key = randomUUID(),
    body = { operationId: created.body.operationId, scenario: 'CHECKOUT_SUCCESS' };
  service.inbox.ingest = async () => {
    throw new Error('Synthetic inbox unavailable after provider commit');
  };
  try {
    expect(
      (await call('post', `/organizations/${id}/billing/simulation-events`, body, key)).status,
    ).toBe(503);
  } finally {
    service.inbox.ingest = original;
  }
  expect((await call('get', `/organizations/${id}/billing`)).body.plan).toBe('FREE');
  const recovered = await call('post', `/organizations/${id}/billing/simulation-events`, body, key);
  expect(recovered.status).toBe(202);
  expect(
    (await call('post', `/organizations/${id}/billing/simulation-events`, body, key)).body.eventId,
  ).toBe(recovered.body.eventId);
  expect(
    (
      await call(
        'post',
        `/organizations/${id}/billing/simulation-events`,
        { ...body, scenario: 'CANCEL_NOW' },
        key,
      )
    ).status,
  ).toBe(409);
  await drain();
  expect((await call('get', `/organizations/${id}/billing`)).body.plan).toBe('PRO');
  expect(
    (
      await database.query(
        'SELECT count(*)::int AS n FROM billing_sim_requests WHERE key LIKE $1',
        [`action:${created.body.operationId}:%`],
      )
    ).rows[0].n,
  ).toBe(1);
});

it.each([-120000, 120000])(
  'uses database time for billing leases with a %i ms worker offset',
  async (offset) => {
    const id = await newOrg();
    await call('post', `/organizations/${id}/billing/checkout-sessions`, {});
    await drain();
    await due(id);
    await database.query(
      "UPDATE billing_accounts SET lease_until=clock_timestamp()-interval '1 second' WHERE organization_id=$1",
      [id],
    );
    const actualNow = Date.now.bind(Date);
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => actualNow() + offset);
    try {
      expect((await worker.runOnce()).outcome).toBe('SYNCED');
    } finally {
      clock.mockRestore();
    }
  },
);
