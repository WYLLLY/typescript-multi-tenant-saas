import 'dotenv/config';
import { mkdtempSync, readFileSync, rmSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';
import { expect, it } from 'vitest';
import { operationConfig, localDatabase, databaseUrl } from '../../packages/operations/config';
import { createOwnedDatabase, dropOwnedDatabase } from '../../packages/operations/database';
import { operationsDirectory } from '../../packages/operations/archive';
import { migrate } from '../../packages/operations/drill';
import { seedDemo, type DemoPlan } from '../../packages/operations/src/demo';
import { verifyPassword } from '../../apps/api/src/identity/security';

it('seeds private A/B four-role fixtures atomically on a disposable DB and refuses both forms of repeat', async () => {
  const config = operationConfig(),
    target = await createOwnedDatabase(config, 'upgrade'),
    isolated = localDatabase(databaseUrl(config, target), config.dockerContext),
    root = mkdtempSync(join(operationsDirectory(), 'demo-test-')),
    pool = new Pool({ connectionString: isolated.url });
  try {
    await migrate(isolated);
    const env = {
        ...process.env,
        MIGRATOR_DATABASE_URL: isolated.url,
        PUBLIC_ORIGIN: `https://localhost:${config.port === 55439 ? '3443' : '3447'}`,
      },
      result = await seedDemo(env, root),
      receipt = JSON.parse(readFileSync(result.path, 'utf8')) as DemoPlan & { status: string };
    expect(receipt.status).toBe('COMMITTED');
    expect(statSync(result.path).mode & 0o777).toBe(0o600);
    const counts = (
      await pool.query(
        "SELECT (SELECT count(*)::int FROM users) AS users,(SELECT count(*)::int FROM organizations) AS organizations,(SELECT count(*)::int FROM memberships) AS memberships,(SELECT count(*)::int FROM teams) AS teams,(SELECT count(*)::int FROM team_members) AS team_members,(SELECT count(*)::int FROM projects) AS projects,(SELECT count(*)::int FROM tasks) AS tasks,(SELECT count(*)::int FROM comments) AS comments,(SELECT count(*)::int FROM billing_accounts WHERE status='free' AND customer_id IS NULL) AS free,(SELECT count(*)::int FROM sessions) AS sessions",
      )
    ).rows[0];
    expect(counts).toEqual({
      users: 8,
      organizations: 2,
      memberships: 8,
      teams: 4,
      team_members: 12,
      projects: 4,
      tasks: 8,
      comments: 2,
      free: 2,
      sessions: 0,
    });
    expect(
      (await pool.query('SELECT next_task_number FROM organizations')).rows.map(
        (row) => row.next_task_number,
      ),
    ).toEqual([5, 5]);
    const roles = (
      await pool.query(
        "SELECT CASE WHEN o.owner_user_id=m.user_id THEN 'OWNER' ELSE m.role END AS role,count(*)::int AS n FROM memberships m JOIN organizations o ON o.id=m.organization_id GROUP BY 1 ORDER BY 1",
      )
    ).rows;
    expect(roles).toEqual([
      { role: 'ADMIN', n: 2 },
      { role: 'MEMBER', n: 2 },
      { role: 'OWNER', n: 2 },
      { role: 'VIEWER', n: 2 },
    ]);
    for (const org of receipt.organizations)
      for (const account of org.accounts) {
        const row = (
          await pool.query('SELECT password_hash,verified_at FROM users WHERE id=$1', [account.id])
        ).rows[0];
        expect(row.verified_at).toBeTruthy();
        expect(await verifyPassword(row.password_hash, account.password)).toBe(true);
      }
    await expect(seedDemo(env, root)).rejects.toThrow('DEMO_RECEIPT_ALREADY_EXISTS');
    unlinkSync(result.path);
    await expect(seedDemo(env, root)).rejects.toThrow('DEMO_ALREADY_PRESENT');
    expect((await pool.query('SELECT count(*)::int AS n FROM users')).rows[0].n).toBe(8);
    expect(JSON.parse(readFileSync(result.path, 'utf8')).status).toBe('REFUSED');
  } finally {
    await pool.end();
    await dropOwnedDatabase(config, target);
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);
