import { createHash, randomBytes } from 'node:crypto';
import { HttpException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { isIP } from 'node:net';
export const IDLE_MS = 24 * 60 * 60 * 1000;
export const ABSOLUTE_MS = 7 * IDLE_MS;
export const VERIFY_MS = IDLE_MS;
export const RESET_MS = 30 * 60 * 1000;
export const normalizeEmail = (email: string) => email.trim().toLowerCase();
export const opaque = () => randomBytes(32).toString('base64url');
export const digest = (token: string) => createHash('sha256').update(token).digest('hex');
export function problem(status: number, code: string): never {
  throw new HttpException({ status, code, title: code.replaceAll('_', ' ') }, status);
}
let active = 0;
async function bounded<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 4) problem(429, 'AUTH_BUSY');
  active++;
  try {
    return await fn();
  } finally {
    active--;
  }
}
export const hashPassword = (password: string) =>
  bounded(() =>
    argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    }),
  );
let dummy: Promise<string> | undefined;
export async function verifyPassword(hash: string | null, password: string) {
  let encoded = hash;
  if (encoded === null) {
    // Every lazily-created dummy promise has an immediate awaiting consumer.
    // Existing accounts never create unrelated CPU work or rejected promises.
    dummy ??= hashPassword(opaque()).catch((error) => {
      dummy = undefined;
      throw error;
    });
    encoded = await dummy;
  }
  return bounded(async () => {
    try {
      return await argon2.verify(encoded, password);
    } catch {
      return false;
    }
  });
}
export function canonicalIp(value: string | undefined) {
  if (!value || !isIP(value)) return 'unknown';
  // WHATWG serializes IPv6 to a unique compressed form; IPv4-mapped variants share IPv4 budget.
  if (value.includes(':')) {
    const normalized = new URL(`http://[${value}]/`).hostname.slice(1, -1);
    if (normalized.startsWith('::ffff:')) {
      const [a, b] = normalized
        .slice(7)
        .split(':')
        .map((x) => parseInt(x, 16));
      if (a !== undefined && b !== undefined) return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
    }
    return normalized;
  }
  return value;
}
