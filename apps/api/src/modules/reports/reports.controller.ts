import { Controller, Get, Param, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import { supportedFiscalYears } from '@krama/bs-date';
import {
  EXPORT_KINDS,
  type ExportKind,
  listAuditQuerySchema,
  reportPeriodSchema,
} from '@krama/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { RequirePermissions } from '../../common/auth/decorators';
import { ExportsService } from '../exports/exports.service';
import { AuditLogService } from './audit-log.service';
import { resolvePeriod } from './period';
import { ReportsService } from './reports.service';

type PeriodQuery = z.output<typeof reportPeriodSchema>;

@ApiTags('reports')
@ApiBearerAuth()
@Controller()
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly exports: ExportsService,
    private readonly auditLog: AuditLogService,
  ) {}

  /** Fiscal years that can be reported on (the BS calendar table limits this). */
  @RequirePermissions('report.read')
  @Get('reports/fiscal-years')
  fiscalYears() {
    return supportedFiscalYears().map((y) => ({
      startYear: y,
      label: `${y}/${String((y + 1) % 100).padStart(2, '0')}`,
    }));
  }

  /** `?fy=2083/84` or `?from=2026-07-17&to=2026-11-26`, optionally `&branchId=`. */
  @RequirePermissions('report.read')
  @Get('reports/dashboard')
  dashboard(@Query({ schema: reportPeriodSchema }) q: PeriodQuery) {
    return this.reports.dashboard(resolvePeriod(q));
  }

  /**
   * Compliance exports: `student-data`, `income-refunds`, `complaints`, as `csv` or `xlsx`.
   * Each download is recorded in the audit log.
   */
  @RequirePermissions('export.run')
  @ApiProduces('text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  @Get('exports/:kind/:format')
  async export(
    @Param('kind', { schema: z.enum(EXPORT_KINDS) }) kind: ExportKind,
    @Param('format', { schema: z.enum(['csv', 'xlsx']) }) format: 'csv' | 'xlsx',
    @Query({ schema: reportPeriodSchema }) q: PeriodQuery,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.exports.run(kind, format, resolvePeriod(q));
    res.setHeader('Cache-Control', 'no-store'); // personal data: never cache
    res.setHeader('X-Row-Count', String(file.rows));
    return new StreamableFile(file.body, {
      type: file.contentType,
      disposition: `attachment; filename="${file.fileName}"`,
      length: file.body.length,
    });
  }

  /** Owner only. Every data change and sign-in, newest first. */
  @RequirePermissions('audit.read')
  @Get('audit-logs')
  audit(@Query({ schema: listAuditQuerySchema }) q: z.output<typeof listAuditQuerySchema>) {
    return this.auditLog.list(q);
  }
}
