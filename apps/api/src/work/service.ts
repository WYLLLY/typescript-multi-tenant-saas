import { HttpException, Inject, Injectable } from '@nestjs/common';
import { TenantDatabase, type TenantTransaction as Tx } from '../database/tenant-database';
import type { AuthenticatedPrincipal as Principal } from '../identity';
import { problem } from '../identity/security';
import {
  expectedVersion,
  idempotencyKey,
  isAdministrator,
  matchVersion,
  requestHash,
  resourceId,
  type Role,
} from '../organizations/rules';
import { organizationStorageConflict } from '../organizations/repository';
import { WorkRepository, type ProjectRow, type TaskRow, type CommentRow } from './repository';
import { WorkCursor, type WorkQuery } from './rules';
import { requireCapacity } from '../entitlements/service';
import type { ProjectCreate, ProjectPatch, TaskCreate, TaskPatch } from './dto';
const iso = (value: Date | null) => value?.toISOString() ?? null;
export const projectDto = (p: ProjectRow) => ({
  id: p.id,
  organizationId: p.organization_id,
  teamId: p.team_id,
  title: p.title,
  description: p.description,
  archivedAt: iso(p.archived_at),
  version: p.version,
  createdAt: p.created_at.toISOString(),
  updatedAt: p.updated_at.toISOString(),
});
export const taskDto = (t: TaskRow) => ({
  id: t.id,
  organizationId: t.organization_id,
  teamId: t.team_id,
  projectId: t.project_id,
  number: t.number,
  title: t.title,
  description: t.description,
  status: t.status,
  priority: t.priority,
  dueDate: t.due_date,
  assigneeUserId: t.assignee_user_id,
  createdByUserId: t.created_by_user_id,
  version: t.version,
  createdAt: t.created_at.toISOString(),
  updatedAt: t.updated_at.toISOString(),
});
export const commentDto = (c: CommentRow) => ({
  id: c.id,
  taskId: c.task_id,
  authorUserId: c.author_user_id,
  authorName: c.author_name,
  body: c.deleted_at ? null : c.body,
  deletedAt: iso(c.deleted_at),
  editedAt: iso(c.edited_at),
  version: c.version,
  createdAt: c.created_at.toISOString(),
  updatedAt: c.updated_at.toISOString(),
});
@Injectable()
export class WorkService {
  private readonly cursor: WorkCursor;
  constructor(
    @Inject(TenantDatabase) private readonly database: TenantDatabase,
    @Inject(WorkRepository) private readonly repository: WorkRepository,
  ) {
    this.cursor = new WorkCursor(process.env.CURSOR_SECRET ?? '');
  }
  private async context<T>(
    p: Principal,
    org: string,
    exclusive: boolean,
    work: (tx: Tx, role: Role) => Promise<T>,
  ) {
    resourceId(org);
    try {
      return await this.database.authenticated(p, org, exclusive, async (tx) => {
        const role = await this.repository.role(tx, org, p.userId);
        if (!role) problem(404, 'NOT_FOUND');
        return work(tx, role);
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const conflict = organizationStorageConflict(error);
      if (conflict) problem(409, conflict);
      throw error;
    }
  }
  private write(role: Role) {
    if (role === 'VIEWER') problem(403, 'FORBIDDEN');
  }
  private async team(tx: Tx, p: Principal, org: string, id: string, role: Role, lock = false) {
    resourceId(id);
    const team = await this.repository.team(tx, org, id, lock ? 'share' : 'read');
    if (
      !team ||
      (!isAdministrator(role) && !(await this.repository.isTeamMember(tx, org, id, p.userId)))
    )
      problem(404, 'NOT_FOUND');
    return team;
  }
  private async project(
    tx: Tx,
    p: Principal,
    org: string,
    id: string,
    role: Role,
    mode: 'read' | 'share' | 'update' = 'read',
  ) {
    resourceId(id);
    const located = await this.repository.project(tx, org, id);
    if (!located) problem(404, 'NOT_FOUND');
    const team = await this.team(tx, p, org, located.team_id, role, mode !== 'read');
    const project = mode === 'read' ? located : await this.repository.project(tx, org, id, mode);
    if (!project) problem(404, 'NOT_FOUND');
    return { project, team };
  }
  private async task(
    tx: Tx,
    p: Principal,
    org: string,
    id: string,
    role: Role,
    mode: 'read' | 'share' | 'update' = 'read',
  ) {
    resourceId(id);
    const located = await this.repository.task(tx, org, id);
    if (!located) problem(404, 'NOT_FOUND');
    const parents = await this.project(
      tx,
      p,
      org,
      located.project_id,
      role,
      mode === 'read' ? 'read' : 'share',
    );
    const task = mode === 'read' ? located : await this.repository.task(tx, org, id, mode);
    if (!task || task.deleted_at) problem(404, 'NOT_FOUND');
    return { ...parents, task };
  }
  private active(parents: { team: { archived_at: Date | null }; project?: ProjectRow }) {
    if (parents.team.archived_at) problem(409, 'TEAM_ARCHIVED');
    if (parents.project?.archived_at) problem(409, 'PROJECT_ARCHIVED');
  }
  private async assigned(tx: Tx, org: string, team: string, user: string | null | undefined) {
    if (user && !(await this.repository.isTeamMember(tx, org, team, user)))
      problem(404, 'ASSIGNEE_NOT_FOUND');
  }
  private async intent(tx: Tx, p: Principal, org: string, route: string, key: string) {
    await this.repository.lockIntent(tx, org, p.userId, route, key);
  }
  private async replay(
    tx: Tx,
    p: Principal,
    org: string,
    route: string,
    key: string,
    input: unknown,
    create: () => Promise<string>,
  ) {
    const hash = requestHash(input),
      existing = await this.repository.idempotency(tx, org, p.userId, route, key);
    if (existing) {
      if (existing.request_hash !== hash) problem(409, 'IDEMPOTENCY_MISMATCH');
      return existing.result.id;
    }
    const id = await create();
    await this.repository.saveIdempotency(tx, org, p.userId, route, key, hash, id);
    return id;
  }
  private page<T extends { id: string; cursor_at: string }, D>(
    rows: T[],
    query: WorkQuery,
    binding: string,
    map: (row: T) => D,
  ) {
    const items: D[] = [];
    let bytes = 128,
      used = 0;
    for (const row of rows.slice(0, query.limit)) {
      const value = map(row),
        size = Buffer.byteLength(JSON.stringify(value), 'utf8') + 1;
      if (bytes + size > 500000 && items.length) break;
      items.push(value);
      bytes += size;
      used++;
    }
    const last = rows[used - 1],
      nextCursor =
        rows.length > used && last
          ? this.cursor.encode({ createdAt: last.cursor_at, id: last.id }, binding)
          : null;
    return { items, nextCursor };
  }
  projects(p: Principal, org: string, q: WorkQuery) {
    return this.context(p, org, false, async (tx, role) => {
      const binding = this.cursor.scope(p.userId, org, 'projects', q),
        position = this.cursor.decode(q.cursor, binding);
      const rows = await this.repository.listProjects(
        tx,
        org,
        p.userId,
        isAdministrator(role),
        q,
        position,
      );
      return this.page(rows, q, binding, projectDto);
    });
  }
  getProject(p: Principal, org: string, id: string) {
    return this.context(p, org, false, async (tx, role) =>
      projectDto((await this.project(tx, p, org, id, role)).project),
    );
  }
  createProject(p: Principal, org: string, input: ProjectCreate, header: string | undefined) {
    const key = idempotencyKey(header);
    return this.context(p, org, true, async (tx, role) => {
      await this.intent(tx, p, org, 'work.projects', key);
      const team = await this.team(tx, p, org, input.teamId, role, true);
      this.write(role);
      this.active({ team });
      const id = await this.replay(tx, p, org, 'work.projects', key, input, async () => {
        await requireCapacity(tx, org, 'projects', await this.repository.activeProjects(tx, org));
        const id = await this.repository.insertProject(tx, org, input);
        await this.repository.audit(tx, org, p.userId, 'project.created', 'project', id);
        return id;
      });
      return projectDto((await this.project(tx, p, org, id, role)).project);
    });
  }
  updateProject(
    p: Principal,
    org: string,
    id: string,
    input: ProjectPatch,
    header: string | undefined,
  ) {
    return this.context(p, org, false, async (tx, role) => {
      const parents = await this.project(tx, p, org, id, role, 'update');
      this.write(role);
      this.active(parents);
      const version = expectedVersion(header);
      matchVersion(parents.project.version, version);
      if ((await this.repository.renameProject(tx, org, id, input, version)) !== 1)
        problem(412, 'VERSION_STALE');
      await this.repository.audit(tx, org, p.userId, 'project.updated', 'project', id);
      return projectDto((await this.repository.project(tx, org, id))!);
    });
  }
  lifecycle(p: Principal, org: string, id: string, restore: boolean, header: string | undefined) {
    return this.context(p, org, true, async (tx, role) => {
      const parents = await this.project(tx, p, org, id, role, 'update');
      this.write(role);
      const version = expectedVersion(header);
      matchVersion(parents.project.version, version);
      if (restore && parents.team.archived_at) problem(409, 'TEAM_ARCHIVED');
      if ((restore && !parents.project.archived_at) || (!restore && parents.project.archived_at))
        return projectDto(parents.project);
      if (restore)
        await requireCapacity(tx, org, 'projects', await this.repository.activeProjects(tx, org));
      if ((await this.repository.projectLifecycle(tx, org, id, restore, version)) !== 1)
        problem(412, 'VERSION_STALE');
      await this.repository.audit(
        tx,
        org,
        p.userId,
        restore ? 'project.restored' : 'project.archived',
        'project',
        id,
      );
      return projectDto((await this.repository.project(tx, org, id))!);
    });
  }
  assignees(p: Principal, org: string, id: string) {
    return this.context(p, org, false, async (tx, role) => {
      const { project } = await this.project(tx, p, org, id, role);
      return { items: await this.repository.assignees(tx, org, project.team_id) };
    });
  }
  tasks(p: Principal, org: string, q: WorkQuery, projectId?: string) {
    return this.context(p, org, false, async (tx, role) => {
      if (projectId) await this.project(tx, p, org, projectId, role);
      const effective = projectId ? { ...q, projectId } : q,
        binding = this.cursor.scope(
          p.userId,
          org,
          projectId ? `project:${projectId}:tasks` : 'tasks',
          effective,
        ),
        position = this.cursor.decode(q.cursor, binding);
      return this.page(
        await this.repository.listTasks(
          tx,
          org,
          p.userId,
          isAdministrator(role),
          effective,
          position,
        ),
        q,
        binding,
        taskDto,
      );
    });
  }
  getTask(p: Principal, org: string, id: string) {
    return this.context(p, org, false, async (tx, role) =>
      taskDto((await this.task(tx, p, org, id, role)).task),
    );
  }
  createTask(
    p: Principal,
    org: string,
    projectId: string,
    input: TaskCreate,
    header: string | undefined,
  ) {
    const key = idempotencyKey(header),
      route = `work.tasks:${projectId}`;
    return this.context(p, org, true, async (tx, role) => {
      await this.intent(tx, p, org, route, key);
      const parents = await this.project(tx, p, org, projectId, role, 'share');
      this.write(role);
      this.active(parents);
      await this.assigned(tx, org, parents.project.team_id, input.assigneeUserId);
      const id = await this.replay(tx, p, org, route, key, input, async () => {
        const number = await this.repository.nextNumber(tx, org),
          id = await this.repository.insertTask(
            tx,
            org,
            parents.project.team_id,
            projectId,
            p.userId,
            number,
            input,
          );
        await this.repository.audit(tx, org, p.userId, 'task.created', 'task', id);
        return id;
      });
      return taskDto((await this.task(tx, p, org, id, role)).task);
    });
  }
  updateTask(p: Principal, org: string, id: string, input: TaskPatch, header: string | undefined) {
    return this.context(p, org, false, async (tx, role) => {
      const parents = await this.task(tx, p, org, id, role, 'update');
      this.write(role);
      this.active(parents);
      const version = expectedVersion(header);
      matchVersion(parents.task.version, version);
      await this.assigned(tx, org, parents.project.team_id, input.assigneeUserId);
      if ((await this.repository.updateTask(tx, org, id, input, version)) !== 1)
        problem(412, 'VERSION_STALE');
      await this.repository.audit(tx, org, p.userId, 'task.updated', 'task', id);
      return taskDto((await this.repository.task(tx, org, id))!);
    });
  }
  deleteTask(p: Principal, org: string, id: string, header: string | undefined) {
    return this.context(p, org, true, async (tx, role) => {
      const parents = await this.task(tx, p, org, id, role, 'update');
      this.write(role);
      this.active(parents);
      const version = expectedVersion(header);
      matchVersion(parents.task.version, version);
      if ((await this.repository.deleteTask(tx, org, id, version)) !== 1)
        problem(412, 'VERSION_STALE');
      await this.repository.audit(tx, org, p.userId, 'task.deleted', 'task', id);
      return { id, deleted: true as const, version: version + 1 };
    });
  }
  comments(p: Principal, org: string, taskId: string, q: WorkQuery) {
    return this.context(p, org, false, async (tx, role) => {
      await this.task(tx, p, org, taskId, role);
      const binding = this.cursor.scope(p.userId, org, `task:${taskId}:comments`, q),
        position = this.cursor.decode(q.cursor, binding);
      return this.page(
        await this.repository.listComments(tx, org, taskId, q, position),
        q,
        binding,
        commentDto,
      );
    });
  }
  createComment(
    p: Principal,
    org: string,
    taskId: string,
    body: string,
    header: string | undefined,
  ) {
    const key = idempotencyKey(header),
      route = `work.comments:${taskId}`;
    return this.context(p, org, false, async (tx, role) => {
      await this.intent(tx, p, org, route, key);
      const parents = await this.task(tx, p, org, taskId, role, 'share');
      this.write(role);
      this.active(parents);
      const id = await this.replay(tx, p, org, route, key, { body }, async () => {
        const id = await this.repository.insertComment(
          tx,
          org,
          taskId,
          p.userId,
          p.displayName,
          body,
        );
        await this.repository.audit(tx, org, p.userId, 'comment.created', 'comment', id);
        return id;
      });
      const comment = await this.repository.comment(tx, org, id);
      if (!comment || comment.deleted_at) problem(404, 'NOT_FOUND');
      return commentDto(comment);
    });
  }
  changeComment(
    p: Principal,
    org: string,
    id: string,
    body: string | undefined,
    header: string | undefined,
  ) {
    return this.context(p, org, false, async (tx, role) => {
      resourceId(id);
      const located = await this.repository.comment(tx, org, id);
      if (!located) problem(404, 'NOT_FOUND');
      const parents = await this.task(tx, p, org, located.task_id, role, 'share');
      this.write(role);
      this.active(parents);
      const comment = await this.repository.comment(tx, org, id, 'update');
      if (!comment || comment.deleted_at) problem(404, 'NOT_FOUND');
      if (!isAdministrator(role) && comment.author_user_id !== p.userId) problem(403, 'FORBIDDEN');
      const version = expectedVersion(header);
      matchVersion(comment.version, version);
      const changed =
        body === undefined
          ? await this.repository.deleteComment(tx, org, id, version)
          : await this.repository.updateComment(tx, org, id, body, version);
      if (changed !== 1) problem(412, 'VERSION_STALE');
      await this.repository.audit(
        tx,
        org,
        p.userId,
        body === undefined ? 'comment.deleted' : 'comment.updated',
        'comment',
        id,
      );
      return commentDto((await this.repository.comment(tx, org, id))!);
    });
  }
}
