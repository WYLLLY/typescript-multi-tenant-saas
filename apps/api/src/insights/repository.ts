import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { TenantTransaction as Tx } from '../database/tenant-database';
import type { EntitlementSnapshot } from '../entitlements/policy';
import type { Role } from '../organizations/rules';
import type { CursorPosition } from '../work/rules';
import { workVisibility } from '../work/visibility';
import { AUDIT_RESPONSE_BYTES, type AuditQuery } from './rules';
import type {
  DashboardTotalsResponse,
  AdminTotalsResponse,
  TaskStatusesResponse,
  MyTaskResponse,
} from './dto';
export interface Aggregate<T> extends EntitlementSnapshot {
  totals: T;
  taskStatuses: TaskStatusesResponse;
  myTasks: MyTaskResponse[];
}
export interface AuditRow {
  id: string;
  cursor_at: string;
  actor_type: 'USER' | 'SYSTEM';
  actor_id: string | null;
  action: string | null;
  resource_type: string | null;
  resource_id: string | null;
  oversized: boolean;
}
@Injectable()
export class InsightsRepository {
  async role(tx: Tx, org: string, user: string) {
    const [row] = await tx.$queryRaw<
      { role: Role }[]
    >`SELECT CASE WHEN o.owner_user_id=${user}::uuid THEN 'OWNER' ELSE m.role END AS role FROM organizations o JOIN memberships m ON m.organization_id=o.id AND m.user_id=${user}::uuid WHERE o.id=${org}::uuid`;
    return row?.role;
  }
  async aggregate(
    tx: Tx,
    org: string,
    user: string,
    admin: boolean,
    asOf: Date,
    organization: boolean,
  ) {
    const totals = organization
      ? Prisma.sql`json_build_object('members',(SELECT count(*)::integer FROM memberships WHERE organization_id=${org}::uuid),'pendingInvitations',(SELECT count(*)::integer FROM invitations WHERE organization_id=${org}::uuid AND status='PENDING' AND expires_at>${asOf}),'activeTeams',(SELECT count(*)::integer FROM teams WHERE organization_id=${org}::uuid AND archived_at IS NULL),'activeProjects',(SELECT count(*)::integer FROM visible_projects),'activeTasks',count(*)::integer,'overdueTasks',count(*) FILTER(WHERE status<>'DONE' AND due_date<${asOf.toISOString().slice(0, 10)}::date)::integer)`
      : Prisma.sql`json_build_object('projects',(SELECT count(*)::integer FROM visible_projects),'tasks',count(*)::integer,'overdueTasks',count(*) FILTER(WHERE status<>'DONE' AND due_date<${asOf.toISOString().slice(0, 10)}::date)::integer,'assignedToMe',count(*) FILTER(WHERE assignee_user_id=${user}::uuid AND status<>'DONE')::integer)`;
    const [row] = await tx.$queryRaw<
      Aggregate<DashboardTotalsResponse | AdminTotalsResponse>[]
    >(Prisma.sql`
      WITH visible_projects AS MATERIALIZED(SELECT p.id,p.team_id FROM projects p JOIN teams tm ON tm.organization_id=p.organization_id AND tm.id=p.team_id WHERE ${workVisibility('p', org, user, admin)} AND p.archived_at IS NULL AND tm.archived_at IS NULL),
      active_tasks AS MATERIALIZED(SELECT t.id,t.project_id,t.title,t.status,t.priority,t.due_date,t.assignee_user_id,t.created_at FROM tasks t JOIN visible_projects p ON p.id=t.project_id AND p.team_id=t.team_id WHERE ${workVisibility('t', org, user, admin)} AND t.deleted_at IS NULL)
      SELECT (SELECT ${totals} FROM active_tasks) AS totals,
      (SELECT json_build_object('TODO',count(*) FILTER(WHERE status='TODO')::integer,'IN_PROGRESS',count(*) FILTER(WHERE status='IN_PROGRESS')::integer,'DONE',count(*) FILTER(WHERE status='DONE')::integer) FROM active_tasks) AS "taskStatuses",
      COALESCE((SELECT json_agg(task) FROM(SELECT id,project_id AS "projectId",title,status,priority,due_date::text AS "dueDate" FROM active_tasks WHERE assignee_user_id=${user}::uuid AND status<>'DONE' ORDER BY due_date ASC NULLS LAST,created_at DESC,id DESC LIMIT 5) task),'[]'::json) AS "myTasks",
      a.customer_id,a.status,a.price_id,a.period_end,a.cancel_at_period_end,a.delinquency_since,a.last_synced_at
      FROM billing_accounts a WHERE a.organization_id=${org}::uuid`);
    if (!row) throw new Error('Missing billing projection');
    return row;
  }
  audit(tx: Tx, org: string, q: AuditQuery, position?: CursorPosition) {
    const filters = [Prisma.sql`organization_id=${org}::uuid`];
    if (q.action) filters.push(Prisma.sql`action=${q.action}`);
    if (q.resourceType) filters.push(Prisma.sql`resource_type=${q.resourceType}`);
    if (q.actorType) filters.push(Prisma.sql`actor_type=${q.actorType}`);
    if (q.fromDate)
      filters.push(Prisma.sql`created_at>=(${q.fromDate}::date::timestamp AT TIME ZONE 'UTC')`);
    if (q.toDate)
      filters.push(Prisma.sql`created_at<((${q.toDate}::date+1)::timestamp AT TIME ZONE 'UTC')`);
    if (position)
      filters.push(
        Prisma.sql`(created_at,id)<(${position.createdAt}::timestamptz,${position.id}::uuid)`,
      );
    return tx.$queryRaw<AuditRow[]>(
      Prisma.sql`SELECT id,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at,actor_type,actor_id,CASE WHEN octet_length(action)+octet_length(resource_type)>${AUDIT_RESPONSE_BYTES} THEN NULL ELSE action END AS action,CASE WHEN octet_length(action)+octet_length(resource_type)>${AUDIT_RESPONSE_BYTES} THEN NULL ELSE resource_type END AS resource_type,resource_id,octet_length(action)+octet_length(resource_type)>${AUDIT_RESPONSE_BYTES} AS oversized FROM audit_events WHERE ${Prisma.join(filters, ' AND ')} ORDER BY created_at DESC,id DESC LIMIT ${q.limit + 1}`,
    );
  }
}
