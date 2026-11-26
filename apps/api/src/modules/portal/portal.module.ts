import { Module } from '@nestjs/common';
import { ComplianceModule } from '../compliance.module';
import { PortalAuthService } from './portal-auth.service';
import {
  PortalAuthController,
  PortalController,
  PortalInviteController,
} from './portal.controller';
import { PortalGuard } from './portal.guard';
import { PortalService } from './portal.service';

/** The student portal: magic-link sign-in and the student's read-mostly view of their cases. */
@Module({
  imports: [ComplianceModule],
  controllers: [PortalAuthController, PortalController, PortalInviteController],
  providers: [PortalAuthService, PortalService, PortalGuard],
})
export class PortalModule {}
