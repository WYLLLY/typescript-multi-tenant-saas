import { ApiProperty } from '@nestjs/swagger';
import { PRIORITIES, STATUSES, type Priority, type Status } from '../work/rules';
import { BillingLimitsResponse } from '../billing/dto';
export class InsightBillingResponse {
  @ApiProperty({ type: String, enum: ['SIMULATION'] }) mode!: 'SIMULATION';
  @ApiProperty({ type: String, enum: ['FREE', 'PRO'] }) plan!: 'FREE' | 'PRO';
  @ApiProperty({ type: Boolean }) growthAllowed!: boolean;
  @ApiProperty({ type: String, enum: ['BILLING_STALE'], nullable: true }) reason!:
    'BILLING_STALE' | null;
  @ApiProperty({ type: BillingLimitsResponse }) limits!: BillingLimitsResponse;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) graceEndsAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) staleAt!: string | null;
}
export class DashboardTotalsResponse {
  @ApiProperty({ type: 'integer', minimum: 0 }) projects!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) tasks!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) overdueTasks!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) assignedToMe!: number;
}
export class TaskStatusesResponse {
  @ApiProperty({ type: 'integer', minimum: 0 }) TODO!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) IN_PROGRESS!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) DONE!: number;
}
export class MyTaskResponse {
  @ApiProperty({ type: String, format: 'uuid' }) id!: string;
  @ApiProperty({ type: String, format: 'uuid' }) projectId!: string;
  @ApiProperty({ type: String, minLength: 1, maxLength: 160 }) title!: string;
  @ApiProperty({ type: String, enum: STATUSES }) status!: Status;
  @ApiProperty({ type: String, enum: PRIORITIES }) priority!: Priority;
  @ApiProperty({ type: String, format: 'date', nullable: true }) dueDate!: string | null;
}
export class DashboardResponse {
  @ApiProperty({ type: String, format: 'date-time' }) asOf!: string;
  @ApiProperty({ type: String, enum: ['VISIBLE_WORK'] }) scope!: 'VISIBLE_WORK';
  @ApiProperty({ type: DashboardTotalsResponse }) totals!: DashboardTotalsResponse;
  @ApiProperty({ type: TaskStatusesResponse }) taskStatuses!: TaskStatusesResponse;
  @ApiProperty({ type: [MyTaskResponse], maxItems: 5 }) myTasks!: MyTaskResponse[];
  @ApiProperty({ type: InsightBillingResponse }) billing!: InsightBillingResponse;
}
export class AdminTotalsResponse {
  @ApiProperty({ type: 'integer', minimum: 0 }) members!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) pendingInvitations!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) activeTeams!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) activeProjects!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) activeTasks!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) overdueTasks!: number;
}
export class AdminDashboardResponse {
  @ApiProperty({ type: String, format: 'date-time' }) asOf!: string;
  @ApiProperty({ type: String, enum: ['ORGANIZATION'] }) scope!: 'ORGANIZATION';
  @ApiProperty({ type: AdminTotalsResponse }) totals!: AdminTotalsResponse;
  @ApiProperty({ type: TaskStatusesResponse }) taskStatuses!: TaskStatusesResponse;
  @ApiProperty({ type: InsightBillingResponse }) billing!: InsightBillingResponse;
}
export class AuditEventResponse {
  @ApiProperty({ type: String, format: 'uuid' }) id!: string;
  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'UTC timestamp with PostgreSQL microsecond precision.',
  })
  createdAt!: string;
  @ApiProperty({ type: String, enum: ['USER', 'SYSTEM'] }) actorType!: 'USER' | 'SYSTEM';
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) actorId!: string | null;
  @ApiProperty({ type: String }) action!: string;
  @ApiProperty({ type: String }) resourceType!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) resourceId!: string | null;
}
export class AuditPageResponse {
  @ApiProperty({ type: [AuditEventResponse], maxItems: 100 }) items!: AuditEventResponse[];
  @ApiProperty({ type: String, maxLength: 2048, nullable: true }) nextCursor!: string | null;
}
