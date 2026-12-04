import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { Pool, type QueryResult } from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';

const owner = new Pool({ connectionString: process.env.MIGRATOR_DATABASE_URL });
const roles = Object.fromEntries(
  ['TENANT', 'BILLING', 'QUEUE', 'WEBHOOK', 'SIMULATOR'].map((role) => [
    role,
    new Pool({ connectionString: process.env[`${role}_DATABASE_URL`], max: 1 }),
  ]),
) as Record<'TENANT' | 'BILLING' | 'QUEUE' | 'WEBHOOK' | 'SIMULATOR', Pool>;
const user = randomUUID(),
  organizations: string[] = [],
  operation = randomUUID();
const customer = `cus_sim_role_${randomUUID().replaceAll('-', '')}`;
const eventPrefix = `evt_sim_role_${randomUUID().replaceAll('-', '')}`;
async function scoped<T>(
  pool: Pool,
  work: (query: (sql: string, values?: unknown[]) => Promise<QueryResult>) => Promise<T>,
) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query(
      "SELECT set_config('app.organization_id',$1,true),set_config('app.user_id',$2,true)",
      [organizations[0], user],
    );
    return await work((sql, values) => c.query(sql, values));
  } finally {
    await c.query('ROLLBACK');
    c.release();
  }
}
beforeAll(async () => {
  await owner.query(
    "INSERT INTO users(id,email,display_name,password_hash,verified_at) VALUES($1,$2,'Synthetic role fixture','not-a-login',now())",
    [user, `billing-role-${user}@example.test`],
  );
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.user_id',$1,true)", [user]);
    for (let i = 0; i < 2; i++)
      organizations.push(
        (
          await c.query<{ id: string }>(
            "SELECT public.create_organization('Synthetic billing role',$1) AS id",
            [`billing-role-${randomUUID()}`],
          )
        ).rows[0]!.id,
      );
    await c.query('COMMIT');
  } finally {
    c.release();
  }
  await owner.query('UPDATE billing_accounts SET customer_id=$2 WHERE organization_id=$1', [
    organizations[0],
    customer,
  ]);
  await owner.query(
    "INSERT INTO billing_operations(id,organization_id,actor_id,kind,state,idempotency_key,request_hash) VALUES($1,$2,$3,'CHECKOUT','PENDING',$4,'synthetic')",
    [operation, organizations[1], user, randomUUID()],
  );
  await owner.query(
    "INSERT INTO outbox_jobs(organization_id,queue_name,kind,encrypted_payload,available_at) VALUES($1,'mail','EMAIL','synthetic-unreadable-fixture',now()+interval '1 year')",
    [organizations[0]],
  );
});
afterAll(async () => {
  await Promise.all(Object.values(roles).map((pool) => pool.end()));
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET CONSTRAINTS ALL DEFERRED');
    await c.query('DELETE FROM webhook_inbox WHERE event_id=ANY($1::text[])', [
      ['valid', 'live', 'foreign'].map((suffix) => `${eventPrefix}${suffix}`),
    ]);
    await c.query('DELETE FROM billing_sim_customers WHERE id=$1', [customer]);
    for (const table of [
      'outbox_jobs',
      'billing_operations',
      'billing_accounts',
      'audit_events',
      'memberships',
      'organization_creation_keys',
    ])
      await c.query(`DELETE FROM ${table} WHERE organization_id=ANY($1::uuid[])`, [organizations]);
    await c.query('DELETE FROM organizations WHERE id=ANY($1::uuid[])', [organizations]);
    await c.query('DELETE FROM users WHERE id=$1', [user]);
    await c.query('COMMIT');
  } catch (error) {
    await c.query('ROLLBACK');
    throw error;
  } finally {
    c.release();
    await owner.end();
  }
});

it('uses non-owner non-bypass billing principals and denies work and identity tables in the actual runtime roles', async () => {
  for (const name of ['BILLING', 'WEBHOOK', 'SIMULATOR'] as const) {
    const r = await roles[name].query(
      'SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user',
    );
    expect(r.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
    for (const table of ['users', 'sessions', 'projects', 'tasks', 'comments'])
      await expect(roles[name].query(`SELECT * FROM ${table} LIMIT 1`)).rejects.toMatchObject({
        code: '42501',
      });
  }
});
it('grants the webhook principal allowlisted durable INSERT only, with database guards for mode and organization', async () => {
  const insert = (suffix: string, live = false, org: string | null = null) =>
    roles.WEBHOOK.query(
      "INSERT INTO webhook_inbox(account,live_mode,event_id,event_type,customer_id,payload,organization_id) VALUES('acct_sim_workspace',$1,$2,'invoice.paid',$3,'{}',$4)",
      [live, `${eventPrefix}${suffix}`, customer, org],
    );
  await expect(insert('valid')).resolves.toMatchObject({ rowCount: 1 });
  await expect(roles.WEBHOOK.query('SELECT * FROM webhook_inbox LIMIT 1')).rejects.toMatchObject({
    code: '42501',
  });
  await expect(roles.WEBHOOK.query("UPDATE webhook_inbox SET state='DONE'")).rejects.toMatchObject({
    code: '42501',
  });
  await expect(insert('live', true)).rejects.toMatchObject({ code: '42501' });
  await expect(insert('foreign', false, organizations[1])).rejects.toMatchObject({ code: '42501' });
});
it('keeps canonical simulator truth separate from the tenant entitlement projection', async () => {
  await roles.SIMULATOR.query('INSERT INTO billing_sim_customers(id,request_key) VALUES($1,$2)', [
    customer,
    `role:${user}`,
  ]);
  expect(
    (await roles.SIMULATOR.query('SELECT id FROM billing_sim_customers WHERE id=$1', [customer]))
      .rows,
  ).toHaveLength(1);
  await expect(
    roles.SIMULATOR.query('SELECT * FROM billing_accounts LIMIT 1'),
  ).rejects.toMatchObject({ code: '42501' });
  await expect(
    roles.SIMULATOR.query("UPDATE billing_accounts SET plan='PRO' WHERE organization_id=$1", [
      organizations[0],
    ]),
  ).rejects.toMatchObject({ code: '42501' });
  expect(
    (
      await owner.query('SELECT plan FROM billing_accounts WHERE organization_id=$1', [
        organizations[0],
      ])
    ).rows[0].plan,
  ).toBe('FREE');
});
it('scopes billing system reads and writes to the transaction organization and hides mail queue contents', async () => {
  expect((await roles.BILLING.query('SELECT * FROM billing_accounts')).rows).toEqual([]);
  await scoped(roles.BILLING, async (query) => {
    const rows = await query('SELECT organization_id FROM billing_accounts');
    expect(rows.rows).toEqual([{ organization_id: organizations[0] }]);
    expect(
      (
        await query("UPDATE billing_accounts SET plan='PRO' WHERE organization_id=$1", [
          organizations[1],
        ])
      ).rowCount,
    ).toBe(0);
    expect((await query("SELECT id FROM outbox_jobs WHERE queue_name='mail'")).rows).toEqual([]);
    return rows;
  });
  expect((await roles.BILLING.query('SELECT * FROM billing_accounts')).rows).toEqual([]);
});
it('keeps queue customer mapping minimal and prevents tenant projection updates', async () => {
  expect(
    (await roles.QUEUE.query('SELECT public.billing_customer_org($1) AS org', [customer])).rows[0]
      .org,
  ).toBe(organizations[0]);
  await expect(roles.QUEUE.query('SELECT * FROM billing_accounts')).rejects.toMatchObject({
    code: '42501',
  });
  await expect(
    scoped(roles.TENANT, (query) =>
      query("UPDATE billing_accounts SET plan='PRO' WHERE organization_id=$1", [organizations[0]]),
    ),
  ).rejects.toMatchObject({ code: '42501' });
});
it('rejects a deferred checkout reservation that belongs to a different organization', async () => {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('UPDATE billing_accounts SET checkout_operation_id=$2 WHERE organization_id=$1', [
      organizations[0],
      operation,
    ]);
    await expect(c.query('SET CONSTRAINTS ALL IMMEDIATE')).rejects.toMatchObject({
      code: '23503',
      constraint: 'billing_reservation_same_org',
    });
  } finally {
    await c.query('ROLLBACK');
    c.release();
  }
});
