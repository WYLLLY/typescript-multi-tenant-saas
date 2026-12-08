import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, expect, it } from 'vitest';
import { IdentityRepository } from '../../apps/api/src/identity/repository';
import { digest } from '../../apps/api/src/identity/security';

const identity = new IdentityRepository();
const owner = new Pool({ connectionString: process.env.MIGRATOR_DATABASE_URL });

afterAll(async () => {
  await identity.onModuleDestroy();
  await owner.end();
});

it('commits both policy counters for an admitted and a rejected authentication request', async () => {
  const action = `policy-${randomUUID()}`;
  const ip = '192.0.2.1';
  const email = 'fixture@example.test';
  const ipBucket = `ip:${action}:${digest(ip)}`;
  const accountBucket = `account:${action}:${digest(email)}`;
  const buckets = [ipBucket, accountBucket];
  try {
    await owner.query(
      "INSERT INTO rate_limits(bucket,attempts,reset_at) VALUES($1,9,clock_timestamp()+interval '15 minutes')",
      [accountBucket],
    );
    await expect(identity.rate(ip, email, action)).resolves.toBeUndefined();
    await expect(identity.rate(ip, email, action)).rejects.toMatchObject({ status: 429 });
    const result = await owner.query<{ bucket: string; attempts: number }>(
      'SELECT bucket,attempts FROM rate_limits WHERE bucket=ANY($1::text[])',
      [buckets],
    );
    expect(new Map(result.rows.map(({ bucket, attempts }) => [bucket, attempts]))).toEqual(
      new Map([
        [ipBucket, 2],
        [accountBucket, 11],
      ]),
    );
  } finally {
    await owner.query('DELETE FROM rate_limits WHERE bucket=ANY($1::text[])', [buckets]);
  }
});
