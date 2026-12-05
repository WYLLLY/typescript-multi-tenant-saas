import 'reflect-metadata';
import {
  Controller,
  Get,
  Module,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { TenantDatabase } from './database/tenant-database';
import { IdentityModule, ProblemFilter } from './identity';
import { OrganizationsModule } from './organizations';
import { WorkModule } from './work';
import { BillingModule } from './billing';
import { InsightsModule } from './insights';
import { apiRuntime } from '../../../packages/runtime/src/config';
import { createOperations, type Operations } from '../../../packages/runtime/src/operations';
import type { DestinationStream } from 'pino';

@Injectable()
class ApiOperations {
  private value?: Operations;
  initialize(sink?: DestinationStream) {
    return (this.value = createOperations('api', sink));
  }
  async onModuleDestroy() {
    await this.value?.close();
  }
}

@Controller('api/v1/health')
class HealthController {
  constructor(@Inject(TenantDatabase) private readonly db: TenantDatabase) {}
  @Get('live') live() {
    return { status: 'ok' };
  }
  @Get('ready') async ready() {
    let ready = false;
    try {
      ready = await this.db.readiness();
    } catch {
      /* Dependency failure closes readiness without leaking DB errors. */
    }
    if (!ready)
      throw new ServiceUnavailableException('Database security prerequisites unavailable');
    return { status: 'ready' };
  }
}
@Module({
  imports: [IdentityModule, OrganizationsModule, WorkModule, BillingModule, InsightsModule],
  controllers: [HealthController],
  providers: [
    ApiOperations,
    {
      provide: TenantDatabase,
      useFactory: () => new TenantDatabase(process.env.TENANT_DATABASE_URL!),
    },
  ],
})
class AppModule {}

export async function createApi(options: { operationSink?: DestinationStream } = {}) {
  apiRuntime();
  if (
    !process.env.BFF_TOKEN ||
    process.env.BFF_TOKEN.length < 32 ||
    !process.env.TENANT_DATABASE_URL
  ) {
    throw new Error('Missing API security configuration');
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: false,
    rawBody: true,
  });
  const express = app.getHttpAdapter().getInstance();
  const operations = app.get(ApiOperations).initialize(options.operationSink);
  express.set('trust proxy', false);
  express.disable('x-powered-by');
  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestId = randomUUID();
    const finishOperation = operations.begin('http.request', { requestId, method: req.method });
    res.once('finish', () => finishOperation({ status: res.statusCode }));
    res.setHeader('X-Request-ID', requestId);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Vary', 'Cookie');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const expected = Buffer.from(process.env.BFF_TOKEN!);
    const supplied = Buffer.from(req.get('X-BFF-Token') ?? '');
    if (req.path === '/webhooks/stripe' && req.method === 'POST') return next();
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      res.status(401).json({
        type: 'about:blank',
        title: 'Unauthorized',
        status: 401,
        code: 'BFF_REQUIRED',
        requestId,
      });
      return;
    }
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      req.get('Origin') !== process.env.PUBLIC_ORIGIN
    ) {
      res.status(403).json({
        type: 'about:blank',
        title: 'Forbidden',
        status: 403,
        code: 'ORIGIN_INVALID',
        requestId,
      });
      return;
    }
    next();
  });
  app.useBodyParser('json', { limit: '64kb' });
  app.useGlobalFilters(new ProblemFilter());
  app.enableShutdownHooks();
  return app;
}
