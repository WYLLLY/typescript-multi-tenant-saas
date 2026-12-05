import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Pool } from 'pg';
import { TenantDatabase } from '../../apps/api/src/database/tenant-database';
import {
  operationsDirectory,
  backupKey,
  createBackupKey,
  writeExclusive,
  artifactPath,
  readPrivate,
  MAX_BACKUP_BYTES,
} from './archive';
import {
  backupDatabase,
  restoreDatabase,
  createOwnedDatabase,
  dropOwnedDatabase,
} from './database';
import { databaseUrl, localDatabase, type LocalDatabase } from './config';
export async function migrate(config: LocalDatabase, count?: number, root = process.cwd()) {
  const directory = join(
      operationsDirectory(root),
      `migrations_${randomBytes(12).toString('hex')}`,
    ),
    source = resolve(root, 'prisma/migrations');
  mkdirSync(directory, { mode: 0o700 });
  try {
    const names = readdirSync(source)
        .filter((name) => /^\d{12}_/.test(name))
        .sort(),
      selected = names.slice(0, count ?? names.length),
      migrations = join(directory, 'migrations');
    mkdirSync(migrations, { mode: 0o700 });
    cpSync(join(source, 'migration_lock.toml'), join(migrations, 'migration_lock.toml'));
    for (const name of selected)
      cpSync(join(source, name), join(migrations, name), { recursive: true });
    const file = join(directory, 'prisma.config.ts');
    writeFileSync(
      file,
      `import {defineConfig} from 'prisma/config';export default defineConfig({schema:${JSON.stringify(resolve(root, 'prisma/schema.prisma'))},migrations:{path:${JSON.stringify(migrations)}},datasource:{url:process.env.MIGRATOR_DATABASE_URL!}});`,
      { mode: 0o600 },
    );
    await new Promise<void>((done, reject) => {
      const child = spawn(
        process.execPath,
        [
          resolve(root, 'node_modules/prisma/build/index.js'),
          'migrate',
          'deploy',
          '--config',
          file,
        ],
        {
          cwd: root,
          env: {
            PATH: process.env.PATH,
            HOME: process.env.HOME,
            MIGRATOR_DATABASE_URL: config.url,
            CHECKPOINT_DISABLE: '1',
            PRISMA_HIDE_UPDATE_MESSAGE: '1',
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      child.stdout.resume();
      child.stderr.resume();
      const timeout = setTimeout(() => {
        child.kill();
        reject(new Error('LOCAL_MIGRATION_FAILED'));
      }, 60000);
      timeout.unref();
      child.on('error', () => {
        clearTimeout(timeout);
        reject(new Error('LOCAL_MIGRATION_FAILED'));
      });
      child.on('close', (code) => {
        clearTimeout(timeout);
        if (code === 0) done();
        else reject(new Error('LOCAL_MIGRATION_FAILED'));
      });
    });
    return selected.map((name) => ({
      name,
      checksum: createHash('sha256')
        .update(readFileSync(join(source, name, 'migration.sql')))
        .digest('hex'),
    }));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
export async function history(pool: Pool) {
  return (
    await pool.query<{
      migration_name: string;
      checksum: string;
      finished_at: Date | null;
      rolled_back_at: Date | null;
      id: string;
    }>(
      'SELECT id,migration_name,checksum,finished_at,rolled_back_at FROM _prisma_migrations ORDER BY migration_name',
    )
  ).rows;
}
export async function seed(pool: Pool) {
  const userA = randomUUID(),
    userB = randomUUID(),
    orgA = randomUUID(),
    orgB = randomUUID(),
    teamA = randomUUID(),
    teamB = randomUUID(),
    projectA = randomUUID(),
    projectB = randomUUID(),
    taskA = randomUUID(),
    auditId = randomUUID();
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET CONSTRAINTS ALL DEFERRED');
    for (const [user, org, team, project] of [
      [userA, orgA, teamA, projectA],
      [userB, orgB, teamB, projectB],
    ]) {
      await c.query(
        "INSERT INTO users(id,email,display_name,password_hash,verified_at) VALUES($1,$2,'Synthetic restore actor','not-login',clock_timestamp())",
        [user, `restore-${user}@example.test`],
      );
      await c.query(
        "INSERT INTO organizations(id,name,slug,owner_user_id) VALUES($1,'Synthetic restore organization',$2,$3)",
        [org, `restore-${org}`, user],
      );
      await c.query("INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'ADMIN')", [
        org,
        user,
      ]);
      await c.query(
        "INSERT INTO teams(id,organization_id,name) VALUES($1,$2,'Synthetic restore team')",
        [team, org],
      );
      await c.query('INSERT INTO team_members(organization_id,team_id,user_id) VALUES($1,$2,$3)', [
        org,
        team,
        user,
      ]);
      await c.query(
        "INSERT INTO projects(id,organization_id,team_id,title) VALUES($1,$2,$3,'Synthetic preserved project')",
        [project, org, team],
      );
      await c.query('INSERT INTO billing_accounts(organization_id) VALUES($1)', [org]);
    }
    await c.query(
      "INSERT INTO tasks(id,organization_id,team_id,project_id,number,title,created_by_user_id,assignee_user_id) VALUES($1,$2,$3,$4,1,'Synthetic preserved task',$5,$5)",
      [taskA, orgA, teamA, projectA, userA],
    );
    await c.query(
      "INSERT INTO audit_events(id,organization_id,actor_type,actor_id,action,resource_type,resource_id) VALUES($1,$2,'USER',$3,'task.created','task',$4)",
      [auditId, orgA, userA, taskA],
    );
    await c.query('COMMIT');
  } catch {
    await c.query('ROLLBACK');
    throw new Error('SYNTHETIC_SEED_FAILED');
  } finally {
    c.release();
  }
  return { userA, userB, orgA, orgB, teamA, teamB, projectA, projectB, taskA, auditId };
}
export async function fingerprint(pool: Pool) {
  const tables = (
      await pool.query<{ tablename: string }>(
        "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
      )
    ).rows,
    result: Record<string, string> = {};
  for (const { tablename } of tables) {
    if (!/^[a-z_]+$/.test(tablename)) throw new Error('SCHEMA_UNEXPECTED');
    result[tablename] = (
      await pool.query<{ hash: string }>(
        `SELECT encode(sha256(convert_to(COALESCE(string_agg(to_jsonb(t)::text,E'\\n' ORDER BY to_jsonb(t)::text),''),'UTF8')),'hex') AS hash FROM public."${tablename}" t`,
      )
    ).rows[0]!.hash;
  }
  return result;
}
export async function schemaFingerprint(pool: Pool) {
  return (
    await pool.query<{ state: unknown }>(
      `SELECT jsonb_build_object(
        'relations',(SELECT jsonb_agg(jsonb_build_array(c.relname,pg_get_userbyid(c.relowner),c.relrowsecurity,c.relforcerowsecurity,c.relacl::text) ORDER BY c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN('r','p')),
        'columns',(SELECT jsonb_agg(jsonb_build_array(c.relname,a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attacl::text,pg_get_expr(d.adbin,d.adrelid)) ORDER BY c.relname,a.attnum) FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum WHERE n.nspname='public' AND c.relkind IN('r','p') AND a.attnum>0 AND NOT a.attisdropped),
        'policies',(SELECT jsonb_agg(jsonb_build_array(c.relname,p.polname,p.polcmd,p.polpermissive,(SELECT array_agg(CASE WHEN r=0 THEN 'PUBLIC' ELSE pg_get_userbyid(r) END ORDER BY r) FROM unnest(p.polroles) r),pg_get_expr(p.polqual,p.polrelid),pg_get_expr(p.polwithcheck,p.polrelid)) ORDER BY c.relname,p.polname) FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'),
        'constraints',(SELECT jsonb_agg(jsonb_build_array(c.conname,c.conrelid::regclass::text,pg_get_constraintdef(c.oid)) ORDER BY c.conname,c.conrelid::regclass::text) FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='public'),
        'helpers',(SELECT jsonb_agg(jsonb_build_array(p.oid::regprocedure::text,pg_get_userbyid(p.proowner),p.prosecdef,p.proconfig,p.proacl::text,pg_get_functiondef(p.oid)) ORDER BY p.oid::regprocedure::text) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind IN('f','p') AND NOT EXISTS(SELECT 1 FROM pg_depend dep WHERE dep.classid='pg_proc'::regclass AND dep.objid=p.oid AND dep.deptype='e'))
      ) AS state`,
    )
  ).rows[0]!.state;
}
export async function seededProjection(pool: Pool, fixture: Awaited<ReturnType<typeof seed>>) {
  return (
    await pool.query<{ state: unknown }>(
      `SELECT jsonb_build_object(
    'users',(SELECT jsonb_agg(jsonb_build_array(id,email,display_name) ORDER BY id) FROM users WHERE id=ANY($1::uuid[])),
    'organizations',(SELECT jsonb_agg(jsonb_build_array(id,name,slug,owner_user_id) ORDER BY id) FROM organizations WHERE id=ANY($2::uuid[])),
    'memberships',(SELECT jsonb_agg(jsonb_build_array(organization_id,user_id,role) ORDER BY organization_id,user_id) FROM memberships WHERE organization_id=ANY($2::uuid[])),
    'teams',(SELECT jsonb_agg(jsonb_build_array(id,organization_id,name,archived_at) ORDER BY id) FROM teams WHERE id=ANY($3::uuid[])),
    'projects',(SELECT jsonb_agg(jsonb_build_array(id,organization_id,team_id,title,description,archived_at) ORDER BY id) FROM projects WHERE id=ANY($4::uuid[])),
    'task',(SELECT jsonb_build_array(id,organization_id,team_id,project_id,number,title,description,status,priority,due_date,assignee_user_id,created_by_user_id,deleted_at,created_at) FROM tasks WHERE id=$5::uuid),
    'audit',(SELECT jsonb_build_array(id,organization_id,actor_type,actor_id,action,resource_type,resource_id,summary,request_id,created_at) FROM audit_events WHERE id=$6::uuid)
  ) AS state`,
      [
        [fixture.userA, fixture.userB],
        [fixture.orgA, fixture.orgB],
        [fixture.teamA, fixture.teamB],
        [fixture.projectA, fixture.projectB],
        fixture.taskA,
        fixture.auditId,
      ],
    )
  ).rows[0]!.state;
}
function roleUrl(config: LocalDatabase, role: string) {
  if (!['TENANT', 'AUTH', 'BILLING', 'QUEUE', 'WEBHOOK', 'SIMULATOR'].includes(role))
    throw new Error('ROLE_REFUSED');
  const password = process.env[`${role}_DB_PASSWORD`];
  if (!password || !/^[a-f0-9]{64}$/.test(password))
    throw new Error('LOCAL_ROLE_CONFIGURATION_REQUIRED');
  const url = new URL(config.url);
  url.username = `p9_${role.toLowerCase()}`;
  url.password = password;
  return url.toString();
}
export async function verifyRuntime(
  config: LocalDatabase,
  fixture: Awaited<ReturnType<typeof seed>>,
) {
  const tenant = new TenantDatabase(roleUrl(config, 'TENANT'), 1);
  try {
    if (!(await tenant.readiness())) throw new Error('RESTORED_READINESS_FAILED');
    for (const [user, org, project] of [
      [fixture.userA, fixture.orgA, fixture.projectA],
      [fixture.userB, fixture.orgB, fixture.projectB],
    ]) {
      const rows = await tenant.run(
        user!,
        org!,
        false,
        (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM projects ORDER BY id`,
      );
      if (rows.length !== 1 || rows[0]?.id !== project)
        throw new Error('RESTORED_TENANT_ISOLATION_FAILED');
    }
    let refused = false;
    try {
      await tenant.run(
        fixture.userA,
        fixture.orgB,
        false,
        (tx) => tx.$queryRaw`SELECT id FROM projects`,
      );
    } catch {
      refused = true;
    }
    if (!refused) throw new Error('RESTORED_TENANT_ISOLATION_FAILED');
  } finally {
    await tenant.close();
  }
  const noContext = new Pool({ connectionString: roleUrl(config, 'TENANT'), max: 1 });
  try {
    const connection = await noContext.connect();
    try {
      for (const [user, org, project] of [
        [fixture.userA, fixture.orgA, fixture.projectA],
        [fixture.userB, fixture.orgB, fixture.projectB],
      ]) {
        await connection.query('BEGIN');
        await connection.query(
          "SELECT set_config('app.user_id',$1,true),set_config('app.organization_id',$2,true)",
          [user, org],
        );
        const rows = (await connection.query<{ id: string }>('SELECT id FROM projects')).rows;
        if (rows.length !== 1 || rows[0]?.id !== project) throw new Error('RESTORED_CONTEXT_LEAK');
        await connection.query('COMMIT');
        if ((await connection.query('SELECT id FROM projects')).rowCount !== 0)
          throw new Error('RESTORED_CONTEXT_LEAK');
      }
    } finally {
      await connection.query('ROLLBACK');
      connection.release();
    }
    if ((await noContext.query('SELECT id FROM projects')).rowCount !== 0)
      throw new Error('RESTORED_CONTEXT_LEAK');
  } finally {
    await noContext.end();
  }
  for (const [role, query] of [
    ['BILLING', 'SELECT id FROM projects'],
    ['QUEUE', 'SELECT id FROM users'],
    ['WEBHOOK', 'SELECT id FROM webhook_inbox'],
    ['SIMULATOR', 'SELECT organization_id FROM billing_accounts'],
  ]) {
    const pool = new Pool({ connectionString: roleUrl(config, role!) });
    try {
      let refused = false;
      try {
        await pool.query(query!);
      } catch (error) {
        refused = (error as { code?: string }).code === '42501';
      }
      if (!refused) throw new Error('RESTORED_ROLE_ISOLATION_FAILED');
    } finally {
      await pool.end();
    }
  }
  const admin = new Pool({ connectionString: config.url });
  try {
    const c = await admin.connect();
    try {
      await c.query('BEGIN');
      let refused = false;
      try {
        await c.query('UPDATE tasks SET project_id=$2 WHERE id=$1', [
          fixture.taskA,
          fixture.projectB,
        ]);
      } catch (error) {
        refused = (error as { code?: string }).code === '23503';
      }
      await c.query('ROLLBACK');
      if (!refused) throw new Error('RESTORED_COMPOSITE_CONSTRAINT_FAILED');
    } finally {
      c.release();
    }
  } finally {
    await admin.end();
  }
}
export async function migrationRestoreDrill(config: LocalDatabase, root = process.cwd()) {
  const started = performance.now(),
    upgrade = await createOwnedDatabase(config, 'upgrade'),
    upgraded = localDatabase(databaseUrl(config, upgrade), config.dockerContext);
  let restored: string | undefined;
  try {
    const prefix = await migrate(upgraded, 4, root),
      source = new Pool({ connectionString: upgraded.url });
    let fixture: Awaited<ReturnType<typeof seed>>,
      data: Awaited<ReturnType<typeof fingerprint>>,
      schema: unknown,
      migrationCount: number;
    try {
      if (
        (await source.query('SHOW server_version_num')).rows[0].server_version_num.slice(0, 2) !==
        '18'
      )
        throw new Error('POSTGRES18_REQUIRED');
      fixture = await seed(source);
      const originalFixtures = await seededProjection(source, fixture);
      const before = await history(source);
      if (before.length !== prefix.length) throw new Error('MIGRATION_PREFIX_FAILED');
      const all = await migrate(upgraded, undefined, root),
        after = await history(source);
      migrationCount = all.length;
      if (
        after.length !== all.length ||
        after.some(
          (row, i) =>
            row.migration_name !== all[i]?.name ||
            row.checksum !== all[i]?.checksum ||
            !row.finished_at ||
            row.rolled_back_at,
        ) ||
        before.some(
          (row) => !after.some((next) => next.id === row.id && next.checksum === row.checksum),
        )
      )
        throw new Error('MIGRATION_CHECKSUM_FAILED');
      if (
        JSON.stringify(await seededProjection(source, fixture)) !== JSON.stringify(originalFixtures)
      )
        throw new Error('UPGRADE_FIXTURE_PRESERVATION_FAILED');
      await migrate(upgraded, undefined, root);
      if (JSON.stringify(await history(source)) !== JSON.stringify(after))
        throw new Error('MIGRATION_IDEMPOTENCY_FAILED');
      data = await fingerprint(source);
      schema = await schemaFingerprint(source);
    } finally {
      await source.end();
    }
    try {
      createBackupKey(root);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    const key = backupKey(root);
    let dumpMs: number, restoreMs: number, bytes: number, archiveName: string;
    try {
      const backup = await backupDatabase(upgraded, key);
      dumpMs = backup.elapsedMs;
      bytes = backup.dumpBytes;
      archiveName = `backup_${randomBytes(12).toString('hex')}.p9backup`;
      writeExclusive(artifactPath(archiveName, root), backup.archive);
      const result = await restoreDatabase(
        config,
        readPrivate(artifactPath(archiveName, root), MAX_BACKUP_BYTES + 2048),
        key,
      );
      restored = result.target;
      restoreMs = result.elapsedMs;
    } finally {
      key.fill(0);
    }
    const restoredConfig = localDatabase(databaseUrl(config, restored), config.dockerContext),
      pool = new Pool({ connectionString: restoredConfig.url }),
      verifyStart = performance.now();
    try {
      if (
        JSON.stringify(await fingerprint(pool)) !== JSON.stringify(data) ||
        JSON.stringify(await schemaFingerprint(pool)) !== JSON.stringify(schema)
      )
        throw new Error('RESTORED_FINGERPRINT_FAILED');
    } finally {
      await pool.end();
    }
    await verifyRuntime(restoredConfig, fixture);
    return {
      profile: 'LOCAL_SIMULATION_ONLY' as const,
      pgMajor: 18,
      prefixMigrations: prefix.length,
      migrations: migrationCount,
      dumpBytes: bytes,
      maximumBytes: MAX_BACKUP_BYTES,
      dumpMs,
      restoreMs,
      verifyMs: performance.now() - verifyStart,
      totalMs: performance.now() - started,
      archive: archiveName,
      dataAndSchemaMatch: true,
      upgradePreservedFixtures: true,
      runtimeIsolation: true,
      readiness: true,
    };
  } finally {
    if (restored) await dropOwnedDatabase(config, restored);
    await dropOwnedDatabase(config, upgrade);
  }
}
