import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse } from 'dotenv';
import { docker, local } from './container-common.mjs';

const suffix = randomUUID(),
  prefix = `projet9-m7-privdrop-${suffix}`;
const volume = `${prefix}-data`,
  network = `${prefix}-network`,
  name = `${prefix}-db`;
const envPath = join(local, `${prefix}.env`);
let volumeCreated = false,
  networkCreated = false,
  containerCreated = false;
await mkdir(local, { recursive: true, mode: 0o700 });
const { PG_ADMIN_PASSWORD: password } = parse(await readFile(join(local, 'compose.env'), 'utf8'));
if (!/^[a-f0-9]{64}$/.test(password ?? ''))
  throw new Error('POSTGRES_PROBE_CONFIGURATION_REQUIRED');
await writeFile(
  envPath,
  `POSTGRES_DB=projet9_local\nPOSTGRES_USER=p9_migrator\nPOSTGRES_PASSWORD=${password}\n`,
  { flag: 'wx', mode: 0o600 },
);
try {
  if (
    docker(['volume', 'ls', '--filter', `name=^${volume}$`, '--format', '{{.Name}}'], {
      capture: true,
    }).trim()
  )
    throw new Error('POSTGRES_PROBE_TARGET_EXISTS');
  docker(['volume', 'create', '--label', 'projet9.milestone=m7-privdrop-probe', volume], {
    capture: true,
  });
  volumeCreated = true;
  docker(
    ['network', 'create', '--internal', '--label', 'projet9.milestone=m7-privdrop-probe', network],
    { capture: true },
  );
  networkCreated = true;
  docker(
    [
      'create',
      '--name',
      name,
      '--label',
      'projet9.milestone=m7-privdrop-probe',
      '--network',
      network,
      '--network-alias',
      'db',
      '--env-file',
      envPath,
      '--mount',
      `type=volume,src=${volume},dst=/var/lib/postgresql`,
      'projet9-m7-postgres:local',
    ],
    { capture: true },
  );
  containerCreated = true;
  docker(['start', name], { capture: true });
  let ready = false;
  for (let attempt = 0; attempt < 60 && !ready; attempt++) {
    try {
      docker(
        [
          'exec',
          name,
          'pg_isready',
          '-h',
          '127.0.0.1',
          '-p',
          '5432',
          '-U',
          'p9_migrator',
          '-d',
          'projet9_local',
        ],
        {
          capture: true,
        },
      );
      ready = true;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  if (!ready) throw new Error('POSTGRES_FRESH_INIT_FAILED');
  docker(
    [
      'exec',
      name,
      'sh',
      '-c',
      "test ! -e /usr/local/bin/gosu && grep -q 'exec su-exec postgres' /usr/local/bin/docker-entrypoint.sh && grep -q 'exec su-exec postgres' /usr/local/bin/docker-ensure-initdb.sh",
    ],
    { capture: true },
  );
  const uid = docker(['exec', name, 'sh', '-c', "awk '/^Uid:/ {print $2}' /proc/1/status"], {
    capture: true,
  }).trim();
  const postgresUid = docker(['exec', name, 'id', '-u', 'postgres'], { capture: true }).trim();
  if (uid === '0' || !/^\d+$/.test(uid) || uid !== postgresUid)
    throw new Error('POSTGRES_PRIVILEGE_DROP_FAILED');
  const migrate = (args) =>
    docker(
      [
        'run',
        '--rm',
        '--network',
        network,
        '--read-only',
        '--cap-drop',
        'ALL',
        '--security-opt',
        'no-new-privileges',
        '--tmpfs',
        '/tmp:rw,noexec,nosuid,size=64m,mode=1777',
        '--env-file',
        join(local, 'migrate.env'),
        'projet9-m7-migrate:local',
        ...args,
      ],
      { capture: true },
    );
  migrate(['node', 'migration-tool/provision.js']);
  migrate([]);
  const code = `const {Pool}=require('pg'); const {seed,verifyRuntime}=require('./dist/packages/operations/drill.js'); (async()=>{const pool=new Pool({connectionString:process.env.MIGRATOR_DATABASE_URL});try{const fixture=await seed(pool);await verifyRuntime({url:process.env.MIGRATOR_DATABASE_URL,database:'projet9_local',port:55449,container:'projet9-m7-db-1',dockerContext:'colima-apiqa'},fixture);}finally{await pool.end();}})().catch(()=>{console.error('POSTGRES_PROBE_RUNTIME_VERIFICATION_FAILED');process.exitCode=1;});`;
  docker(
    [
      'run',
      '--rm',
      '--network',
      network,
      '--read-only',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges',
      '--tmpfs',
      '/tmp:rw,noexec,nosuid,size=64m,mode=1777',
      '--env-file',
      join(local, 'migrate.env'),
      'projet9-m7-api:local',
      'node',
      '-e',
      code,
    ],
    { capture: true },
  );
  const [image] = JSON.parse(
    docker(['image', 'inspect', 'projet9-m7-postgres:local'], { capture: true }),
  );
  await writeFile(
    join(local, 'postgres-privilege-drop.json'),
    JSON.stringify(
      {
        state: 'PASS',
        imageId: image.Id,
        uid,
        checks: [
          'obsolete Go helper absent; both entry scripts use su-exec',
          'fresh volume initialization',
          'nonroot PostgreSQL PID1',
          'explicit provisioning',
          'all migrations',
          'actual TenantDatabase readiness',
          'tenant A/B and no-context isolation',
          'runtime-role denials',
          'composite foreign key denial',
        ],
        checkedAt: new Date().toISOString(),
      },
      null,
      2,
    ) + '\n',
    { mode: 0o600 },
  );
  console.log(
    'Fresh PostgreSQL su-exec init/provision/migrations and real tenant/role/constraint checks passed.',
  );
} finally {
  if (containerCreated) docker(['rm', '-f', name], { capture: true });
  if (networkCreated) docker(['network', 'rm', network], { capture: true });
  if (volumeCreated) docker(['volume', 'rm', volume], { capture: true });
  await rm(envPath, { force: true });
}
