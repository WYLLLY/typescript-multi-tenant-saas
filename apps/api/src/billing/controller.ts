import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  RawBodyRequest,
  Req,
  UseGuards,
  applyDecorators,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  ApiBody,
  ApiCookieAuth,
  ApiExtraModels,
  ApiHeader,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { SessionGuard, type AuthenticatedRequest } from '../identity';
import { EmptyInput, parse } from '../identity/http';
import { problem } from '../identity/security';
import { BillingService } from './service';
import { WebhookInputError } from './webhook';
import {
  BillingIntentResponse,
  BillingOperationResponse,
  BillingStateResponse,
  SimulationInput,
  SimulationQueuedResponse,
  WebhookAcknowledgement,
} from './dto';
import { ProblemDetailsResponse } from '../work/dto';
function mutation() {
  return applyDecorators(
    ApiHeader({ name: 'Origin', required: true, schema: { type: 'string', format: 'uri' } }),
    ApiHeader({
      name: 'X-CSRF-Token',
      required: true,
      schema: { type: 'string', minLength: 43, maxLength: 43 },
    }),
    ApiHeader({
      name: 'Idempotency-Key',
      required: true,
      schema: { type: 'string', minLength: 16, maxLength: 128, pattern: '^[A-Za-z0-9_-]{16,128}$' },
    }),
  );
}
function errors() {
  return applyDecorators(
    ...[400, 401, 403, 404, 409, 422, 500, 503].map((status) =>
      ApiResponse({
        status,
        description:
          'Problem Details; authorization, validation, reservation or dependency failure.',
        content: {
          'application/problem+json': { schema: { $ref: getSchemaPath(ProblemDetailsResponse) } },
        },
      }),
    ),
  );
}
function empty() {
  return ApiBody({ schema: { type: 'object', additionalProperties: false } });
}
@ApiTags('billing')
@ApiCookieAuth('session')
@ApiExtraModels(ProblemDetailsResponse)
@errors()
@ApiParam({ name: 'org', type: String, format: 'uuid' })
@Controller('api/v1/organizations/:org/billing')
@UseGuards(SessionGuard)
export class BillingController {
  constructor(@Inject(BillingService) private readonly billing: BillingService) {}
  @Get()
  @ApiOperation({ operationId: 'getBillingState' })
  @ApiResponse({ status: 200, type: BillingStateResponse })
  state(@Req() req: AuthenticatedRequest, @Param('org') org: string) {
    return this.billing.state(req.principal, org);
  }
  @Post('checkout-sessions')
  @HttpCode(202)
  @mutation()
  @empty()
  @ApiOperation({ operationId: 'createSimulatedCheckout' })
  @ApiResponse({ status: 202, type: BillingIntentResponse })
  checkout(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    parse(EmptyInput, body);
    return this.billing.create(req.principal, org, 'CHECKOUT', key);
  }
  @Post('portal-sessions')
  @HttpCode(202)
  @mutation()
  @empty()
  @ApiOperation({ operationId: 'createSimulatedPortal' })
  @ApiResponse({ status: 202, type: BillingIntentResponse })
  portal(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    parse(EmptyInput, body);
    return this.billing.create(req.principal, org, 'PORTAL', key);
  }
  @Get('operations/:id')
  @ApiOperation({ operationId: 'getBillingOperation' })
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiResponse({ status: 200, type: BillingOperationResponse })
  operation(@Req() req: AuthenticatedRequest, @Param('org') org: string, @Param('id') id: string) {
    return this.billing.operation(req.principal, org, id);
  }
  @Post('simulation-events')
  @HttpCode(202)
  @mutation()
  @ApiBody({ type: SimulationInput })
  @ApiOperation({ operationId: 'simulateBillingEvent' })
  @ApiResponse({ status: 202, type: SimulationQueuedResponse })
  simulate(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    const input = parse(SimulationInput, body);
    return this.billing.simulate(req.principal, org, input.operationId, input.scenario, key);
  }
}
@ApiTags('simulation-webhooks')
@ApiExtraModels(ProblemDetailsResponse)
@errors()
@Controller('webhooks/stripe')
export class BillingWebhookController {
  constructor(@Inject(BillingService) private readonly billing: BillingService) {}
  @Post()
  @HttpCode(200)
  @ApiOperation({
    operationId: 'receiveSyntheticStripeWebhook',
    description:
      'Offline SDK verification of synthetic signed raw bytes. No external Stripe service.',
  })
  @ApiHeader({
    name: 'Stripe-Signature',
    required: true,
    schema: { type: 'string', maxLength: 2048 },
  })
  @ApiBody({
    schema: {
      type: 'object',
      description:
        'Signed synthetic Stripe event with account acct_sim_workspace and livemode=false. Original raw bytes are verified before durable allowlisted ingestion.',
    },
  })
  @ApiResponse({ status: 200, type: WebhookAcknowledgement })
  async webhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature: string | undefined,
  ) {
    if (!req.rawBody || !signature) problem(400, 'WEBHOOK_INVALID');
    try {
      await this.billing.inbox.ingest(
        req.rawBody,
        signature,
        process.env.SIMULATION_WEBHOOK_SECRET!,
      );
    } catch (error) {
      if (
        error instanceof Error &&
        (error instanceof WebhookInputError ||
          error.name.includes('Stripe') ||
          error.name === 'ZodError' ||
          error.message === 'WEBHOOK_INVALID')
      )
        problem(400, 'WEBHOOK_INVALID');
      problem(503, 'WEBHOOK_UNAVAILABLE');
    }
    return { received: true };
  }
}
