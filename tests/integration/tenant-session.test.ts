import 'dotenv/config';
import { createHash, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TenantDatabase } from '../../apps/api/src/database/tenant-database';
import type { AuthenticatedPrincipal } from '../../apps/api/src/identity/types';
import { IdentityRepository } from '../../apps/api/src/identity/repository';

const owner = new Pool({ connectionString: process.env.MIGRATOR_DATABASE_URL });
const runtime = new Pool({ connectionString: process.env.TENANT_DATABASE_URL });
const tenantApp = `tenant-race-${randomUUID()}`,
  authApp = `auth-race-${randomUUID()}`;
const tenantUrl = new URL(process.env.TENANT_DATABASE_URL!);
tenantUrl.searchParams.set('application_name', tenantApp);
const db = new TenantDatabase(tenantUrl.toString(), 1);
const authUrl = new URL(process.env.AUTH_DATABASE_URL!);
authUrl.searchParams.set('application_name', authApp);
const originalAuthUrl = process.env.AUTH_DATABASE_URL;
process.env.AUTH_DATABASE_URL = authUrl.toString();
const identity = new IdentityRepository();
process.env.AUTH_DATABASE_URL = originalAuthUrl;
async function waitForLock(application: string) {
  const deadline = Date.now() + 1500;
  while (Date.now() < deadline) {
    const result = await owner.query(
      "SELECT 1 FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type='Lock'",
      [application],
    );
    if (result.rowCount) return;
  }
  throw new Error(
    'Expected the controlled session operation to block on the held PostgreSQL row lock',
  );
}
const user = randomUUID(),
  org = randomUUID(),
  session = randomUUID();
const principal: AuthenticatedPrincipal = {
  userId: user,
  sessionId: session,
  publicSessionId: session,
  tokenHash: createHash('sha256').update(randomUUID()).digest('hex'),
  credentialVersion: 1,
  email: `${user}@example.test`,
  displayName: 'Fixture',
  csrfToken: 'synthetic',
  reauthenticatedAt: null,
};
beforeAll(async () => {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query(
      "INSERT INTO users(id,email,display_name,password_hash,verified_at) VALUES($1,$2,'Fixture','not-a-login-hash',now())",
      [user, principal.email],
    );
    await c.query(
      "INSERT INTO organizations(id,name,slug,owner_user_id) VALUES($1,'Fixture',$2,$3)",
      [org, `session-${org}`, user],
    );
    await c.query("INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'ADMIN')", [
      org,
      user,
    ]);
    await c.query(
      "INSERT INTO sessions(id,token_hash,user_id,credential_version,csrf_token,idle_expires_at,absolute_expires_at) VALUES($1,$2,$3,1,'synthetic',now()+interval '24 hours',now()+interval '7 days')",
      [session, principal.tokenHash, user],
    );
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
});
beforeEach(async () => {
  await owner.query(
    "UPDATE sessions SET revoked_at=NULL,idle_expires_at=now()+interval '24 hours' WHERE id=$1",
    [session],
  );
});
afterAll(async () => {
  await db.close();
  await identity.onModuleDestroy();
  await runtime.end();
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('DELETE FROM sessions WHERE id=$1', [session]);
    await c.query('DELETE FROM organizations WHERE id=$1', [org]);
    await c.query('DELETE FROM users WHERE id=$1', [user]);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
    await owner.end();
  }
});

describe('same-transaction session authority for tenant mutations', () => {
  it('rechecks after an actual User-lock wait and denies a concurrently revoked tenant request', async () => {
    const holder = await owner.connect();
    let open = true;
    await holder.query('BEGIN');
    await holder.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user]);
    const pending = db
      .authenticated(principal, org, false, async () => 'must-not-execute')
      .then(
        (value) => ({ value, error: undefined }),
        (error) => ({ value: undefined, error }),
      );
    try {
      await waitForLock(tenantApp);
      await holder.query('UPDATE sessions SET revoked_at=clock_timestamp() WHERE id=$1', [session]);
      await holder.query('COMMIT');
      open = false;
      const result = await pending;
      expect(result.value).toBeUndefined();
      expect(result.error).toMatchObject({ status: 401 });
    } finally {
      if (open) await holder.query('ROLLBACK');
      holder.release();
      await pending;
    }
  });
  it('a touch blocked behind revocation never extends or resurrects the revoked session', async () => {
    await owner.query("UPDATE sessions SET last_seen_at=now()-interval '10 minutes' WHERE id=$1", [
      session,
    ]);
    const before = (
      await owner.query('SELECT last_seen_at,idle_expires_at FROM sessions WHERE id=$1', [session])
    ).rows[0];
    const holder = await owner.connect();
    let open = true;
    await holder.query('BEGIN');
    await holder.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user]);
    await holder.query('SELECT id FROM sessions WHERE id=$1 FOR UPDATE', [session]);
    const pending = identity.touch(principal).then(
      () => undefined,
      (error) => error,
    );
    try {
      await waitForLock(authApp);
      await holder.query('UPDATE sessions SET revoked_at=clock_timestamp() WHERE id=$1', [session]);
      await holder.query('COMMIT');
      open = false;
      expect(await pending).toBeUndefined();
      const after = (
        await owner.query(
          'SELECT revoked_at,last_seen_at,idle_expires_at FROM sessions WHERE id=$1',
          [session],
        )
      ).rows[0];
      expect(after.revoked_at).not.toBeNull();
      expect(after.last_seen_at).toEqual(before.last_seen_at);
      expect(after.idle_expires_at).toEqual(before.idle_expires_at);
    } finally {
      if (open) await holder.query('ROLLBACK');
      holder.release();
      await pending;
    }
  });
  it('accepts a currently valid session for its organization', async () => {
    const rows = await db.authenticated(
      principal,
      org,
      false,
      (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM organizations`,
    );
    expect(rows).toEqual([{ id: org }]);
  });
  it('rejects a stale principal after session revocation even though membership remains', async () => {
    await owner.query('UPDATE sessions SET revoked_at=now() WHERE id=$1', [session]);
    await expect(
      db.authenticated(principal, org, false, async () => 'must-not-execute'),
    ).rejects.toMatchObject({ status: 401 });
  });
  it('does not grant tenant runtime global identity/session reads', async () => {
    for (const sql of [
      'SELECT email FROM users LIMIT 0',
      'SELECT token_hash FROM sessions LIMIT 0',
    ]) {
      let denied = false;
      try {
        await runtime.query(sql);
      } catch (e) {
        denied = (e as { code?: string }).code === '42501';
      }
      expect(denied).toBe(true);
    }
  });
});
