import { Controller, Get, Inject, Param, Query, Req, UseGuards } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiExtraModels,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { SessionGuard, type AuthenticatedRequest } from '../identity';
import { ProblemDetailsResponse } from '../work/dto';
import { DashboardResponse, AdminDashboardResponse, AuditPageResponse } from './dto';
import { noQuery, auditQuery } from './rules';
import { InsightsService } from './service';
function insightError(status: number) {
  return ApiResponse({
    status,
    description: 'Bounded Problem Details; no private data or database errors.',
    content: {
      'application/problem+json': { schema: { $ref: getSchemaPath(ProblemDetailsResponse) } },
    },
  });
}
@ApiTags('insights')
@ApiCookieAuth('session')
@ApiExtraModels(ProblemDetailsResponse)
@ApiParam({ name: 'org', format: 'uuid' })
@insightError(401)
@insightError(403)
@insightError(404)
@insightError(422)
@insightError(503)
@UseGuards(SessionGuard)
@Controller('api/v1/organizations/:org')
export class InsightsController {
  constructor(@Inject(InsightsService) private readonly insights: InsightsService) {}
  @Get('dashboard')
  @ApiOperation({
    summary: 'Current visible active work and confirmed billing policy; no query parameters.',
  })
  @ApiResponse({
    status: 200,
    type: DashboardResponse,
    headers: { 'Cache-Control': { schema: { type: 'string', enum: ['private, no-store'] } } },
  })
  dashboard(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Query() raw: Record<string, unknown>,
  ) {
    noQuery(raw);
    return this.insights.dashboard(req.principal, org);
  }
  @Get('admin-dashboard')
  @ApiOperation({
    summary: 'Organization aggregates for current OWNER or ADMIN only; no query parameters.',
  })
  @ApiResponse({
    status: 200,
    type: AdminDashboardResponse,
    headers: { 'Cache-Control': { schema: { type: 'string', enum: ['private, no-store'] } } },
  })
  admin(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Query() raw: Record<string, unknown>,
  ) {
    noQuery(raw);
    return this.insights.admin(req.principal, org);
  }
  @Get('audit-events')
  @ApiOperation({
    summary:
      'Redacted admin audit, stable microsecond keyset, session/filter-bound signed cursor and 500000-byte response maximum.',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
  })
  @ApiQuery({
    name: 'cursor',
    required: false,
    schema: { type: 'string', minLength: 1, maxLength: 2048 },
  })
  @ApiQuery({
    name: 'action',
    required: false,
    schema: { type: 'string', minLength: 1, maxLength: 80, pattern: '^[a-z0-9._-]{1,80}$' },
  })
  @ApiQuery({
    name: 'resourceType',
    required: false,
    schema: { type: 'string', minLength: 1, maxLength: 40, pattern: '^[a-z0-9._-]{1,40}$' },
  })
  @ApiQuery({
    name: 'actorType',
    required: false,
    schema: { type: 'string', enum: ['USER', 'SYSTEM'] },
  })
  @ApiQuery({ name: 'fromDate', required: false, schema: { type: 'string', format: 'date' } })
  @ApiQuery({ name: 'toDate', required: false, schema: { type: 'string', format: 'date' } })
  @ApiResponse({
    status: 200,
    type: AuditPageResponse,
    headers: { 'Cache-Control': { schema: { type: 'string', enum: ['private, no-store'] } } },
  })
  audit(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Query() raw: Record<string, unknown>,
  ) {
    return this.insights.audit(req.principal, org, auditQuery(raw));
  }
}
