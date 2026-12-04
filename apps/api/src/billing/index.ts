import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity';
import { TenantDatabase } from '../database/tenant-database';
import { BillingController, BillingWebhookController } from './controller';
import { BillingRepository } from './repository';
import { BillingService } from './service';
@Module({
  imports: [IdentityModule],
  controllers: [BillingController, BillingWebhookController],
  providers: [
    BillingRepository,
    BillingService,
    {
      provide: TenantDatabase,
      useFactory: () => new TenantDatabase(process.env.TENANT_DATABASE_URL!),
    },
  ],
})
export class BillingModule {}
