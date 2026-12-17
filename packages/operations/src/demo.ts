import { randomBytes, randomUUID } from 'node:crypto';
import {
  constants,
  closeSync,
  fsyncSync,
  ftruncateSync,
  openSync,
  writeSync,
  fstatSync,
  lstatSync,
  renameSync,
} from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';
import { hashPassword } from '../../../apps/api/src/identity/security';
import { operationsDirectory, writeExclusive } from '../archive';
import { operationConfig, type LocalDatabase } from '../config';
type Role = 'OWNER' | 'ADMIN' | 'MEMBER' | 'VIEWER';
export interface DemoAccount {
  id: string;
  role: Role;
  email: string;
  password: string;
  displayName: string;
}
export interface DemoOrganization {
  id: string;
  label: 'A' | 'B';
  name: string;
  slug: string;
  accounts: DemoAccount[];
  teams: [string, string];
  projects: [string, string];
  tasks: [string, string, string, string];
  comment: string;
  audit: string;
}
export interface DemoPlan {
  fixtureVersion: 'm7-local-v1';
  createdAt: string;
  origin: string;
  organizations: DemoOrganization[];
}
export function demoOrigin(config: LocalDatabase, value: string) {
  if (value !== `https://localhost:${config.port === 55439 ? '3443' : '3447'}`)
    throw new Error('DEMO_ORIGIN_REFUSED');
  return value;
}
export function demoPlan(origin: string, now = new Date()): DemoPlan {
  const suffix = randomBytes(8).toString('hex');
  return {
    fixtureVersion: 'm7-local-v1',
    createdAt: now.toISOString(),
    origin,
    organizations: (['A', 'B'] as const).map((label) => ({
      id: randomUUID(),
      label,
      name: `Demo organization ${label}`,
      slug: `demo-${label.toLowerCase()}-${suffix}`,
      accounts: (['OWNER', 'ADMIN', 'MEMBER', 'VIEWER'] as const).map((role) => ({
        id: randomUUID(),
        role,
        email: `demo-${label.toLowerCase()}-${role.toLowerCase()}-${suffix}@example.test`,
        password: randomBytes(24).toString('base64url'),
        displayName: `Demo ${label} ${role.toLowerCase()}`,
      })),
      teams: [randomUUID(), randomUUID()],
      projects: [randomUUID(), randomUUID()],
      tasks: [randomUUID(), randomUUID(), randomUUID(), randomUUID()],
      comment: randomUUID(),
      audit: randomUUID(),
    })),
  };
}
export function demoReceipt(root = process.cwd(), port = 55439) {
  if (![55439, 55449, 55619].includes(port)) throw new Error('DEMO_PROFILE_REFUSED');
  return join(operationsDirectory(root), `demo-credentials-${port}.json`);
}
function saveReceipt(fd: number, plan: DemoPlan, status: 'PREPARED' | 'COMMITTED' | 'REFUSED') {
  const content = Buffer.from(
    JSON.stringify({ profile: 'LOCAL_SIMULATION_ONLY', status, ...plan }, null, 2) + '\n',
  );
  let offset = 0;
  while (offset < content.length)
    offset += writeSync(fd, content, offset, content.length - offset, offset);
  ftruncateSync(fd, content.length);
  fsyncSync(fd);
}
function finishReceipt(fd: number, path: string, plan: DemoPlan, status: 'COMMITTED' | 'REFUSED') {
  const file = lstatSync(path),
    reserved = fstatSync(fd);
  if (file.isSymbolicLink() || file.ino !== reserved.ino || file.dev !== reserved.dev)
    throw new Error('DEMO_RECEIPT_CHANGED');
  const temporary = `${path}.${randomBytes(8).toString('hex')}.complete`;
  writeExclusive(
    temporary,
    Buffer.from(
      JSON.stringify({ profile: 'LOCAL_SIMULATION_ONLY', status, ...plan }, null, 2) + '\n',
    ),
  );
  renameSync(temporary, path);
}
/** Explicit local fixtures, not a bypass used by any HTTP application route. */
export async function seedDemo(
  env: NodeJS.ProcessEnv = process.env,
  root = process.cwd(),
  connect: (url: string) => Pool = (url) =>
    new Pool({ connectionString: url, connectionTimeoutMillis: 5000 }),
) {
  const config = operationConfig(env),
    plan = demoPlan(demoOrigin(config, env.PUBLIC_ORIGIN ?? '')),
    path = demoReceipt(root, config.port);
  let fd: number;
  try {
    fd = openSync(
      path,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o600,
    );
  } catch {
    throw new Error('DEMO_RECEIPT_ALREADY_EXISTS');
  }
  let pool: Pool | undefined;
  try {
    saveReceipt(fd, plan, 'PREPARED');
    const hashes = new Map<string, string>();
    for (const org of plan.organizations)
      for (const account of org.accounts)
        hashes.set(account.id, await hashPassword(account.password));
    pool = connect(config.url);
    const tx = await pool.connect();
    try {
      await tx.query('BEGIN');
      await tx.query("SET LOCAL lock_timeout='2s'");
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('projet9:m7:demo:v1',0))");
      if (
        (
          await tx.query(
            "SELECT 1 FROM audit_events WHERE action='demo.seeded' AND summary->>'fixtureVersion'='m7-local-v1' LIMIT 1",
          )
        ).rowCount
      )
        throw new Error('DEMO_ALREADY_PRESENT');
      await tx.query('SET CONSTRAINTS ALL DEFERRED');
      const date = plan.createdAt.slice(0, 10),
        yesterday = new Date(`${date}T00:00:00Z`);
      yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      for (const org of plan.organizations) {
        const owner = org.accounts[0]!,
          member = org.accounts[2]!;
        for (const account of org.accounts)
          await tx.query(
            'INSERT INTO users(id,email,display_name,password_hash,verified_at) VALUES($1,$2,$3,$4,clock_timestamp())',
            [account.id, account.email, account.displayName, hashes.get(account.id)],
          );
        await tx.query(
          'INSERT INTO organizations(id,name,slug,owner_user_id,next_task_number) VALUES($1,$2,$3,$4,5)',
          [org.id, org.name, org.slug, owner.id],
        );
        for (const account of org.accounts)
          await tx.query('INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,$3)', [
            org.id,
            account.id,
            account.role === 'OWNER' ? 'ADMIN' : account.role,
          ]);
        for (let i = 0; i < 2; i++) {
          await tx.query('INSERT INTO teams(id,organization_id,name) VALUES($1,$2,$3)', [
            org.teams[i],
            org.id,
            i === 0 ? 'Product team' : 'Management team',
          ]);
          for (const account of org.accounts.filter(
            (a) => i === 0 || a.role === 'OWNER' || a.role === 'ADMIN',
          ))
            await tx.query(
              'INSERT INTO team_members(organization_id,team_id,user_id) VALUES($1,$2,$3)',
              [org.id, org.teams[i], account.id],
            );
          await tx.query(
            'INSERT INTO projects(id,organization_id,team_id,title,description) VALUES($1,$2,$3,$4,$5)',
            [
              org.projects[i],
              org.id,
              org.teams[i],
              i === 0 ? `Product delivery ${org.label}` : `Management planning ${org.label}`,
              'Synthetic local demo fixture.',
            ],
          );
        }
        for (let i = 0; i < 4; i++)
          await tx.query(
            'INSERT INTO tasks(id,organization_id,team_id,project_id,number,title,description,status,priority,due_date,assignee_user_id,created_by_user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::date,$11,$12)',
            [
              org.tasks[i],
              org.id,
              org.teams[i === 3 ? 1 : 0],
              org.projects[i === 3 ? 1 : 0],
              i + 1,
              [
                'Prepare release notes',
                'Implement project review',
                'Review completed work',
                'Private management planning',
              ][i],
              'Synthetic task; no external service.',
              (['TODO', 'IN_PROGRESS', 'DONE', 'TODO'] as const)[i],
              i === 0 ? 'HIGH' : 'MEDIUM',
              i === 0 ? yesterday.toISOString().slice(0, 10) : i === 1 ? date : null,
              i === 3 ? owner.id : member.id,
              owner.id,
            ],
          );
        await tx.query(
          'INSERT INTO comments(id,organization_id,task_id,author_user_id,author_name,body) VALUES($1,$2,$3,$4,$5,$6)',
          [
            org.comment,
            org.id,
            org.tasks[0],
            owner.id,
            owner.displayName,
            'Synthetic comment for the local demo.',
          ],
        );
        await tx.query('INSERT INTO billing_accounts(organization_id) VALUES($1)', [org.id]);
        await tx.query(
          "INSERT INTO audit_events(id,organization_id,actor_type,actor_id,action,resource_type,resource_id,summary) VALUES($1,$2,'USER',$3,'demo.seeded','organization',$2,$4::jsonb)",
          [org.audit, org.id, owner.id, JSON.stringify({ fixtureVersion: plan.fixtureVersion })],
        );
        await tx.query(
          "INSERT INTO audit_events(organization_id,actor_type,actor_id,action,resource_type,resource_id) VALUES($1,'USER',$2,'task.created','task',$3)",
          [org.id, owner.id, org.tasks[0]],
        );
      }
      await tx.query('COMMIT');
    } catch (error) {
      await tx.query('ROLLBACK');
      if (error instanceof Error && error.message === 'DEMO_ALREADY_PRESENT') {
        finishReceipt(fd, path, plan, 'REFUSED');
        throw error;
      }
      throw new Error('DEMO_SEED_INCOMPLETE_RECEIPT_RETAINED');
    } finally {
      tx.release();
    }
    finishReceipt(fd, path, plan, 'COMMITTED');
    return { path, organizations: 2, accounts: 8 };
  } finally {
    closeSync(fd);
    await pool?.end();
  }
}
