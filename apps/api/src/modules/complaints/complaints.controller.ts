import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  createComplaintSchema,
  idParamSchema,
  listComplaintsQuerySchema,
  updateComplaintSchema,
} from '@krama/shared';
import type { z } from 'zod';
import { type AuthPrincipal, CurrentUser, RequirePermissions } from '../../common/auth/decorators';
import { ComplaintsService } from './complaints.service';

@ApiTags('complaints')
@ApiBearerAuth()
@Controller('complaints')
export class ComplaintsController {
  constructor(private readonly complaints: ComplaintsService) {}

  @RequirePermissions('complaint.read')
  @Get()
  list(
    @Query({ schema: listComplaintsQuerySchema }) q: z.output<typeof listComplaintsQuerySchema>,
  ) {
    return this.complaints.list(q);
  }

  @RequirePermissions('complaint.read')
  @Get(':id')
  get(@Param('id', { schema: idParamSchema }) id: string) {
    return this.complaints.get(id);
  }

  /** Gets a reference number like CMP-2083/84-0007. Link a case with `caseNumber`. */
  @RequirePermissions('complaint.write')
  @Post()
  create(
    @CurrentUser() actor: AuthPrincipal,
    @Body({ schema: createComplaintSchema }) body: z.output<typeof createComplaintSchema>,
  ) {
    return this.complaints.create(actor, body);
  }

  /** Status, category, assignee and resolution. The original description never changes. */
  @RequirePermissions('complaint.write')
  @Patch(':id')
  update(
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: updateComplaintSchema }) body: z.output<typeof updateComplaintSchema>,
  ) {
    return this.complaints.update(id, body);
  }
}
