import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TenantDatabase } from '../../apps/api/src/database/tenant-database';

const owner = new Pool({ connectionString: process.env.MIGRATOR_DATABASE_URL });
const runtime = new Pool({ connectionString: process.env.QUEUE_DATABASE_URL });
const db = new TenantDatabase(process.env.TENANT_DATABASE_URL!, 1);
const user = randomUUID(),
  other = randomUUID(),
  unverified = randomUUID();
const created: string[] = [];
let org: string;

beforeAll(async () => {
  for (const [id, verified] of [
    [user, true],
    [other, true],
    [unverified, false],
  ] as const) {
    await owner.query(
      "INSERT INTO users(id,email,display_name,password_hash,verified_at) VALUES($1,$2,'Synthetic','not-a-login-hash',$3)",
      [id, `${id}@example.test`, verified ? new Date() : null],
    );
  }
});
afterAll(async () => {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    for (const tab of ['invitations', 'audit_events', 'billing_accounts'])
      await c.query(`DELETE FROM ${tab} WHERE organization_id=ANY($1::uuid[])`, [created]);
    await c.query('DELETE FROM organizations WHERE id=ANY($1::uuid[])', [created]);
    await c.query('DELETE FROM users WHERE id=ANY($1::uuid[])', [[user, other, unverified]]);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
    await db.close();
    await runtime.end();
    await owner.end();
  }
});

describe('runtime SQL bootstrap and helper authority', () => {
  it('creates a verified owner, organization, billing account and audit atomically', async () => {
    const rows = await db.run(
      user,
      null,
      false,
      (tx) =>
        tx.$queryRaw<
          { id: string }[]
        >`SELECT public.create_organization('Bootstrap',${`bootstrap-${user}`}) AS id`,
    );
    org = rows[0]!.id;
    created.push(org);
    expect(
      (await owner.query('SELECT owner_user_id FROM organizations WHERE id=$1', [org])).rows[0]
        .owner_user_id,
    ).toBe(user);
    expect(
      (
        await owner.query('SELECT role FROM memberships WHERE organization_id=$1 AND user_id=$2', [
          org,
          user,
        ])
      ).rows[0].role,
    ).toBe('ADMIN');
    expect(
      (
        await owner.query('SELECT organization_id FROM billing_accounts WHERE organization_id=$1', [
          org,
        ])
      ).rowCount,
    ).toBe(1);
    expect(
      (
        await owner.query(
          "SELECT id FROM audit_events WHERE organization_id=$1 AND action='organization.created'",
          [org],
        )
      ).rowCount,
    ).toBe(1);
  });
  it('rolls every bootstrap effect back if the enclosing transaction fails', async () => {
    const slug = `rollback-${user}`;
    await expect(
      db.run(user, null, false, async (tx) => {
        await tx.$queryRaw`SELECT public.create_organization('Rollback',${slug})`;
        throw new Error('forced after bootstrap');
      }),
    ).rejects.toThrow('forced after bootstrap');
    expect((await owner.query('SELECT id FROM organizations WHERE slug=$1', [slug])).rowCount).toBe(
      0,
    );
    expect(
      (await owner.query('SELECT count(*)::int AS n FROM memberships WHERE user_id=$1', [user]))
        .rows[0].n,
    ).toBe(1);
  });
  it('denies bootstrap without a verified current identity', async () => {
    for (const actor of [unverified, ''])
      await expect(
        db.run(
          actor,
          null,
          false,
          (tx) =>
            tx.$queryRaw`SELECT public.create_organization('Denied',${`denied-${randomUUID()}`})`,
        ),
      ).rejects.toThrow(/Verified identity required/);
  });
  it('limits directory results to the current identity', async () => {
    expect(
      await db.run(
        user,
        null,
        false,
        (tx) =>
          tx.$queryRaw<{ id: string; role: string }[]>`SELECT * FROM public.my_organizations()`,
      ),
    ).toEqual([{ id: org, name: 'Bootstrap', slug: `bootstrap-${user}`, role: 'OWNER' }]);
    expect(
      await db.run(
        other,
        null,
        false,
        (tx) => tx.$queryRaw`SELECT * FROM public.my_organizations()`,
      ),
    ).toEqual([]);
  });
  it('resolves an invitation only for its verified matching email and token hash', async () => {
    const hash = `synthetic-${randomUUID()}`;
    await owner.query(
      "INSERT INTO invitations(organization_id,email,role,token_hash,expires_at,inviter_id) VALUES($1,$2,'MEMBER',$3,now()+interval '1 day',$4)",
      [org, `${other}@example.test`, hash, user],
    );
    const allowed = await db.run(
      other,
      null,
      false,
      (tx) =>
        tx.$queryRaw<
          { organization_id: string }[]
        >`SELECT * FROM public.resolve_invitation(${hash})`,
    );
    expect(allowed).toHaveLength(1);
    expect(allowed[0]!.organization_id).toBe(org);
    expect(
      await db.run(
        user,
        null,
        false,
        (tx) => tx.$queryRaw`SELECT * FROM public.resolve_invitation(${hash})`,
      ),
    ).toEqual([]);
    expect(
      await db.run(
        other,
        null,
        false,
        (tx) => tx.$queryRaw`SELECT * FROM public.resolve_invitation('wrong-token')`,
      ),
    ).toEqual([]);
  });
  it('forbids public helper execution and adopting NOLOGIN helper owners', async () => {
    for (const signature of [
      'public.is_member(uuid)',
      'public.my_organizations()',
      'public.create_organization(text,text)',
      'public.resolve_invitation(text)',
    ]) {
      expect(
        (
          await runtime.query('SELECT has_function_privilege(current_user,$1,$2) AS allowed', [
            signature,
            'EXECUTE',
          ])
        ).rows[0].allowed,
      ).toBe(false);
    }
    await expect(runtime.query('SELECT * FROM public.my_organizations()')).rejects.toMatchObject({
      code: '42501',
    });
    for (const role of ['p9_policy', 'p9_bootstrap'])
      await expect(
        db.run(user, null, false, (tx) => tx.$executeRawUnsafe(`SET ROLE ${role}`)),
      ).rejects.toThrow(/permission denied/);
  });
  it('cleans commit and rollback context on the SAME Prisma pooled connection', async () => {
    const first = await db.run(
      user,
      org,
      false,
      (tx) => tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`,
    );
    await expect(
      db.run(user, org, false, async (tx) => {
        await tx.$queryRaw`SELECT * FROM memberships`;
        throw new Error('forced wrapper rollback');
      }),
    ).rejects.toThrow('forced wrapper rollback');
    const after = await db.run(user, null, false, async (tx) => ({
      pid: (await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0]!.pid,
      rows: await tx.$queryRaw`SELECT * FROM memberships`,
    }));
    expect(after.pid).toBe(first[0]!.pid);
    expect(after.rows).toEqual([]);
    expect(
      await db.run(
        other,
        null,
        false,
        (tx) => tx.$queryRaw`SELECT * FROM public.my_organizations()`,
      ),
    ).toEqual([]);
  });
  it('refuses removing the only owner at commit, leaving membership intact', async () => {
    await expect(
      db.run(
        user,
        org,
        true,
        (tx) =>
          tx.$executeRaw`DELETE FROM memberships WHERE organization_id=${org}::uuid AND user_id=${user}::uuid`,
      ),
    ).rejects.toThrow(/foreign key|constraint|referenc/i);
    expect(
      (await owner.query('SELECT user_id FROM memberships WHERE organization_id=$1', [org]))
        .rowCount,
    ).toBe(1);
  });
});
