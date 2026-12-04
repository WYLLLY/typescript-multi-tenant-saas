import { HttpException, Inject, Injectable } from '@nestjs/common';
import { TenantDatabase, type TenantTransaction as Tx } from '../database/tenant-database';
import type { AuthenticatedPrincipal as Principal } from '../identity';
import { problem } from '../identity/security';
import { resolveEntitlements } from '../entitlements/policy';
import { isAdministrator, resourceId, type Role } from '../organizations/rules';
import { WorkCursor } from '../work/rules';
import { InsightsRepository } from './repository';
import { auditBinding, AUDIT_RESPONSE_BYTES, type AuditQuery } from './rules';
import type { AuditEventResponse, DashboardTotalsResponse, AdminTotalsResponse } from './dto';
@Injectable()
export class InsightsService {
  private readonly cursor: WorkCursor;
  /** Server clock seam for deterministic calendar/deadline tests; never client input. */
  now: () => Date = () => new Date();
  constructor(
    @Inject(TenantDatabase) private readonly database: TenantDatabase,
    @Inject(InsightsRepository) private readonly repository: InsightsRepository,
  ) {
    this.cursor = new WorkCursor(process.env.CURSOR_SECRET ?? '');
  }
  private context<T>(
    p: Principal,
    org: string,
    admin: boolean,
    fn: (tx: Tx, role: Role, asOf: Date) => Promise<T>,
  ) {
    resourceId(org);
    return this.database
      .authenticated(p, org, false, async (tx) => {
        const role = await this.repository.role(tx, org, p.userId);
        if (!role) problem(404, 'NOT_FOUND');
        if (admin && !isAdministrator(role)) problem(403, 'FORBIDDEN');
        return fn(tx, role, this.now());
      })
      .catch((error: unknown) => {
        if (error instanceof HttpException) throw error;
        if (error && typeof error === 'object' && 'status' in error && error.status === 404)
          problem(404, 'NOT_FOUND');
        problem(503, 'INSIGHTS_UNAVAILABLE');
      });
  }
  dashboard(p: Principal, org: string) {
    return this.context(p, org, false, async (tx, role, asOf) => {
      const row = await this.repository.aggregate(
        tx,
        org,
        p.userId,
        isAdministrator(role),
        asOf,
        false,
      );
      return {
        asOf: asOf.toISOString(),
        scope: 'VISIBLE_WORK' as const,
        totals: row.totals as DashboardTotalsResponse,
        taskStatuses: row.taskStatuses,
        myTasks: row.myTasks,
        billing: { mode: 'SIMULATION' as const, ...resolveEntitlements(row, asOf.getTime()) },
      };
    });
  }
  admin(p: Principal, org: string) {
    return this.context(p, org, true, async (tx, _role, asOf) => {
      const row = await this.repository.aggregate(tx, org, p.userId, true, asOf, true);
      return {
        asOf: asOf.toISOString(),
        scope: 'ORGANIZATION' as const,
        totals: row.totals as AdminTotalsResponse,
        taskStatuses: row.taskStatuses,
        billing: { mode: 'SIMULATION' as const, ...resolveEntitlements(row, asOf.getTime()) },
      };
    });
  }
  audit(p: Principal, org: string, q: AuditQuery) {
    return this.context(p, org, true, async (tx) => {
      const binding = auditBinding(p.userId, p.publicSessionId, org, q),
        position = this.cursor.decode(q.cursor, binding),
        rows = await this.repository.audit(tx, org, q, position);
      const items: AuditEventResponse[] = [];
      let nextCursor: string | null = null;
      for (let i = 0; i < Math.min(q.limit, rows.length); i++) {
        const row = rows[i]!;
        if (row.oversized || row.action === null || row.resource_type === null) {
          if (!items.length) problem(503, 'AUDIT_ENTRY_TOO_LARGE');
          break;
        }
        const value: AuditEventResponse = {
          id: row.id,
          createdAt: row.cursor_at,
          actorType: row.actor_type,
          actorId: row.actor_id,
          action: row.action,
          resourceType: row.resource_type,
          resourceId: row.resource_id,
        };
        const candidateCursor =
          rows.length > i + 1
            ? this.cursor.encode({ createdAt: row.cursor_at, id: row.id }, binding)
            : null;
        if (
          Buffer.byteLength(
            JSON.stringify({ items: [...items, value], nextCursor: candidateCursor }),
            'utf8',
          ) > AUDIT_RESPONSE_BYTES
        ) {
          if (!items.length) problem(503, 'AUDIT_ENTRY_TOO_LARGE');
          break;
        }
        items.push(value);
        nextCursor = candidateCursor;
      }
      return { items, nextCursor };
    });
  }
}
