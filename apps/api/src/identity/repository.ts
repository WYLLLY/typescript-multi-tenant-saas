import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Injectable } from '@nestjs/common';
import { encryptPayload } from '../jobs/encryption';
import { ABSOLUTE_MS, IDLE_MS, digest, opaque, problem } from './security';
import type { AuthenticatedPrincipal } from './types';
export interface UserRow {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  verified_at: Date | null;
  credential_version: number;
}
export interface SessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  csrf_token: string;
  credential_version: number;
  reauthenticated_at: Date | null;
  created_at: Date;
  last_seen_at: Date;
  idle_expires_at: Date;
  absolute_expires_at: Date;
  revoked_at: Date | null;
}
type Tx = Prisma.TransactionClient;
@Injectable()
export class IdentityRepository {
  readonly client: PrismaClient;
  /** Deterministic integration barrier: called after Argon verification and before identity locks. */
  beforeLoginLock?: () => Promise<void>;
  constructor() {
    if (!process.env.AUTH_DATABASE_URL) throw new Error('Missing auth database configuration');
    this.client = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.AUTH_DATABASE_URL, max: 8 }),
    });
  }
  transaction<T>(work: (tx: Tx) => Promise<T>) {
    return this.client.$transaction(work, {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      timeout: 10000,
    });
  }
  async user(email: string) {
    return (await this.client.$queryRaw<UserRow[]>`SELECT * FROM users WHERE email=${email}`)[0];
  }
  async lockUser(tx: Tx, id: string, exclusive = false) {
    if (exclusive) await tx.$queryRaw`SELECT id FROM users WHERE id=${id}::uuid FOR UPDATE`;
    else await tx.$queryRaw`SELECT id FROM users WHERE id=${id}::uuid FOR SHARE`;
    return (await tx.$queryRaw<UserRow[]>`SELECT * FROM users WHERE id=${id}::uuid`)[0];
  }
  async validSession(tx: Tx, p: AuthenticatedPrincipal, update = false) {
    const user = await this.lockUser(tx, p.userId);
    if (update)
      await tx.$queryRaw`SELECT id FROM sessions WHERE id=${p.sessionId}::uuid FOR UPDATE`;
    else await tx.$queryRaw`SELECT id FROM sessions WHERE id=${p.sessionId}::uuid FOR SHARE`;
    const [session] = await tx.$queryRaw<
      SessionRow[]
    >`SELECT * FROM sessions WHERE id=${p.sessionId}::uuid AND user_id=${p.userId}::uuid AND token_hash=${p.tokenHash} AND revoked_at IS NULL AND idle_expires_at>clock_timestamp() AND absolute_expires_at>clock_timestamp()`;
    if (
      !user?.verified_at ||
      !session ||
      session.credential_version !== user.credential_version ||
      p.credentialVersion !== user.credential_version
    )
      problem(401, 'SESSION_INVALID');
    return { user, session };
  }
  async authenticate(token: string): Promise<AuthenticatedPrincipal> {
    if (!/^[\w-]{43}$/.test(token)) problem(401, 'SESSION_INVALID');
    const tokenHash = digest(token);
    const [row] = await this.client.$queryRaw<
      (SessionRow & { email: string; display_name: string })[]
    >`SELECT s.*,u.email,u.display_name FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=${tokenHash} AND s.revoked_at IS NULL AND s.idle_expires_at>clock_timestamp() AND s.absolute_expires_at>clock_timestamp() AND s.credential_version=u.credential_version AND u.verified_at IS NOT NULL`;
    if (!row) problem(401, 'SESSION_INVALID');
    return {
      userId: row.user_id,
      sessionId: row.id,
      publicSessionId: row.id,
      tokenHash,
      credentialVersion: row.credential_version,
      email: row.email,
      displayName: row.display_name,
      csrfToken: row.csrf_token,
      reauthenticatedAt: row.reauthenticated_at,
    };
  }
  async touch(p: AuthenticatedPrincipal) {
    // Separate transaction after request business locks: never upgrades held session SHARE locks.
    await this.client
      .$executeRaw`UPDATE sessions s SET last_seen_at=clock_timestamp(),idle_expires_at=LEAST(s.absolute_expires_at,clock_timestamp()+interval '24 hours') FROM users u WHERE s.id=${p.sessionId}::uuid AND s.user_id=u.id AND s.token_hash=${p.tokenHash} AND s.credential_version=u.credential_version AND s.credential_version=${p.credentialVersion} AND u.verified_at IS NOT NULL AND s.revoked_at IS NULL AND s.idle_expires_at>clock_timestamp() AND s.absolute_expires_at>clock_timestamp() AND s.last_seen_at<clock_timestamp()-interval '5 minutes'`;
  }
  async insertSession(tx: Tx, user: UserRow) {
    const token = opaque(),
      csrfToken = opaque();
    const now = Date.now();
    const [row] = await tx.$queryRaw<
      { id: string }[]
    >`INSERT INTO sessions(token_hash,user_id,credential_version,csrf_token,idle_expires_at,absolute_expires_at) VALUES(${digest(token)},${user.id}::uuid,${user.credential_version},${csrfToken},${new Date(now + IDLE_MS)},${new Date(now + ABSOLUTE_MS)}) RETURNING id`;
    return { token, csrfToken, id: row!.id };
  }
  async enqueue(tx: Tx, user: UserRow, purpose: 'VERIFY_EMAIL' | 'RESET_PASSWORD', ttl: number) {
    const token = opaque(),
      expiresAt = new Date(Date.now() + ttl);
    await tx.$executeRaw`INSERT INTO one_time_tokens(user_id,purpose,token_hash,expires_at,credential_version) VALUES(${user.id}::uuid,${purpose},${digest(token)},${expiresAt},${user.credential_version})`;
    const route = purpose === 'VERIFY_EMAIL' ? 'verify-email' : 'reset-password';
    const payload = encryptPayload({
      to: user.email,
      subject: purpose === 'VERIFY_EMAIL' ? 'Verify your email' : 'Reset your password',
      text: `${process.env.PUBLIC_ORIGIN}/${route}#token=${token}`,
      expiresAt: expiresAt.toISOString(),
    });
    await tx.$executeRaw`INSERT INTO outbox_jobs(kind,encrypted_payload) VALUES('EMAIL',${payload})`;
  }
  async rate(ip: string, account: string | undefined, action: string) {
    const buckets: [string, number][] = [[`ip:${action}:${digest(ip)}`, ip === 'unknown' ? 5 : 30]];
    if (account) buckets.push([`account:${action}:${digest(account)}`, 10]);
    // Deterministic bucket ordering; never hold identity locks while limiting requests.
    const limited = await this.transaction(async (tx) => {
      let overLimit = false;
      for (const [bucket, limit] of buckets.sort(([a], [b]) => a.localeCompare(b))) {
        const [row] = await tx.$queryRaw<
          { attempts: number }[]
        >`INSERT INTO rate_limits(bucket,attempts,reset_at) VALUES(${bucket},1,clock_timestamp()+interval '15 minutes') ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN rate_limits.reset_at<=clock_timestamp() THEN 1 ELSE LEAST(rate_limits.attempts+1,1000000) END,reset_at=CASE WHEN rate_limits.reset_at<=clock_timestamp() THEN clock_timestamp()+interval '15 minutes' ELSE rate_limits.reset_at END RETURNING attempts`;
        overLimit ||= row!.attempts > limit;
      }
      return overLimit;
    });
    // Persist all counters before rejecting the request.
    if (limited) problem(429, 'RATE_LIMITED');
  }
  async onModuleDestroy() {
    await this.client.$disconnect();
  }
}
