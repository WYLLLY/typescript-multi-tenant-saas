import 'dotenv/config';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { createApi } from '../../apps/api/src/app';
import { IdentityRepository } from '../../apps/api/src/identity';
import { digest, hashPassword } from '../../apps/api/src/identity/security';
import { decryptPayload } from '../../apps/api/src/jobs/encryption';

const owner = new Pool({ connectionString: process.env.MIGRATOR_DATABASE_URL });
let app: INestApplication;
let repository: IdentityRepository;
const userId = randomUUID();
const token = randomBytes(32).toString('base64url');
const email = `identity-${userId}@example.test`;
const users = [userId];
const jobIds = new Set<string>();
const rateBuckets = new Set<string>();
const presessions = new Set<string>();
let passwordHash: string;
const password = 'synthetic password 1234';
const changedPassword = 'synthetic changed password 5678';
let clientNumber = 0;
type Context = { cookie?: string; csrf?: string; ip: string };
function call(
  method: 'get' | 'post' | 'delete',
  path: string,
  ctx: Context = { ip: '192.0.2.1' },
  body?: unknown,
) {
  const pending = request(app.getHttpServer())
    [method](`/api/v1${path}`)
    .set('X-BFF-Token', process.env.BFF_TOKEN!)
    .set('X-BFF-Client-IP', ctx.ip);
  for (const action of ['csrf', 'register', 'verify', 'login', 'forgot', 'reset', 'reauth'])
    rateBuckets.add(`ip:${action}:${digest(ctx.ip)}`);
  if (ctx.cookie) pending.set('Cookie', ctx.cookie);
  if (ctx.csrf) pending.set('X-CSRF-Token', ctx.csrf);
  if (method !== 'get') pending.set('Origin', process.env.PUBLIC_ORIGIN!);
  return body === undefined ? pending : pending.send(body);
}
async function context(): Promise<Context> {
  const ctx: Context = {
    ip: `198.18.${Math.floor(clientNumber / 250)}.${(++clientNumber % 250) + 1}`,
  };
  const response = await call('get', '/auth/csrf', ctx);
  expect(response.status).toBe(200);
  ctx.cookie = (response.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0];
  ctx.csrf = response.body.csrfToken;
  presessions.add(digest(ctx.cookie!.slice('__Host-presession='.length)));
  return ctx;
}
async function seed(verified = true) {
  const id = randomUUID();
  const email = `identity-${id}@example.test`;
  users.push(id);
  await owner.query(
    'INSERT INTO users(id,email,display_name,password_hash,verified_at) VALUES($1,$2,$3,$4,$5)',
    [id, email, 'Synthetic', passwordHash, verified ? new Date() : null],
  );
  return { id, email };
}
async function signin(email: string, ctx?: Context, pw = password) {
  const c = ctx ?? (await context());
  const response = await call('post', '/auth/login', c, { email, password: pw });
  expect(response.status).toBe(200);
  c.cookie = (response.headers['set-cookie'] as unknown as string[])
    .find((x) => x.startsWith('__Host-session='))!
    .split(';')[0];
  const csrf = await call('get', '/auth/csrf', c);
  expect(csrf.status).toBe(200);
  c.csrf = csrf.body.csrfToken;
  return { ctx: c, id: response.body.publicSessionId as string, response };
}
async function mailToken(to: string, purpose: 'VERIFY_EMAIL' | 'RESET_PASSWORD') {
  const result = await owner.query<{ id: string; encrypted_payload: string }>(
    "SELECT id,encrypted_payload FROM outbox_jobs WHERE kind='EMAIL' ORDER BY created_at DESC",
  );
  for (const row of result.rows) {
    const payload = decryptPayload<{ to: string; text: string }>(row.encrypted_payload);
    if (
      payload.to !== to ||
      !payload.text.includes(purpose === 'VERIFY_EMAIL' ? '/verify-email#' : '/reset-password#')
    )
      continue;
    jobIds.add(row.id);
    const token = new URL(payload.text).hash.slice('#token='.length);
    expect(/^[\w-]{43}$/.test(token)).toBe(true);
    return token;
  }
  throw new Error('Synthetic outbox fixture missing');
}
beforeAll(async () => {
  passwordHash = await hashPassword(password);
  await owner.query(
    "INSERT INTO users(id,email,display_name,password_hash,verified_at) VALUES($1,$2,'Synthetic','not-login',now())",
    [userId, email],
  );
  await owner.query(
    "INSERT INTO sessions(token_hash,user_id,credential_version,csrf_token,idle_expires_at,absolute_expires_at) VALUES($1,$2,1,'synthetic-csrf',now()+interval '24 hours',now()+interval '7 days')",
    [createHash('sha256').update(token).digest('hex'), userId],
  );
  app = await createApi();
  await app.init();
  repository = app.get(IdentityRepository);
});
afterAll(async () => {
  await app?.close();
  for (const id of users) {
    await owner.query('DELETE FROM one_time_tokens WHERE user_id=$1', [id]);
    await owner.query('DELETE FROM sessions WHERE user_id=$1', [id]);
    await owner.query('DELETE FROM users WHERE id=$1', [id]);
  }
  for (const id of jobIds) await owner.query('DELETE FROM outbox_jobs WHERE id=$1', [id]);
  // Synthetic buckets alone are removed; unrelated local work is preserved.
  for (const hash of presessions)
    await owner.query('DELETE FROM presessions WHERE token_hash=$1', [hash]);
  for (const bucket of rateBuckets)
    await owner.query('DELETE FROM rate_limits WHERE bucket=$1', [bucket]);
  await owner.end();
});
it('returns the authenticated principal for a real unexpired database session', async () => {
  const res = await request(app.getHttpServer())
    .get('/api/v1/me')
    .set('X-BFF-Token', process.env.BFF_TOKEN!)
    .set('Cookie', `__Host-session=${token}`);
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({ id: userId, email, displayName: 'Synthetic' });
  expect(typeof res.body.publicSessionId).toBe('string');
});
it('requires BFF authentication and synchronizer CSRF, independently of Origin', async () => {
  const ctx = await context();
  const user = await seed();
  expect(
    (await request(app.getHttpServer()).get('/api/v1/me').set('Cookie', `__Host-session=${token}`))
      .status,
  ).toBe(401);
  expect(
    (
      await call(
        'post',
        '/auth/login',
        { ...ctx, csrf: undefined },
        { email: user.email, password },
      )
    ).status,
  ).toBe(403);
  expect(
    (await call('post', '/auth/login', { ...ctx, csrf: 'forged' }, { email: user.email, password }))
      .status,
  ).toBe(403);
  const signed = await signin(user.email, ctx);
  expect((await call('post', '/auth/logout', { ...signed.ctx, csrf: undefined }, {})).status).toBe(
    403,
  );
});
it('issues secure Host cookies, rejects duplicate cookies and keeps session identifiers public only', async () => {
  const user = await seed();
  const signed = await signin(user.email);
  const issued = (signed.response.headers['set-cookie'] as unknown as string[]).find((x) =>
    x.startsWith('__Host-session='),
  )!;
  for (const attribute of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax'])
    expect(issued.includes(attribute)).toBe(true);
  expect(issued.includes('Domain=')).toBe(false);
  expect(Object.keys(signed.response.body).sort()).toEqual(['publicSessionId', 'user']);
  expect(
    (
      await call('get', '/me', {
        ...signed.ctx,
        cookie: `${signed.ctx.cookie}; ${signed.ctx.cookie}`,
      })
    ).status,
  ).toBe(401);
});
it('registers with normalized identity, encrypted 24h email and explicit POST-only verification with replay rejection', async () => {
  const ctx = await context();
  const id = randomUUID();
  const email = `identity-${id}@example.test`;
  const response = await call('post', '/auth/register', ctx, {
    email: ` ${email.toUpperCase()} `,
    displayName: 'Synthetic',
    password,
  });
  expect(response.status).toBe(202);
  const found = await owner.query<{ id: string }>('SELECT id FROM users WHERE email=$1', [email]);
  users.push(found.rows[0]!.id);
  const raw = await mailToken(email, 'VERIFY_EMAIL');
  expect((await call('get', `/auth/verify-email?token=${raw}`, ctx)).status).toBe(404);
  expect((await call('post', '/auth/login', ctx, { email, password })).status).toBe(401);
  const ttl = await owner.query<{ ok: boolean }>(
    "SELECT expires_at-created_at BETWEEN interval '23 hours 59 minutes' AND interval '24 hours 1 minute' AS ok FROM one_time_tokens WHERE token_hash=$1",
    [digest(raw)],
  );
  expect(ttl.rows[0]!.ok).toBe(true);
  expect((await call('post', '/auth/verify-email', ctx, { token: raw })).status).toBe(200);
  expect((await call('post', '/auth/verify-email', ctx, { token: raw })).status).toBe(400);
  await signin(email, ctx);
});
it('returns generic login and forgot responses and rejects expired verification', async () => {
  const user = await seed(false);
  const ctx = await context();
  const unverified = await call('post', '/auth/login', ctx, { email: user.email, password });
  const unknown = await call('post', '/auth/login', ctx, {
    email: `unknown-${randomUUID()}@example.test`,
    password,
  });
  expect(unverified.status).toBe(401);
  expect(unknown.status).toBe(401);
  expect(unverified.body.code).toBe(unknown.body.code);
  const known = await call('post', '/auth/forgot-password', ctx, { email: user.email });
  const absent = await call('post', '/auth/forgot-password', ctx, {
    email: `unknown-${randomUUID()}@example.test`,
  });
  expect(known.status).toBe(202);
  expect(absent.body).toEqual(known.body);
  const raw = randomBytes(32).toString('base64url');
  await owner.query(
    "INSERT INTO one_time_tokens(user_id,purpose,token_hash,expires_at,credential_version) VALUES($1,'VERIFY_EMAIL',$2,now()-interval '1 second',1)",
    [user.id, digest(raw)],
  );
  expect((await call('post', '/auth/verify-email', ctx, { token: raw })).status).toBe(400);
});
it('atomically resets once, increments credentials and denies every old session', async () => {
  const user = await seed();
  const first = await signin(user.email);
  const second = await signin(user.email);
  const recovery = await context();
  expect(
    (await call('post', '/auth/forgot-password', recovery, { email: user.email })).status,
  ).toBe(202);
  const raw = await mailToken(user.email, 'RESET_PASSWORD');
  const ttl = await owner.query<{ ok: boolean }>(
    "SELECT expires_at-created_at BETWEEN interval '29 minutes' AND interval '31 minutes' AS ok FROM one_time_tokens WHERE token_hash=$1",
    [digest(raw)],
  );
  expect(ttl.rows[0]!.ok).toBe(true);
  expect(
    (
      await call('post', '/auth/reset-password', recovery, {
        token: raw,
        password: changedPassword,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call('post', '/auth/reset-password', recovery, {
        token: raw,
        password: changedPassword,
      })
    ).status,
  ).toBe(400);
  expect((await call('get', '/me', first.ctx)).status).toBe(401);
  expect((await call('get', '/me', second.ctx)).status).toBe(401);
  expect(
    (await call('post', '/auth/login', recovery, { email: user.email, password })).status,
  ).toBe(401);
  await signin(user.email, recovery, changedPassword);
});
it('rejects login verified before a concurrent committed password reset using a deterministic barrier', async () => {
  const user = await seed();
  const recovery = await context();
  const loginCtx = await context();
  await call('post', '/auth/forgot-password', recovery, { email: user.email });
  const raw = await mailToken(user.email, 'RESET_PASSWORD');
  let entered!: () => void;
  let release!: () => void;
  const reached = new Promise<void>((r) => {
    entered = r;
  });
  const blocked = new Promise<void>((r) => {
    release = r;
  });
  repository.beforeLoginLock = async () => {
    entered();
    await blocked;
  };
  const login = call('post', '/auth/login', loginCtx, { email: user.email, password }).then(
    (x) => x.status,
  );
  try {
    await reached;
    expect(
      (
        await call('post', '/auth/reset-password', recovery, {
          token: raw,
          password: changedPassword,
        })
      ).status,
    ).toBe(200);
  } finally {
    repository.beforeLoginLock = undefined;
    release();
  }
  expect(await login).toBe(401);
  expect(
    (
      await owner.query<{ n: string }>('SELECT count(*) AS n FROM sessions WHERE user_id=$1', [
        user.id,
      ])
    ).rows[0]!.n,
  ).toBe('0');
});
it('lists only own sessions, supports current/other revoke, logout current and logout all', async () => {
  const user = await seed();
  const foreign = await seed();
  const first = await signin(user.email);
  const second = await signin(user.email);
  const other = await signin(foreign.email);
  const list = await call('get', '/auth/sessions', first.ctx);
  expect(list.status).toBe(200);
  expect(list.body.items.length).toBe(2);
  expect(list.body.items.filter((x: { current: boolean }) => x.current).length).toBe(1);
  expect((await call('delete', `/auth/sessions/${other.id}`, first.ctx)).status).toBe(404);
  expect((await call('delete', `/auth/sessions/${second.id}`, first.ctx)).status).toBe(200);
  expect((await call('get', '/me', second.ctx)).status).toBe(401);
  const current = await call('delete', `/auth/sessions/${first.id}`, first.ctx);
  expect(current.status).toBe(200);
  expect(
    (current.headers['set-cookie'] as unknown as string[]).some((x) =>
      x.startsWith('__Host-session=;'),
    ),
  ).toBe(true);
  const third = await signin(user.email);
  const fourth = await signin(user.email);
  expect((await call('post', '/auth/logout', third.ctx, {})).status).toBe(200);
  expect((await call('get', '/me', fourth.ctx)).status).toBe(200);
  const fifth = await signin(user.email);
  expect((await call('post', '/auth/logout-all', fourth.ctx, {})).status).toBe(200);
  expect((await call('get', '/me', fifth.ctx)).status).toBe(401);
});
it('reauthenticates parallel same-cookie requests without lock upgrade and never resurrects revoked/expired sessions', async () => {
  const user = await seed();
  const signed = await signin(user.email);
  const p = await repository.authenticate(signed.ctx.cookie!.slice('__Host-session='.length));
  const responses = await Promise.all([
    call('post', '/auth/reauth', signed.ctx, { password }),
    call('post', '/auth/reauth', signed.ctx, { password }),
  ]);
  expect(responses.map((x) => x.status)).toEqual([200, 200]);
  expect(
    (await repository.authenticate(signed.ctx.cookie!.slice('__Host-session='.length)))
      .reauthenticatedAt !== null,
  ).toBe(true);
  await owner.query(
    "UPDATE sessions SET last_seen_at=now()-interval '10 minutes',absolute_expires_at=now()+interval '10 minutes',idle_expires_at=now()+interval '1 minute' WHERE id=$1",
    [signed.id],
  );
  await repository.touch(p);
  expect(
    (
      await owner.query<{ ok: boolean }>(
        'SELECT idle_expires_at<=absolute_expires_at AS ok FROM sessions WHERE id=$1',
        [signed.id],
      )
    ).rows[0]!.ok,
  ).toBe(true);
  await call('post', '/auth/logout', signed.ctx, {});
  await repository.touch(p);
  expect(
    (
      await owner.query<{ ok: boolean }>(
        'SELECT revoked_at IS NOT NULL AS ok FROM sessions WHERE id=$1',
        [signed.id],
      )
    ).rows[0]!.ok,
  ).toBe(true);
  const next = await signin(user.email);
  const snapshot = await repository.authenticate(next.ctx.cookie!.slice('__Host-session='.length));
  await owner.query(
    "UPDATE sessions SET idle_expires_at=now()-interval '1 second',last_seen_at=now()-interval '10 minutes' WHERE id=$1",
    [next.id],
  );
  await repository.touch(snapshot);
  expect((await call('get', '/me', next.ctx)).status).toBe(401);
});
it('enforces account budgets across trusted IPs and ignores caller forwarding headers for IP budgets', async () => {
  const email = `unknown-${randomUUID()}@example.test`;
  for (let i = 0; i < 11; i++) {
    const ctx = await context();
    const result = await call('post', '/auth/login', ctx, { email, password }).set(
      'X-Forwarded-For',
      `203.0.113.${i + 1}`,
    );
    expect(result.status).toBe(i === 10 ? 429 : 401);
  }
  rateBuckets.add(`account:login:${digest(email)}`);
  const ctx = await context();
  const canonical = '203.0.113.254';
  // Preseed the fixed-window edge: this proves the 31st request without expensive timing-dependent loops.
  const bucket = `ip:login:${digest(canonical)}`;
  rateBuckets.add(bucket);
  await owner.query(
    "INSERT INTO rate_limits(bucket,attempts,reset_at) VALUES($1,30,now()+interval '15 minutes') ON CONFLICT(bucket) DO UPDATE SET attempts=30,reset_at=excluded.reset_at",
    [bucket],
  );
  const result = await call(
    'post',
    '/auth/login',
    { ...ctx, ip: canonical },
    { email: `absent-${randomUUID()}@example.test`, password },
  )
    .set('X-Forwarded-For', '192.0.2.77')
    .set('Forwarded', 'for=192.0.2.78');
  expect(result.status).toBe(429);
  const unknown = `ip:login:${digest('unknown')}`;
  rateBuckets.add(unknown);
  await owner.query(
    "INSERT INTO rate_limits(bucket,attempts,reset_at) VALUES($1,5,now()+interval '15 minutes') ON CONFLICT(bucket) DO UPDATE SET attempts=5,reset_at=excluded.reset_at",
    [unknown],
  );
  expect(
    (
      await call(
        'post',
        '/auth/login',
        { ...ctx, ip: 'invalid' },
        { email: `absent-${randomUUID()}@example.test`, password },
      )
    ).status,
  ).toBe(429);
});
it('rejects invalid input and multibyte CSRF without disclosing internal errors', async () => {
  const ctx = await context();
  const user = await seed();
  expect(
    (await call('post', '/auth/login', ctx, { email: user.email, password, role: 'OWNER' })).status,
  ).toBe(422);
  expect(
    (
      await call(
        'post',
        '/auth/login',
        { ...ctx, csrf: 'é'.repeat(43) },
        { email: user.email, password },
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await call('post', '/auth/register', ctx, {
        email: user.email,
        displayName: 'Synthetic',
        password: 'x'.repeat(129),
      })
    ).status,
  ).toBe(422);
  expect(
    (await call('post', '/auth/login', ctx, { email: user.email, password: 'x'.repeat(66000) }))
      .status,
  ).toBe(413);
});
it('expires presession CSRF and rejects wrong credentials or implicit principal switches', async () => {
  const ctx = await context();
  const user = await seed();
  const other = await seed();
  await owner.query(
    "UPDATE presessions SET expires_at=now()-interval '1 second' WHERE token_hash=$1",
    [digest(ctx.cookie!.slice('__Host-presession='.length))],
  );
  expect((await call('post', '/auth/login', ctx, { email: user.email, password })).status).toBe(
    403,
  );
  const signed = await signin(user.email);
  expect(
    (await call('post', '/auth/login', signed.ctx, { email: other.email, password })).status,
  ).toBe(409);
  expect(
    (await call('post', '/auth/reauth', signed.ctx, { password: 'wrong synthetic password' }))
      .status,
  ).toBe(401);
  expect((await call('get', '/me', signed.ctx)).body.id).toBe(user.id);
});
it('rejects absolute expiry and credential-version changes independently of idle expiry', async () => {
  const user = await seed();
  const signed = await signin(user.email);
  await owner.query(
    "UPDATE sessions SET absolute_expires_at=now()-interval '1 second' WHERE id=$1",
    [signed.id],
  );
  expect((await call('get', '/me', signed.ctx)).status).toBe(401);
  const next = await signin(user.email);
  await owner.query('UPDATE users SET credential_version=credential_version+1 WHERE id=$1', [
    user.id,
  ]);
  expect((await call('get', '/me', next.ctx)).status).toBe(401);
});
it('recovers a stale browser session into a fresh presession so login remains available after idle expiry', async () => {
  const user = await seed();
  const signed = await signin(user.email);
  await owner.query("UPDATE sessions SET idle_expires_at=now()-interval '1 second' WHERE id=$1", [
    signed.id,
  ]);
  const response = await call('get', '/auth/csrf', signed.ctx);
  expect(response.status).toBe(200);
  const cookies = response.headers['set-cookie'] as unknown as string[];
  expect(cookies.some((x) => x.startsWith('__Host-session=;'))).toBe(true);
  expect(cookies.some((x) => x.startsWith('__Host-presession='))).toBe(true);
  const fresh: Context = {
    ip: signed.ctx.ip,
    cookie: cookies.find((x) => x.startsWith('__Host-presession='))!.split(';')[0],
    csrf: response.body.csrfToken,
  };
  presessions.add(digest(fresh.cookie!.slice('__Host-presession='.length)));
  await signin(user.email, fresh);
});
it('accepts the BFF logout-all route contract and revokes all current user sessions', async () => {
  const user = await seed();
  const first = await signin(user.email);
  const second = await signin(user.email);
  expect((await call('post', '/auth/logout-all', first.ctx, {})).status).toBe(200);
  expect((await call('get', '/me', second.ctx)).status).toBe(401);
});
it('reports DTO validation failures using the planned 422 status', async () => {
  const ctx = await context();
  expect((await call('post', '/auth/login', ctx, { email: 'invalid', password })).status).toBe(422);
});

async function lockSyntheticUser(id: string) {
  const client = await owner.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [id]);
    const result = await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
    let released = false;
    return {
      pid: result.rows[0]!.pid,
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
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
    throw error;
  }
}
async function waitForIdentityLockWaiters(blockerPid: number, expected: number) {
  const deadline = performance.now() + 5000;
  do {
    // Observe the actual lock graph, including waiters queued behind the first waiter.
    const result = await owner.query<{ n: number }>(
      `
      WITH RECURSIVE waiting(pid) AS (
        SELECT pid FROM pg_stat_activity WHERE $1::integer=ANY(pg_blocking_pids(pid))
        UNION
        SELECT a.pid FROM pg_stat_activity a JOIN waiting w ON w.pid=ANY(pg_blocking_pids(a.pid))
      )
      SELECT count(*)::integer AS n FROM pg_stat_activity a JOIN waiting w USING(pid)
      WHERE a.usename='p9_auth' AND a.wait_event_type='Lock'
    `,
      [blockerPid],
    );
    if (result.rows[0]!.n >= expected) return;
    // Event-loop yield only; lock state, rather than elapsed sleep, controls release.
    await new Promise<void>((resolve) => setImmediate(resolve));
  } while (performance.now() < deadline);
  throw new Error(`Expected ${expected} identity transactions in the controlled lock queue`);
}
it('consumes a reset token once when two HTTP requests are queued on the same User lock', async () => {
  const user = await seed();
  const firstSession = await signin(user.email);
  const secondSession = await signin(user.email);
  const recovery = await context();
  expect(
    (await call('post', '/auth/forgot-password', recovery, { email: user.email })).status,
  ).toBe(202);
  const raw = await mailToken(user.email, 'RESET_PASSWORD');
  const blocker = await lockSyntheticUser(user.id);
  const requests: Promise<number>[] = [];
  try {
    requests.push(
      call('post', '/auth/reset-password', recovery, {
        token: raw,
        password: changedPassword,
      }).then((response) => response.status),
    );
    await waitForIdentityLockWaiters(blocker.pid, 1);
    requests.push(
      call('post', '/auth/reset-password', recovery, {
        token: raw,
        password: changedPassword,
      }).then((response) => response.status),
    );
    await waitForIdentityLockWaiters(blocker.pid, 2);
    await blocker.release();
    expect(await Promise.all(requests)).toEqual([200, 400]);
    const state = await owner.query<{ credential_version: number; used: number; active: number }>(
      `
      SELECT u.credential_version,
        (SELECT count(*)::integer FROM one_time_tokens t WHERE t.user_id=u.id AND t.purpose='RESET_PASSWORD' AND t.used_at IS NOT NULL) AS used,
        (SELECT count(*)::integer FROM sessions s WHERE s.user_id=u.id AND s.revoked_at IS NULL) AS active
      FROM users u WHERE u.id=$1
    `,
      [user.id],
    );
    expect(state.rows[0]).toEqual({ credential_version: 2, used: 1, active: 0 });
    expect((await call('get', '/me', firstSession.ctx)).status).toBe(401);
    expect((await call('get', '/me', secondSession.ctx)).status).toBe(401);
  } finally {
    await blocker.release();
    await Promise.allSettled(requests);
  }
}, 15000);
it('serializes logout-all against another session revocation without deadlock or live sessions', async () => {
  const user = await seed();
  const first = await signin(user.email);
  const second = await signin(user.email);
  const blocker = await lockSyntheticUser(user.id);
  const requests: Promise<number>[] = [];
  try {
    requests.push(
      call('post', '/auth/logout-all', first.ctx, {}).then((response) => response.status),
    );
    await waitForIdentityLockWaiters(blocker.pid, 1);
    requests.push(
      call('delete', `/auth/sessions/${first.id}`, second.ctx).then((response) => response.status),
    );
    await waitForIdentityLockWaiters(blocker.pid, 2);
    await blocker.release();
    // Logout-all is deliberately first in the real PG lock queue; the second session is then stale.
    expect(await Promise.all(requests)).toEqual([200, 401]);
    const active = await owner.query<{ n: number }>(
      'SELECT count(*)::integer AS n FROM sessions WHERE user_id=$1 AND revoked_at IS NULL AND idle_expires_at>clock_timestamp() AND absolute_expires_at>clock_timestamp()',
      [user.id],
    );
    expect(active.rows[0]!.n).toBe(0);
    expect((await call('get', '/me', first.ctx)).status).toBe(401);
    expect((await call('get', '/me', second.ctx)).status).toBe(401);
  } finally {
    await blocker.release();
    await Promise.allSettled(requests);
  }
}, 15000);
