import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity';
import { TenantDatabase } from '../database/tenant-database';
import { OrganizationsController } from './controller';
import { OrganizationsService } from './service';
import { OrganizationsRepository } from './repository';
@Module({
  imports: [IdentityModule],
  controllers: [OrganizationsController],
  providers: [
    OrganizationsService,
    OrganizationsRepository,
    {
      provide: TenantDatabase,
      useFactory: () => new TenantDatabase(process.env.TENANT_DATABASE_URL!),
    },
  ],
  exports: [OrganizationsService],
})
export class OrganizationsModule {}
