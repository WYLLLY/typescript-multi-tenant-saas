import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { MAX_BACKUP_BYTES, decryptArchive, encryptArchive } from './archive';
import { databaseUrl, TARGET, type LocalDatabase } from './config';
function dockerTool(
  context: LocalDatabase['dockerContext'],
  args: string[],
  input?: Buffer,
  maximum = MAX_BACKUP_BYTES,
) {
  return new Promise<Buffer>((resolve, reject) => {
    const child = spawn('docker', ['--context', context, ...args], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH, HOME: process.env.HOME, DOCKER_CONTEXT: context },
    });
    const chunks: Buffer[] = [];
    let bytes = 0,
      failed = false;
    const fail = () => {
      failed = true;
      child.kill();
      reject(new Error('LOCAL_PG_TOOL_FAILED'));
    };
    const timeout = setTimeout(fail, 60000);
    timeout.unref();
    child.on('error', fail);
    child.stdout.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > maximum) fail();
      else chunks.push(chunk);
    });
    child.stderr.resume();
    child.stdin.on('error', () => undefined);
    child.on('close', (code) => {
      clearTimeout(timeout);
      if (!failed) {
        if (code === 0) resolve(Buffer.concat(chunks));
        else reject(new Error('LOCAL_PG_TOOL_FAILED'));
      }
    });
    child.stdin.end(input);
  });
}
async function assertToolTarget(config: LocalDatabase) {
  const endpoint = (
    await dockerTool(
      config.dockerContext,
      ['context', 'inspect', config.dockerContext, '--format', '{{.Endpoints.docker.Host}}'],
      undefined,
      4096,
    )
  )
    .toString()
    .trim();
  if (!/^unix:\/\/\/[^\r\n]+$/.test(endpoint)) throw new Error('LOCAL_DOCKER_SOCKET_REQUIRED');
  if (config.container === 'projet9-audit-db-1') {
    const project = await dockerTool(
      config.dockerContext,
      [
        'inspect',
        config.container,
        '--format',
        '{{index .Config.Labels "com.docker.compose.project"}}',
      ],
      undefined,
      256,
    );
    if (project.toString().trim() !== 'projet9-audit')
      throw new Error('ISOLATED_DATABASE_IDENTITY_REQUIRED');
    // Both connections must observe the same live backend, even if a cluster was cloned.
    const challenge = `p9-audit-${randomBytes(16).toString('hex')}`;
    const pool = new Pool({
      connectionString: databaseUrl(config, 'projet9_local'),
      application_name: challenge,
      connectionTimeoutMillis: 3000,
      query_timeout: 3000,
    });
    try {
      const session = await pool.connect();
      try {
        const { rows } = await session.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
        const pid = rows[0]?.pid;
        if (typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid <= 0)
          throw new Error('ISOLATED_DATABASE_IDENTITY_REQUIRED');
        const socketResult = await dockerTool(
          config.dockerContext,
          [
            'exec',
            config.container,
            'psql',
            '-XAtw',
            '--host=/var/run/postgresql',
            '--port=5432',
            '--username=p9_migrator',
            '--dbname=projet9_local',
            '--command',
            `SELECT 1 FROM pg_stat_activity WHERE pid = ${pid} AND application_name = '${challenge}'`,
          ],
          undefined,
          256,
        );
        if (socketResult.toString().trim() !== '1')
          throw new Error('ISOLATED_DATABASE_IDENTITY_REQUIRED');
      } finally {
        session.release();
      }
    } finally {
      await pool.end();
    }
  }
}
function pgTool(
  config: LocalDatabase,
  tool: 'pg_dump' | 'pg_restore',
  args: string[],
  input?: Buffer,
) {
  return dockerTool(
    config.dockerContext,
    ['exec', '-i', config.container, tool, '--host=/var/run/postgresql', '--port=5432', ...args],
    input,
  );
}
export function mintDatabase(kind: 'upgrade' | 'restore') {
  return `projet9_m7_${kind}_${randomBytes(12).toString('hex')}`;
}
export async function createDatabase(config: LocalDatabase, target: string) {
  if (!TARGET.test(target) || target === config.database) throw new Error('RESTORE_TARGET_REFUSED');
  const pool = new Pool({ connectionString: databaseUrl(config, 'projet9_local') });
  try {
    if ((await pool.query('SELECT 1 FROM pg_database WHERE datname=$1', [target])).rowCount)
      throw new Error('RESTORE_TARGET_EXISTS');
    await pool.query(`CREATE DATABASE "${target}" TEMPLATE template0`);
  } finally {
    await pool.end();
  }
}
/** Only holders of a name minted in this process may request cleanup. */
const owned = new Set<string>();
const ownershipKey = (config: LocalDatabase, target: string) =>
  `${config.dockerContext}:${config.port}:${target}`;
export async function createOwnedDatabase(config: LocalDatabase, kind: 'upgrade' | 'restore') {
  const target = mintDatabase(kind);
  await createDatabase(config, target);
  owned.add(ownershipKey(config, target));
  return target;
}
export async function dropOwnedDatabase(config: LocalDatabase, target: string) {
  if (
    !owned.has(ownershipKey(config, target)) ||
    !TARGET.test(target) ||
    target === config.database
  )
    throw new Error('DATABASE_CLEANUP_REFUSED');
  const pool = new Pool({ connectionString: databaseUrl(config, 'projet9_local') });
  try {
    await pool.query(`DROP DATABASE "${target}"`);
    owned.delete(ownershipKey(config, target));
  } finally {
    await pool.end();
  }
}
export async function backupDatabase(config: LocalDatabase, key: Buffer) {
  await assertToolTarget(config);
  const started = performance.now(),
    dump = await pgTool(config, 'pg_dump', [
      '--format=custom',
      '--username=p9_migrator',
      `--dbname=${config.database}`,
    ]);
  try {
    return {
      archive: encryptArchive(dump, key, config.database),
      dumpBytes: dump.length,
      elapsedMs: performance.now() - started,
    };
  } finally {
    dump.fill(0);
  }
}
export async function restoreDatabase(config: LocalDatabase, archive: Buffer, key: Buffer) {
  // Complete authentication precedes even database-pool construction or CREATE DATABASE.
  const started = performance.now(),
    { metadata, plaintext } = decryptArchive(archive, key);
  let target: string | undefined;
  try {
    await assertToolTarget(config);
    target = await createOwnedDatabase(config, 'restore');
    await pgTool(
      config,
      'pg_restore',
      ['--exit-on-error', '--single-transaction', '--username=p9_migrator', `--dbname=${target}`],
      plaintext,
    );
    return { target, metadata, elapsedMs: performance.now() - started };
  } catch {
    if (target) await dropOwnedDatabase(config, target);
    throw new Error('LOCAL_RESTORE_FAILED');
  } finally {
    plaintext.fill(0);
  }
}
