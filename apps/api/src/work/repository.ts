import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { TenantTransaction as Tx } from '../database/tenant-database';
import type { CursorPosition, WorkQuery } from './rules';
import { literalSearch } from './rules';
import type { ProjectCreate, ProjectPatch, TaskCreate, TaskPatch } from './dto';
export interface ProjectRow {
  id: string;
  organization_id: string;
  team_id: string;
  title: string;
  description: string;
  archived_at: Date | null;
  version: number;
  created_at: Date;
  updated_at: Date;
  cursor_at: string;
}
export interface TaskRow {
  id: string;
  organization_id: string;
  team_id: string;
  project_id: string;
  number: number;
  title: string;
  description: string;
  status: 'TODO' | 'IN_PROGRESS' | 'DONE';
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  due_date: string | null;
  assignee_user_id: string | null;
  created_by_user_id: string;
  deleted_at: Date | null;
  version: number;
  created_at: Date;
  updated_at: Date;
  cursor_at: string;
}
export interface CommentRow {
  id: string;
  organization_id: string;
  task_id: string;
  author_user_id: string;
  author_name: string;
  body: string | null;
  deleted_at: Date | null;
  edited_at: Date | null;
  version: number;
  created_at: Date;
  updated_at: Date;
  cursor_at: string;
}
const exactTime = (alias: string) =>
  Prisma.raw(
    `to_char(${alias}.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at`,
  );
const locked = (mode: 'read' | 'share' | 'update') =>
  mode === 'update'
    ? Prisma.sql`FOR UPDATE`
    : mode === 'share'
      ? Prisma.sql`FOR SHARE`
      : Prisma.empty;
@Injectable()
export class WorkRepository {
  async role(tx: Tx, org: string, user: string) {
    const [row] = await tx.$queryRaw<
      { role: 'OWNER' | 'ADMIN' | 'MEMBER' | 'VIEWER' }[]
    >`SELECT CASE WHEN o.owner_user_id=${user}::uuid THEN 'OWNER' ELSE m.role END AS role FROM organizations o JOIN memberships m ON m.organization_id=o.id AND m.user_id=${user}::uuid WHERE o.id=${org}::uuid`;
    return row?.role;
  }
  async team(tx: Tx, org: string, id: string, mode: 'read' | 'share' = 'read') {
    const [row] = await tx.$queryRaw<{ id: string; archived_at: Date | null }[]>(
      Prisma.sql`SELECT id,archived_at FROM teams WHERE organization_id=${org}::uuid AND id=${id}::uuid ${locked(mode)}`,
    );
    return row;
  }
  async isTeamMember(tx: Tx, org: string, team: string, user: string) {
    const [row] = await tx.$queryRaw<
      { yes: boolean }[]
    >`SELECT EXISTS(SELECT 1 FROM team_members WHERE organization_id=${org}::uuid AND team_id=${team}::uuid AND user_id=${user}::uuid) AS yes`;
    return row!.yes;
  }
  async project(tx: Tx, org: string, id: string, mode: 'read' | 'share' | 'update' = 'read') {
    const [row] = await tx.$queryRaw<ProjectRow[]>(
      Prisma.sql`SELECT p.*,${exactTime('p')} FROM projects p WHERE p.organization_id=${org}::uuid AND p.id=${id}::uuid ${locked(mode)}`,
    );
    return row;
  }
  async task(tx: Tx, org: string, id: string, mode: 'read' | 'share' | 'update' = 'read') {
    const [row] = await tx.$queryRaw<TaskRow[]>(
      Prisma.sql`SELECT t.*,t.due_date::text AS due_date,${exactTime('t')} FROM tasks t WHERE t.organization_id=${org}::uuid AND t.id=${id}::uuid ${locked(mode)}`,
    );
    return row;
  }
  async comment(tx: Tx, org: string, id: string, mode: 'read' | 'update' = 'read') {
    const [row] = await tx.$queryRaw<CommentRow[]>(
      Prisma.sql`SELECT c.*,CASE WHEN c.deleted_at IS NULL THEN c.body ELSE NULL END AS body,${exactTime('c')} FROM comments c WHERE c.organization_id=${org}::uuid AND c.id=${id}::uuid ${locked(mode)}`,
    );
    return row;
  }
  private visibility(alias: string, org: string, user: string, admin: boolean) {
    const a = Prisma.raw(alias);
    return Prisma.sql`${a}.organization_id=${org}::uuid AND (${admin} OR EXISTS(SELECT 1 FROM team_members access WHERE access.organization_id=${org}::uuid AND access.team_id=${a}.team_id AND access.user_id=${user}::uuid))`;
  }
  private pageWhere(alias: string, position: CursorPosition | undefined) {
    const a = Prisma.raw(alias);
    return position
      ? Prisma.sql`(${a}.created_at,${a}.id)<(${position.createdAt}::timestamptz,${position.id}::uuid)`
      : Prisma.sql`true`;
  }
  listProjects(
    tx: Tx,
    org: string,
    user: string,
    admin: boolean,
    q: WorkQuery,
    position?: CursorPosition,
  ) {
    const filters = [this.visibility('p', org, user, admin), this.pageWhere('p', position)];
    if (q.teamId) filters.push(Prisma.sql`p.team_id=${q.teamId}::uuid`);
    if (q.q)
      filters.push(
        Prisma.sql`(p.title||' '||p.description) ILIKE ${literalSearch(q.q)} ESCAPE '!'`,
      );
    if (q.archived === 'active') filters.push(Prisma.sql`p.archived_at IS NULL`);
    if (q.archived === 'archived') filters.push(Prisma.sql`p.archived_at IS NOT NULL`);
    return tx.$queryRaw<ProjectRow[]>(
      Prisma.sql`SELECT p.*,${exactTime('p')} FROM projects p WHERE ${Prisma.join(filters, ' AND ')} ORDER BY p.created_at DESC,p.id DESC LIMIT ${q.limit + 1}`,
    );
  }
  listTasks(
    tx: Tx,
    org: string,
    user: string,
    admin: boolean,
    q: WorkQuery,
    position?: CursorPosition,
  ) {
    const filters = [
      this.visibility('t', org, user, admin),
      Prisma.sql`t.deleted_at IS NULL`,
      this.pageWhere('t', position),
    ];
    if (q.teamId) filters.push(Prisma.sql`t.team_id=${q.teamId}::uuid`);
    if (q.projectId) filters.push(Prisma.sql`t.project_id=${q.projectId}::uuid`);
    if (q.q)
      filters.push(
        Prisma.sql`(t.title||' '||t.description) ILIKE ${literalSearch(q.q)} ESCAPE '!'`,
      );
    if (q.status) filters.push(Prisma.sql`t.status=${q.status}`);
    if (q.priority) filters.push(Prisma.sql`t.priority=${q.priority}`);
    if (q.assigneeUserId)
      filters.push(
        q.assigneeUserId === 'unassigned'
          ? Prisma.sql`t.assignee_user_id IS NULL`
          : Prisma.sql`t.assignee_user_id=${q.assigneeUserId}::uuid`,
      );
    if (q.dueFrom) filters.push(Prisma.sql`t.due_date>=${q.dueFrom}::date`);
    if (q.dueTo) filters.push(Prisma.sql`t.due_date<=${q.dueTo}::date`);
    return tx.$queryRaw<TaskRow[]>(
      Prisma.sql`SELECT t.*,t.due_date::text AS due_date,${exactTime('t')} FROM tasks t WHERE ${Prisma.join(filters, ' AND ')} ORDER BY t.created_at DESC,t.id DESC LIMIT ${q.limit + 1}`,
    );
  }
  listComments(tx: Tx, org: string, task: string, q: WorkQuery, position?: CursorPosition) {
    return tx.$queryRaw<CommentRow[]>(
      Prisma.sql`SELECT c.*,CASE WHEN c.deleted_at IS NULL THEN c.body ELSE NULL END AS body,${exactTime('c')} FROM comments c WHERE c.organization_id=${org}::uuid AND c.task_id=${task}::uuid AND ${this.pageWhere('c', position)} ORDER BY c.created_at DESC,c.id DESC LIMIT ${q.limit + 1}`,
    );
  }
  async activeProjects(tx: Tx, org: string) {
    const [row] = await tx.$queryRaw<
      { n: number }[]
    >`SELECT count(*)::integer AS n FROM projects WHERE organization_id=${org}::uuid AND archived_at IS NULL`;
    return row!.n;
  }
  async insertProject(tx: Tx, org: string, input: ProjectCreate) {
    const [row] = await tx.$queryRaw<
      { id: string }[]
    >`INSERT INTO projects(organization_id,team_id,title,description) VALUES(${org}::uuid,${input.teamId}::uuid,${input.title},${input.description ?? ''}) RETURNING id`;
    return row!.id;
  }
  renameProject(tx: Tx, org: string, id: string, input: ProjectPatch, version: number) {
    return tx.$executeRaw`UPDATE projects SET title=COALESCE(${input.title ?? null},title),description=COALESCE(${input.description ?? null},description),version=version+1,updated_at=clock_timestamp() WHERE organization_id=${org}::uuid AND id=${id}::uuid AND version=${version}`;
  }
  projectLifecycle(tx: Tx, org: string, id: string, restore: boolean, version: number) {
    return tx.$executeRaw`UPDATE projects SET archived_at=CASE WHEN ${restore} THEN NULL ELSE clock_timestamp() END,version=version+1,updated_at=clock_timestamp() WHERE organization_id=${org}::uuid AND id=${id}::uuid AND version=${version}`;
  }
  async nextNumber(tx: Tx, org: string) {
    const [row] = await tx.$queryRaw<
      { number: number }[]
    >`UPDATE organizations SET next_task_number=next_task_number+1 WHERE id=${org}::uuid RETURNING next_task_number-1 AS number`;
    return row!.number;
  }
  async insertTask(
    tx: Tx,
    org: string,
    team: string,
    project: string,
    user: string,
    number: number,
    input: TaskCreate,
  ) {
    const [row] = await tx.$queryRaw<
      { id: string }[]
    >`INSERT INTO tasks(organization_id,team_id,project_id,number,title,description,status,priority,due_date,assignee_user_id,created_by_user_id) VALUES(${org}::uuid,${team}::uuid,${project}::uuid,${number},${input.title},${input.description ?? ''},${input.status ?? 'TODO'},${input.priority ?? 'MEDIUM'},${input.dueDate ?? null}::date,${input.assigneeUserId ?? null}::uuid,${user}::uuid) RETURNING id`;
    return row!.id;
  }
  updateTask(tx: Tx, org: string, id: string, input: TaskPatch, version: number) {
    return tx.$executeRaw`UPDATE tasks SET title=COALESCE(${input.title ?? null},title),description=COALESCE(${input.description ?? null},description),status=COALESCE(${input.status ?? null},status),priority=COALESCE(${input.priority ?? null},priority),due_date=CASE WHEN ${input.dueDate !== undefined} THEN ${input.dueDate ?? null}::date ELSE due_date END,assignee_user_id=CASE WHEN ${input.assigneeUserId !== undefined} THEN ${input.assigneeUserId ?? null}::uuid ELSE assignee_user_id END,version=version+1,updated_at=clock_timestamp() WHERE organization_id=${org}::uuid AND id=${id}::uuid AND version=${version} AND deleted_at IS NULL`;
  }
  deleteTask(tx: Tx, org: string, id: string, version: number) {
    return tx.$executeRaw`UPDATE tasks SET deleted_at=clock_timestamp(),description='',version=version+1,updated_at=clock_timestamp() WHERE organization_id=${org}::uuid AND id=${id}::uuid AND version=${version} AND deleted_at IS NULL`;
  }
  async insertComment(tx: Tx, org: string, task: string, user: string, name: string, body: string) {
    const [row] = await tx.$queryRaw<
      { id: string }[]
    >`INSERT INTO comments(organization_id,task_id,author_user_id,author_name,body) VALUES(${org}::uuid,${task}::uuid,${user}::uuid,${name},${body}) RETURNING id`;
    return row!.id;
  }
  updateComment(tx: Tx, org: string, id: string, body: string, version: number) {
    return tx.$executeRaw`UPDATE comments SET body=${body},edited_at=clock_timestamp(),version=version+1,updated_at=clock_timestamp() WHERE organization_id=${org}::uuid AND id=${id}::uuid AND version=${version} AND deleted_at IS NULL`;
  }
  deleteComment(tx: Tx, org: string, id: string, version: number) {
    return tx.$executeRaw`UPDATE comments SET body='',deleted_at=clock_timestamp(),version=version+1,updated_at=clock_timestamp() WHERE organization_id=${org}::uuid AND id=${id}::uuid AND version=${version} AND deleted_at IS NULL`;
  }
  assignees(tx: Tx, org: string, team: string) {
    return tx.$queryRaw<
      { userId: string; displayName: string }[]
    >`SELECT d.user_id AS "userId",d.display_name AS "displayName" FROM public.organization_directory(${org}::uuid) d JOIN team_members tm ON tm.organization_id=${org}::uuid AND tm.user_id=d.user_id AND tm.team_id=${team}::uuid ORDER BY d.display_name,d.user_id`;
  }
  async lockIntent(tx: Tx, org: string, user: string, route: string, key: string) {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify([org, user, route, key])},0))::text`;
  }
  async idempotency(tx: Tx, org: string, user: string, route: string, key: string) {
    const [row] = await tx.$queryRaw<
      { request_hash: string; result: { id: string } }[]
    >`SELECT request_hash,result FROM idempotency_records WHERE organization_id=${org}::uuid AND actor_id=${user}::uuid AND route=${route} AND key=${key} AND expires_at>clock_timestamp()`;
    return row;
  }
  saveIdempotency(
    tx: Tx,
    org: string,
    user: string,
    route: string,
    key: string,
    hash: string,
    id: string,
  ) {
    return tx.$executeRaw`INSERT INTO idempotency_records(organization_id,actor_id,route,key,request_hash,result,expires_at) VALUES(${org}::uuid,${user}::uuid,${route},${key},${hash},${JSON.stringify({ id })}::jsonb,clock_timestamp()+interval '24 hours') ON CONFLICT(organization_id,actor_id,route,key) DO UPDATE SET request_hash=excluded.request_hash,result=excluded.result,expires_at=excluded.expires_at`;
  }
  audit(tx: Tx, org: string, user: string, action: string, type: string, id: string) {
    return tx.$executeRaw`INSERT INTO audit_events(organization_id,actor_type,actor_id,action,resource_type,resource_id) VALUES(${org}::uuid,'USER',${user}::uuid,${action},${type},${id}::uuid)`;
  }
}
