import { expect, it } from 'vitest';
import { mkdtempSync, rmSync, statSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demoPlan, demoOrigin, demoReceipt, seedDemo } from '../../packages/operations/src/demo';
import { localDatabase } from '../../packages/operations/config';
import { writeExclusive } from '../../packages/operations/archive';
it('plans independent A/B four-role fixtures with unique non-hardcoded credentials', () => {
  const first = demoPlan('https://localhost:3443', new Date('2026-12-04T00:00:00Z')),
    second = demoPlan('https://localhost:3443');
  expect(first.organizations).toHaveLength(2);
  for (const org of first.organizations) {
    expect(org.accounts.map((a) => a.role)).toEqual(['OWNER', 'ADMIN', 'MEMBER', 'VIEWER']);
    expect(org.teams).toHaveLength(2);
    expect(org.projects).toHaveLength(2);
    expect(org.tasks).toHaveLength(4);
    for (const account of org.accounts) {
      expect(account.password).toHaveLength(32);
      expect(account.email.endsWith('@example.test')).toBe(true);
    }
  }
  const accounts = first.organizations.flatMap((o) => o.accounts);
  expect(new Set(accounts.map((a) => a.password)).size).toBe(8);
  expect(new Set(accounts.map((a) => a.email)).size).toBe(8);
  expect(second.organizations[0]!.slug).not.toBe(first.organizations[0]!.slug);
});
it('rejects unsafe profiles and mismatched origins before database construction', async () => {
  const root = mkdtempSync(join(tmpdir(), 'p9-demo-'));
  let connected = false;
  const connect = () => {
      connected = true;
      throw new Error('Must not connect');
    },
    env = {
      APP_MODE: 'local',
      BILLING_MODE: 'simulation',
      MIGRATOR_DATABASE_URL: 'postgresql://p9_migrator:synthetic@127.0.0.1:55439/projet9_local',
      PUBLIC_ORIGIN: 'https://localhost:3443',
    };
  try {
    await expect(
      seedDemo(
        {
          ...env,
          MIGRATOR_DATABASE_URL:
            'postgresql://p9_migrator:synthetic@synthetic.invalid:55439/projet9_local',
        },
        root,
        connect,
      ),
    ).rejects.toThrow('LOCAL_DATABASE_REQUIRED');
    await expect(
      seedDemo({ ...env, PUBLIC_ORIGIN: 'https://synthetic.invalid' }, root, connect),
    ).rejects.toThrow('DEMO_ORIGIN_REFUSED');
    expect(connected).toBe(false);
    expect(demoOrigin(localDatabase(env.MIGRATOR_DATABASE_URL), env.PUBLIC_ORIGIN)).toBe(
      env.PUBLIC_ORIGIN,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
it('refuses repeated seed before any SQL and preserves the existing private receipt', async () => {
  const root = mkdtempSync(join(tmpdir(), 'p9-demo-repeat-')),
    env = {
      APP_MODE: 'local',
      BILLING_MODE: 'simulation',
      MIGRATOR_DATABASE_URL: 'postgresql://p9_migrator:synthetic@127.0.0.1:55439/projet9_local',
      PUBLIC_ORIGIN: 'https://localhost:3443',
    };
  try {
    const receipt = demoReceipt(root);
    writeExclusive(receipt, Buffer.from('original private receipt'));
    await expect(
      seedDemo(env, root, () => {
        throw new Error('No SQL');
      }),
    ).rejects.toThrow('DEMO_RECEIPT_ALREADY_EXISTS');
    expect(readFileSync(receipt).toString()).toBe('original private receipt');
    expect(statSync(receipt).mode & 0o777).toBe(0o600);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
