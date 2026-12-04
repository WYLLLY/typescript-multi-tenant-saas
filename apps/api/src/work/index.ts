import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity';
import { TenantDatabase } from '../database/tenant-database';
import { WorkController } from './controller';
import { WorkRepository } from './repository';
import { WorkService } from './service';
@Module({
  imports: [IdentityModule],
  controllers: [WorkController],
  providers: [
    WorkRepository,
    WorkService,
    {
      provide: TenantDatabase,
      useFactory: () => new TenantDatabase(process.env.TENANT_DATABASE_URL!),
    },
  ],
})
export class WorkModule {}
