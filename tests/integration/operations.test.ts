import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { Pool } from 'pg';
import { operationConfig, localDatabase, databaseUrl } from '../../packages/operations/config';
import { encryptArchive } from '../../packages/operations/archive';
import {
  createOwnedDatabase,
  createDatabase,
  dropOwnedDatabase,
  restoreDatabase,
} from '../../packages/operations/database';
import {
  migrationRestoreDrill,
  history,
  migrate,
  schemaFingerprint,
  seed,
  seededProjection,
} from '../../packages/operations/drill';
const config = operationConfig(),
  database = new Pool({ connectionString: config.url });
afterAll(() => database.end());
async function databases() {
  return (
    await database.query<{ datname: string }>(
      "SELECT datname FROM pg_database WHERE datname LIKE 'projet9%' ORDER BY datname",
    )
  ).rows.map((row) => row.datname);
}
async function roles() {
  return (
    await database.query(
      "SELECT rolname,rolsuper,rolbypassrls,rolcanlogin,rolconfig FROM pg_roles WHERE rolname LIKE 'p9_%' ORDER BY rolname",
    )
  ).rows;
}
it('rejects wrong-key, tampered and truncated archives before creating any restore database', async () => {
  const before = await databases(),
    key = randomBytes(32),
    archive = encryptArchive(
      Buffer.from('PGDMP synthetic incomplete fixture'),
      key,
      'projet9_local',
    ),
    tampered = Buffer.from(archive);
  tampered[tampered.length - 17] ^= 1;
  for (const [data, secret] of [
    [archive, randomBytes(32)],
    [tampered, key],
    [archive.subarray(0, -1), key],
  ])
    await expect(restoreDatabase(config, data!, secret!)).rejects.toThrow(
      'BACKUP_AUTHENTICATION_FAILED',
    );
  expect(await databases()).toEqual(before);
});
it('refuses existing restore targets and cleanup outside the process-owned minted set', async () => {
  const target = await createOwnedDatabase(config, 'restore');
  try {
    await expect(
      dropOwnedDatabase({ ...config, port: config.port === 55439 ? 55449 : 55439 }, target),
    ).rejects.toThrow('DATABASE_CLEANUP_REFUSED');
    await expect(createDatabase(config, target)).rejects.toThrow('RESTORE_TARGET_EXISTS');
    await expect(createDatabase(config, 'projet9_local')).rejects.toThrow('RESTORE_TARGET_REFUSED');
    await expect(dropOwnedDatabase(config, 'projet9_local')).rejects.toThrow(
      'DATABASE_CLEANUP_REFUSED',
    );
    await expect(
      dropOwnedDatabase(config, 'projet9_m7_restore_aaaaaaaaaaaaaaaaaaaaaaaa'),
    ).rejects.toThrow('DATABASE_CLEANUP_REFUSED');
    expect(await databases()).toContain(target);
  } finally {
    await dropOwnedDatabase(config, target);
  }
});
it('cleans only its newly minted target when an authenticated but invalid PG archive fails restoration', async () => {
  const before = await databases(),
    key = randomBytes(32),
    archive = encryptArchive(
      Buffer.from('PGDMP synthetic incomplete fixture'),
      key,
      'projet9_local',
    );
  await expect(restoreDatabase(config, archive, key)).rejects.toThrow('LOCAL_RESTORE_FAILED');
  expect(await databases()).toEqual(before);
});
it('detects changed policy definitions, column privileges and helper bodies in the restore schema proof', async () => {
  const target = await createOwnedDatabase(config, 'upgrade'),
    isolated = localDatabase(databaseUrl(config, target), config.dockerContext),
    pool = new Pool({ connectionString: isolated.url });
  try {
    await migrate(isolated);
    const original = await schemaFingerprint(pool);
    await pool.query('ALTER POLICY tenant ON projects USING(false)');
    const policy = await schemaFingerprint(pool);
    expect(policy).not.toEqual(original);
    await pool.query('REVOKE UPDATE(checkout_operation_id) ON billing_accounts FROM p9_tenant');
    const column = await schemaFingerprint(pool);
    expect(column).not.toEqual(policy);
    await pool.query(
      'CREATE OR REPLACE FUNCTION public.billing_customer_org(customer text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT NULL::uuid $$',
    );
    expect(await schemaFingerprint(pool)).not.toEqual(column);
    const fixture = await seed(pool),
      before = await seededProjection(pool, fixture);
    await pool.query("UPDATE audit_events SET action='synthetic.changed' WHERE id=$1", [
      fixture.auditId,
    ]);
    expect(await seededProjection(pool, fixture)).not.toEqual(before);
    const auditChanged = await seededProjection(pool, fixture);
    await pool.query("UPDATE tasks SET title='Synthetic changed task' WHERE id=$1", [
      fixture.taskA,
    ]);
    expect(await seededProjection(pool, fixture)).not.toEqual(auditChanged);
  } finally {
    await pool.end();
    await dropOwnedDatabase(config, target);
  }
}, 30000);
it('upgrades actual historical migrations, preserves checksums/idempotency and verifies encrypted PG18 restore with real runtime roles', async () => {
  const before = await databases(),
    roleState = await roles(),
    sourceHistory = await history(database),
    report = await migrationRestoreDrill(config);
  expect(report).toMatchObject({
    profile: 'LOCAL_SIMULATION_ONLY',
    pgMajor: 18,
    prefixMigrations: 4,
    migrations: 11,
    dataAndSchemaMatch: true,
    upgradePreservedFixtures: true,
    runtimeIsolation: true,
    readiness: true,
  });
  expect(report.dumpBytes).toBeGreaterThan(1000);
  expect(report.dumpBytes).toBeLessThanOrEqual(64 * 1024 * 1024);
  expect(report.dumpMs).toBeGreaterThan(0);
  expect(report.restoreMs).toBeGreaterThan(0);
  expect(report.verifyMs).toBeGreaterThan(0);
  expect(await databases()).toEqual(before);
  expect(await roles()).toEqual(roleState);
  expect(await history(database)).toEqual(sourceHistory);
  process.stdout.write(JSON.stringify({ operationsDrill: report }) + '\n');
}, 90000);
