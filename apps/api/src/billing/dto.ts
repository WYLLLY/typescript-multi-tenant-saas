import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsUUID } from 'class-validator';
import { SCENARIOS, type Scenario, type OperationKind, type OperationState } from './types';
export const OPERATION_STATES = [
  'PENDING',
  'PROCESSING',
  'OPEN',
  'UNKNOWN',
  'COMPLETED',
  'EXPIRED',
  'FAILED',
] as const;
export class SimulationInput {
  @ApiProperty({ type: String, format: 'uuid' }) @IsUUID() operationId!: string;
  @ApiProperty({ type: String, enum: SCENARIOS }) @IsIn(SCENARIOS) scenario!: Scenario;
}
export class BillingLimitsResponse {
  @ApiProperty({ type: 'integer', minimum: 0 }) members!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) teams!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) projects!: number;
}
export class BillingStateResponse {
  @ApiProperty({ type: String, enum: ['SIMULATION'] }) mode!: 'SIMULATION';
  @ApiProperty({ type: String, enum: ['FREE', 'PRO'] }) plan!: 'FREE' | 'PRO';
  @ApiProperty({ type: String }) status!: string;
  @ApiProperty({ type: Boolean }) growthAllowed!: boolean;
  @ApiProperty({ type: String, enum: ['BILLING_STALE'], nullable: true }) reason!:
    'BILLING_STALE' | null;
  @ApiProperty({ type: BillingLimitsResponse }) limits!: BillingLimitsResponse;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) graceEndsAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) staleAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) lastSyncedAt!: string | null;
  @ApiProperty({ type: Boolean }) cancelAtPeriodEnd!: boolean;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) periodEnd!: string | null;
  @ApiProperty({ type: Boolean }) canManage!: boolean;
  @ApiPropertyOptional({
    type: BillingLimitsResponse,
    description: 'Only organization owner/admin receives usage totals.',
  })
  usage?: BillingLimitsResponse;
  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Durable checkout reservation; owner only.',
  })
  operationId?: string | null;
}
export class BillingIntentResponse {
  @ApiProperty({ type: String, format: 'uuid' }) operationId!: string;
  @ApiProperty({ type: String, enum: OPERATION_STATES }) state!: OperationState;
}
export class BillingOperationResponse extends BillingIntentResponse {
  @ApiProperty({ type: String, enum: ['CHECKOUT', 'PORTAL', 'SIMULATION'] }) kind!: OperationKind;
  @ApiPropertyOptional({
    type: String,
    format: 'uri',
    description: 'Fixed same-origin local simulation target only.',
  })
  url?: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) expiresAt!: string | null;
}
export class SimulationQueuedResponse {
  @ApiProperty({ type: String }) eventId!: string;
  @ApiProperty({ type: String, enum: ['QUEUED'] }) state!: 'QUEUED';
}
export class WebhookAcknowledgement {
  @ApiProperty({ type: Boolean, enum: [true] }) received!: true;
}
