import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity';
import { TenantDatabase } from '../database/tenant-database';
import { InsightsController } from './controller';
import { InsightsRepository } from './repository';
import { InsightsService } from './service';
@Module({
  imports: [IdentityModule],
  controllers: [InsightsController],
  providers: [
    InsightsRepository,
    InsightsService,
    {
      provide: TenantDatabase,
      useFactory: () => new TenantDatabase(process.env.TENANT_DATABASE_URL!),
    },
  ],
})
export class InsightsModule {}
