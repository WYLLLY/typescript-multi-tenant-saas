import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import {
  ABSOLUTE_MS,
  canonicalIp,
  digest,
  IDLE_MS,
  normalizeEmail,
  opaque,
  RESET_MS,
  VERIFY_MS,
} from '../../apps/api/src/identity/security';
import { LoginInput, parse, RegisterInput } from '../../apps/api/src/identity/http';
describe('identity input and lifetime boundaries', () => {
  it('normalizes only whitespace and casing without provider-specific rewriting', () => {
    expect(normalizeEmail(' Alice+Tag@Example.Test ')).toBe('alice+tag@example.test');
    expect(
      parse(LoginInput, { email: ' Alice@Example.Test ', password: ' password is preserved ' })
        .email,
    ).toBe('alice@example.test');
    expect(
      parse(LoginInput, { email: 'a@example.test', password: ' password is preserved ' }).password,
    ).toBe(' password is preserved ');
  });
  it('bounds passwords and rejects unknown fields', () => {
    for (const password of ['x'.repeat(14), 'x'.repeat(129)])
      expect(() => parse(LoginInput, { email: 'a@example.test', password })).toThrow();
    for (const password of ['x'.repeat(15), 'x'.repeat(128)])
      expect(parse(LoginInput, { email: 'a@example.test', password }).password.length).toBe(
        password.length,
      );
    expect(() =>
      parse(RegisterInput, {
        email: 'a@example.test',
        password: 'x'.repeat(15),
        displayName: 'A',
        role: 'OWNER',
      }),
    ).toThrow();
    expect(() =>
      parse(RegisterInput, { email: 'a@example.test', password: 'x'.repeat(15), displayName: ' ' }),
    ).toThrow();
  });
  it('uses 32 random byte opaque values and fixed hash-only lookup material', () => {
    const a = opaque(),
      b = opaque();
    expect(Buffer.from(a, 'base64url').length).toBe(32);
    expect(a === b).toBe(false);
    expect(digest(a).length).toBe(64);
  });
  it('defines planned absolute, idle and one-time-token lifetimes', () => {
    expect(IDLE_MS).toBe(86400000);
    expect(ABSOLUTE_MS).toBe(7 * IDLE_MS);
    expect(VERIFY_MS).toBe(IDLE_MS);
    expect(RESET_MS).toBe(1800000);
  });
  it('canonicalizes trusted IP forms and gives absent/malformed identities a restrictive shared bucket', () => {
    expect(canonicalIp('2001:0db8:0:0:0:0:0:1')).toBe(canonicalIp('2001:db8::1'));
    expect(canonicalIp('::ffff:127.0.0.1')).toBe('127.0.0.1');
    expect(canonicalIp(undefined)).toBe('unknown');
    expect(canonicalIp('127.0.0.1, 1.1.1.1')).toBe('unknown');
  });
});

describe('password CPU saturation', () => {
  it('returns AUTH_BUSY without orphaned rejections for existing and unknown accounts', () => {
    // A separate real Node process observes unhandledRejection without weakening Vitest's own handler.
    // Calling four hashes synchronously fills all slots before any native work can settle.
    const script = `
      const { hashPassword, verifyPassword } = require(${JSON.stringify(resolve('apps/api/src/identity/security.ts'))});
      let orphaned = 0;
      process.on('unhandledRejection', () => { orphaned++; });
      void (async () => {
        const password = 'synthetic saturation password';
        const encoded = await hashPassword(password);
        const results = {};
        for (const account of ['existing', 'unknown']) {
          const pending = Array.from({ length: 4 }, () => hashPassword(password));
          let status = 0, code = '';
          try { await verifyPassword(account === 'existing' ? encoded : null, password); }
          catch (error) { status = error.getStatus?.() ?? 500; code = error.getResponse?.().code ?? 'UNKNOWN'; }
          await Promise.all(pending);
          await new Promise(resolve => setImmediate(resolve));
          results[account] = { status, code };
        }
        const recoveredExisting = await verifyPassword(encoded, password);
        const recoveredUnknown = await verifyPassword(null, password);
        process.stdout.write(JSON.stringify({ orphaned, results, recoveredExisting, recoveredUnknown }));
      })().catch(() => { process.stderr.write('Synthetic saturation fixture failed'); process.exitCode = 2; });
    `;
    const child = spawnSync(process.execPath, ['--require', 'tsx/cjs', '--eval', script], {
      cwd: process.cwd(),
      encoding: 'utf8',
      timeout: 10000,
    });
    expect(child.error).toBeUndefined();
    expect(child.status).toBe(0);
    expect(child.stderr).toBe('');
    const result = JSON.parse(child.stdout) as {
      orphaned: number;
      recoveredExisting: boolean;
      recoveredUnknown: boolean;
      results: Record<string, { status: number; code: string }>;
    };
    expect(result.results.existing).toEqual({ status: 429, code: 'AUTH_BUSY' });
    expect(result.results.unknown).toEqual({ status: 429, code: 'AUTH_BUSY' });
    expect(result.orphaned).toBe(0);
    expect(result.recoveredExisting).toBe(true);
    expect(result.recoveredUnknown).toBe(false);
  }, 15000);
});
