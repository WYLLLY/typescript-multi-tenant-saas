import { Module } from '@nestjs/common';
import { IdentityController } from './controller';
import { IdentityRepository } from './repository';
import { IdentityService } from './service';
import { SessionGuard } from './http';
@Module({
  controllers: [IdentityController],
  providers: [IdentityRepository, IdentityService, SessionGuard],
  exports: [IdentityService, SessionGuard],
})
export class IdentityModule {}
export { IdentityService, IdentityRepository, SessionGuard };
export { ProblemFilter } from './http';
export type { AuthenticatedPrincipal, AuthenticatedRequest } from './types';
