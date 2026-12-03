import { Injectable, Inject, HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { IdentityRepository, type UserRow } from './repository';
import {
  canonicalIp,
  digest,
  hashPassword,
  normalizeEmail,
  opaque,
  problem,
  RESET_MS,
  verifyPassword,
  VERIFY_MS,
} from './security';
import type { AuthenticatedPrincipal } from './types';

export function cookie(req: Request, name: string) {
  const values = (req.headers.cookie ?? '')
    .split(';')
    .map((x) => x.trim())
    .filter((x) => x.startsWith(`${name}=`));
  return values.length === 1 ? values[0]!.slice(name.length + 1) : '';
}
const cookieOptions = { httpOnly: true, secure: true, sameSite: 'lax' as const, path: '/' };
export const clearSession = (res: Response) => res.clearCookie('__Host-session', cookieOptions);
@Injectable()
export class IdentityService {
  constructor(@Inject(IdentityRepository) readonly repository: IdentityRepository) {}
  async principal(req: Request) {
    return this.repository.authenticate(cookie(req, '__Host-session'));
  }
  async csrf(req: Request, res: Response) {
    if (cookie(req, '__Host-session')) {
      try {
        return { csrfToken: (await this.principal(req)).csrfToken };
      } catch (error) {
        if (!(error instanceof HttpException) || error.getStatus() !== 401) throw error;
        clearSession(res);
      }
    }
    const existing = cookie(req, '__Host-presession');
    if (existing) {
      const [row] = await this.repository.client.$queryRaw<
        { csrf_token: string }[]
      >`SELECT csrf_token FROM presessions WHERE token_hash=${digest(existing)} AND expires_at>clock_timestamp()`;
      if (row) return { csrfToken: row.csrf_token };
    }
    await this.repository.rate(canonicalIp(req.get('X-BFF-Client-IP')), undefined, 'csrf');
    const token = opaque(),
      csrfToken = opaque();
    await this.repository.client
      .$executeRaw`INSERT INTO presessions(token_hash,csrf_token,expires_at) VALUES(${digest(token)},${csrfToken},clock_timestamp()+interval '30 minutes')`;
    res.cookie('__Host-presession', token, { ...cookieOptions, maxAge: 30 * 60 * 1000 });
    return { csrfToken };
  }
  async requireCsrf(req: Request, p?: AuthenticatedPrincipal) {
    let expected = p?.csrfToken;
    if (!expected && cookie(req, '__Host-session'))
      expected = (await this.principal(req)).csrfToken;
    if (!expected) {
      const token = cookie(req, '__Host-presession');
      if (!/^[\w-]{43}$/.test(token)) problem(403, 'CSRF_INVALID');
      const [row] = await this.repository.client.$queryRaw<
        { csrf_token: string }[]
      >`SELECT csrf_token FROM presessions WHERE token_hash=${digest(token)} AND expires_at>clock_timestamp()`;
      expected = row?.csrf_token;
    }
    const supplied = req.get('X-CSRF-Token') ?? '';
    const suppliedBytes = Buffer.from(supplied);
    const expectedBytes = Buffer.from(expected ?? '');
    if (
      !expected ||
      suppliedBytes.length !== expectedBytes.length ||
      !timingSafeEqual(suppliedBytes, expectedBytes)
    )
      problem(403, 'CSRF_INVALID');
  }
  async limit(req: Request, action: string, email?: string) {
    await this.repository.rate(canonicalIp(req.get('X-BFF-Client-IP')), email, action);
  }
  async register(req: Request, input: { email: string; displayName: string; password: string }) {
    const email = normalizeEmail(input.email);
    await this.limit(req, 'register', email);
    // Hash even for an existing account to retain the same public path/cost.
    const hash = await hashPassword(input.password);
    await this.repository.transaction(async (tx) => {
      const [user] = await tx.$queryRaw<
        UserRow[]
      >`INSERT INTO users(email,display_name,password_hash) VALUES(${email},${input.displayName},${hash}) ON CONFLICT(email) DO NOTHING RETURNING *`;
      if (user) await this.repository.enqueue(tx, user, 'VERIFY_EMAIL', VERIFY_MS);
    });
    return { message: 'If the request is eligible, an email will be sent.' };
  }
  async verify(req: Request, token: string) {
    await this.limit(req, 'verify');
    await this.repository.transaction(async (tx) => {
      const [candidate] = await tx.$queryRaw<
        { user_id: string }[]
      >`SELECT user_id FROM one_time_tokens WHERE token_hash=${digest(token)} AND purpose='VERIFY_EMAIL'`;
      if (!candidate) problem(400, 'TOKEN_INVALID');
      const user = await this.repository.lockUser(tx, candidate.user_id, true);
      const used =
        await tx.$executeRaw`UPDATE one_time_tokens SET used_at=clock_timestamp() WHERE token_hash=${digest(token)} AND purpose='VERIFY_EMAIL' AND used_at IS NULL AND expires_at>clock_timestamp() AND credential_version=${user!.credential_version}`;
      if (!used) problem(400, 'TOKEN_INVALID');
      await tx.$executeRaw`UPDATE users SET verified_at=COALESCE(verified_at,clock_timestamp()) WHERE id=${user!.id}::uuid`;
    });
    return { verified: true };
  }
  async login(req: Request, res: Response, input: { email: string; password: string }) {
    if (cookie(req, '__Host-session')) {
      await this.principal(req);
      problem(409, 'LOGOUT_REQUIRED');
    }
    const email = normalizeEmail(input.email);
    await this.limit(req, 'login', email);
    const candidate = await this.repository.user(email);
    const valid = await verifyPassword(candidate?.password_hash ?? null, input.password);
    if (!valid || !candidate?.verified_at) problem(401, 'CREDENTIALS_INVALID');
    await this.repository.beforeLoginLock?.();
    const session = await this.repository.transaction(async (tx) => {
      const user = await this.repository.lockUser(tx, candidate.id);
      if (
        !user?.verified_at ||
        user.password_hash !== candidate.password_hash ||
        user.credential_version !== candidate.credential_version
      )
        problem(401, 'CREDENTIALS_INVALID');
      return this.repository.insertSession(tx, user);
    });
    res.cookie('__Host-session', session.token, {
      ...cookieOptions,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.clearCookie('__Host-presession', cookieOptions);
    return {
      user: { id: candidate.id, email: candidate.email, displayName: candidate.display_name },
      publicSessionId: session.id,
    };
  }
  async forgot(req: Request, emailInput: string) {
    const email = normalizeEmail(emailInput);
    await this.limit(req, 'forgot', email);
    const candidate = await this.repository.user(email);
    if (candidate)
      await this.repository.transaction(async (tx) => {
        const user = await this.repository.lockUser(tx, candidate.id);
        if (user?.verified_at) await this.repository.enqueue(tx, user, 'RESET_PASSWORD', RESET_MS);
      });
    return { message: 'If the request is eligible, an email will be sent.' };
  }
  async reset(req: Request, token: string, password: string) {
    await this.limit(req, 'reset');
    // Reject invalid tokens before expensive work; recheck every property under User UPDATE.
    const [candidate] = await this.repository.client.$queryRaw<
      { user_id: string }[]
    >`SELECT user_id FROM one_time_tokens WHERE token_hash=${digest(token)} AND purpose='RESET_PASSWORD' AND used_at IS NULL AND expires_at>clock_timestamp()`;
    if (!candidate) problem(400, 'TOKEN_INVALID');
    const hash = await hashPassword(password);
    await this.repository.transaction(async (tx) => {
      const user = await this.repository.lockUser(tx, candidate.user_id, true);
      const used =
        await tx.$executeRaw`UPDATE one_time_tokens SET used_at=clock_timestamp() WHERE token_hash=${digest(token)} AND purpose='RESET_PASSWORD' AND used_at IS NULL AND expires_at>clock_timestamp() AND credential_version=${user!.credential_version}`;
      if (!used) problem(400, 'TOKEN_INVALID');
      await tx.$executeRaw`UPDATE users SET password_hash=${hash},credential_version=credential_version+1 WHERE id=${user!.id}::uuid`;
      await tx.$executeRaw`UPDATE sessions SET revoked_at=clock_timestamp() WHERE user_id=${user!.id}::uuid AND revoked_at IS NULL`;
    });
    return { reset: true };
  }
  me(p: AuthenticatedPrincipal) {
    return {
      id: p.userId,
      email: p.email,
      displayName: p.displayName,
      publicSessionId: p.publicSessionId,
    };
  }
  async sessions(p: AuthenticatedPrincipal) {
    return this.repository.transaction(async (tx) => {
      await this.repository.validSession(tx, p);
      const rows = await tx.$queryRaw<
        { id: string; created_at: Date; last_seen_at: Date }[]
      >`SELECT id,created_at,last_seen_at FROM sessions WHERE user_id=${p.userId}::uuid AND credential_version=${p.credentialVersion} AND revoked_at IS NULL AND idle_expires_at>clock_timestamp() AND absolute_expires_at>clock_timestamp() ORDER BY created_at,id`;
      return {
        items: rows.map((x) => ({
          id: x.id,
          createdAt: x.created_at,
          lastSeenAt: x.last_seen_at,
          current: x.id === p.sessionId,
        })),
      };
    });
  }
  async logout(p: AuthenticatedPrincipal, all: boolean) {
    await this.repository.transaction(async (tx) => {
      // All-session mutations acquire exclusive User first, avoiding cross-session lock inversions.
      if (all) await this.repository.lockUser(tx, p.userId, true);
      await this.repository.validSession(tx, p, true);
      if (all)
        await tx.$executeRaw`UPDATE sessions SET revoked_at=clock_timestamp() WHERE user_id=${p.userId}::uuid AND revoked_at IS NULL`;
      else
        await tx.$executeRaw`UPDATE sessions SET revoked_at=clock_timestamp() WHERE id=${p.sessionId}::uuid`;
    });
    return { loggedOut: true };
  }
  async revoke(p: AuthenticatedPrincipal, id: string) {
    await this.repository.transaction(async (tx) => {
      await this.repository.lockUser(tx, p.userId, true);
      await this.repository.validSession(tx, p, true);
      const changed =
        await tx.$executeRaw`UPDATE sessions SET revoked_at=clock_timestamp() WHERE id=${id}::uuid AND user_id=${p.userId}::uuid AND revoked_at IS NULL`;
      if (!changed) problem(404, 'NOT_FOUND');
    });
    return { revoked: true };
  }
  async reauth(req: Request, p: AuthenticatedPrincipal, password: string) {
    await this.limit(req, 'reauth', p.email);
    const candidate = await this.repository.user(p.email);
    if (!(await verifyPassword(candidate?.password_hash ?? null, password)))
      problem(401, 'CREDENTIALS_INVALID');
    await this.repository.transaction(async (tx) => {
      const { user } = await this.repository.validSession(tx, p, true);
      if (
        user.password_hash !== candidate!.password_hash ||
        user.credential_version !== candidate!.credential_version
      )
        problem(401, 'SESSION_INVALID');
      await tx.$executeRaw`UPDATE sessions SET reauthenticated_at=clock_timestamp() WHERE id=${p.sessionId}::uuid`;
    });
    return { reauthenticated: true };
  }
}
