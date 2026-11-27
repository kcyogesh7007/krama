import { Module } from '@nestjs/common';
import { ComplaintsController } from '../complaints/complaints.controller';
import { ComplaintsService } from '../complaints/complaints.service';
import { ExportsService } from '../exports/exports.service';
import { AuditLogService } from './audit-log.service';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

/** Phase 5: dashboard, compliance exports, complaints register and the audit log viewer. */
@Module({
  controllers: [ReportsController, ComplaintsController],
  providers: [ReportsService, ExportsService, AuditLogService, ComplaintsService],
})
export class ReportsModule {}
