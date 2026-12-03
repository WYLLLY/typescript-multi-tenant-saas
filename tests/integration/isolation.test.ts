import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TenantDatabase } from '../../apps/api/src/database/tenant-database';

const owner = new Pool({ connectionString: process.env.MIGRATOR_DATABASE_URL });
const runtime = new Pool({ connectionString: process.env.TENANT_DATABASE_URL, max: 1 });
const fixture = {
  a: randomUUID(),
  b: randomUUID(),
  ua: randomUUID(),
  ub: randomUUID(),
  ta: randomUUID(),
  tb: randomUUID(),
  pa: randomUUID(),
  pb: randomUUID(),
};
const tenantDatabase = new TenantDatabase(process.env.TENANT_DATABASE_URL!);

async function tenant<T>(
  org: string | null,
  user: string | null,
  fn: (client: PoolClient) => Promise<T>,
) {
  const c = await runtime.connect();
  try {
    await c.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    if (org) await c.query("SELECT set_config('app.organization_id',$1,true)", [org]);
    if (user) await c.query("SELECT set_config('app.user_id',$1,true)", [user]);
    const result = await fn(c);
    await c.query('COMMIT');
    return result;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

beforeAll(async () => {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    for (const [id, email] of [
      [fixture.ua, `a-${fixture.ua}@example.test`],
      [fixture.ub, `b-${fixture.ub}@example.test`],
    ]) {
      await c.query(
        "INSERT INTO users(id,email,display_name,password_hash,verified_at) VALUES($1,$2,'Synthetic','not-a-login-hash',now())",
        [id, email],
      );
    }
    for (const [org, user, team, project, name] of [
      [fixture.a, fixture.ua, fixture.ta, fixture.pa, 'Alpha'],
      [fixture.b, fixture.ub, fixture.tb, fixture.pb, 'Beta'],
    ]) {
      await c.query('INSERT INTO organizations(id,name,slug,owner_user_id) VALUES($1,$2,$3,$4)', [
        org,
        name,
        `test-${org}`,
        user,
      ]);
      await c.query("INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'ADMIN')", [
        org,
        user,
      ]);
      await c.query('INSERT INTO teams(id,organization_id,name) VALUES($1,$2,$3)', [
        team,
        org,
        name,
      ]);
      await c.query('INSERT INTO projects(id,organization_id,team_id,title) VALUES($1,$2,$3,$4)', [
        project,
        org,
        team,
        name,
      ]);
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
});

afterAll(async () => {
  // Fixture removal is privileged and restricted to random IDs created above.
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('DELETE FROM projects WHERE organization_id=ANY($1::uuid[])', [
      [fixture.a, fixture.b],
    ]);
    await c.query('DELETE FROM teams WHERE id=ANY($1::uuid[])', [[fixture.ta, fixture.tb]]);
    await c.query('DELETE FROM organizations WHERE id=ANY($1::uuid[])', [[fixture.a, fixture.b]]);
    await c.query('DELETE FROM users WHERE id=ANY($1::uuid[])', [[fixture.ua, fixture.ub]]);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
    await tenantDatabase.close();
    await runtime.end();
    await owner.end();
  }
});

describe('real PostgreSQL runtime tenant isolation', () => {
  it.each(['not-a-uuid', '------------------------------------'])(
    'fails closed with malformed organization context %s',
    async (malformed) => {
      expect(
        (await tenant(malformed, fixture.ua, (c) => c.query('SELECT id FROM projects'))).rowCount,
      ).toBe(0);
      expect(
        (await tenant(fixture.a, malformed, (c) => c.query('SELECT id FROM projects'))).rowCount,
      ).toBe(0);
      expect(
        (await tenant(fixture.a, fixture.ua, (c) => c.query('SELECT id FROM projects'))).rowCount,
      ).toBe(1);
    },
  );
  it('Prisma unit of work establishes context on the same connection', async () => {
    const rows = await tenantDatabase.run(
      fixture.ua,
      fixture.a,
      false,
      (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM projects`,
    );
    expect(rows.map((r) => r.id)).toEqual([fixture.pa]);
  });
  it('Prisma unit of work denies forged membership before service execution', async () => {
    await expect(
      tenantDatabase.run(fixture.ua, fixture.b, false, async () => 'must-not-execute'),
    ).rejects.toMatchObject({ status: 404 });
  });
  it('only returns projects of the active member organization', async () => {
    const rows = await tenant(fixture.a, fixture.ua, (c) => c.query('SELECT id FROM projects'));
    expect(rows.rows.map((r) => r.id)).toEqual([fixture.pa]);
  });
  it('fails closed without context', async () => {
    const rows = await tenant(null, null, (c) => c.query('SELECT id FROM projects'));
    expect(rows.rowCount).toBe(0);
  });
  it('rejects a forged organization context without membership', async () => {
    const rows = await tenant(fixture.b, fixture.ua, (c) => c.query('SELECT id FROM projects'));
    expect(rows.rowCount).toBe(0);
  });
  it('prevents a cross-organization insert even with a valid parent', async () => {
    await expect(
      tenant(fixture.a, fixture.ua, (c) =>
        c.query('INSERT INTO projects(organization_id,team_id,title) VALUES($1,$2,$3)', [
          fixture.b,
          fixture.tb,
          'Crossed',
        ]),
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });
  it('refuses composite foreign keys to a parent in another organization', async () => {
    await expect(
      tenant(fixture.a, fixture.ua, (c) =>
        c.query('INSERT INTO projects(organization_id,team_id,title) VALUES($1,$2,$3)', [
          fixture.a,
          fixture.tb,
          'Crossed',
        ]),
      ),
    ).rejects.toMatchObject({ code: '23503' });
  });
  it('cannot update or delete another organization project', async () => {
    const updated = await tenant(fixture.a, fixture.ua, (c) =>
      c.query('UPDATE projects SET title=$1 WHERE id=$2', ['Injected', fixture.pb]),
    );
    const deleted = await tenant(fixture.a, fixture.ua, (c) =>
      c.query('DELETE FROM projects WHERE id=$1', [fixture.pb]),
    );
    expect(updated.rowCount).toBe(0);
    expect(deleted.rowCount).toBe(0);
  });
  it('does not leak context after commit, rollback or reuse of the same pool connection', async () => {
    await tenant(fixture.a, fixture.ua, (c) => c.query('SELECT id FROM projects'));
    await expect(
      tenant(fixture.b, fixture.ub, async (c) => {
        await c.query('SELECT id FROM projects');
        throw new Error('forced synthetic rollback');
      }),
    ).rejects.toThrow('forced synthetic rollback');
    expect((await tenant(null, null, (c) => c.query('SELECT id FROM projects'))).rowCount).toBe(0);
    expect(
      (await tenant(fixture.b, fixture.ub, (c) => c.query('SELECT id FROM projects'))).rows.map(
        (r) => r.id,
      ),
    ).toEqual([fixture.pb]);
  });
  it('uses a non-owner, non-superuser runtime role without BYPASSRLS or DDL rights', async () => {
    const row = (
      await runtime.query(
        'SELECT rolname,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user',
      )
    ).rows[0];
    expect(row).toMatchObject({ rolname: 'p9_tenant', rolsuper: false, rolbypassrls: false });
    const ownerRow = (
      await owner.query("SELECT tableowner FROM pg_tables WHERE tablename='projects'")
    ).rows[0];
    expect(ownerRow.tableowner).not.toBe(row.rolname);
    await expect(
      runtime.query('CREATE TABLE public.should_not_exist(id integer)'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(runtime.query('TRUNCATE projects')).rejects.toMatchObject({ code: '42501' });
  });
  it('keeps audit append-only to runtime', async () => {
    await expect(runtime.query('DELETE FROM audit_events')).rejects.toMatchObject({
      code: '42501',
    });
    await expect(
      runtime.query('UPDATE audit_events SET action=$1', ['tamper']),
    ).rejects.toMatchObject({ code: '42501' });
  });
  it('keeps billing/queue principals away from work data', async () => {
    for (const connectionString of [
      process.env.BILLING_DATABASE_URL,
      process.env.QUEUE_DATABASE_URL,
    ]) {
      const pool = new Pool({ connectionString });
      try {
        await expect(pool.query('SELECT * FROM projects')).rejects.toMatchObject({ code: '42501' });
      } finally {
        await pool.end();
      }
    }
  });
});
