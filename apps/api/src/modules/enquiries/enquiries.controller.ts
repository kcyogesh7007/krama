import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  assignEnquirySchema,
  completeFollowUpSchema,
  convertEnquirySchema,
  createEnquirySchema,
  createFollowUpSchema,
  idParamSchema,
  listEnquiriesQuerySchema,
  updateEnquirySchema,
} from '@krama/shared';
import type { z } from 'zod';
import { type AuthPrincipal, CurrentUser, RequirePermissions } from '../../common/auth/decorators';
import { EnquiriesService } from './enquiries.service';

@ApiTags('enquiries')
@ApiBearerAuth()
@Controller('enquiries')
export class EnquiriesController {
  constructor(private readonly enquiries: EnquiriesService) {}

  @RequirePermissions('enquiry.read')
  @Get()
  list(
    @Query({ schema: listEnquiriesQuerySchema }) query: z.output<typeof listEnquiriesQuerySchema>,
  ) {
    return this.enquiries.list(query);
  }

  @RequirePermissions('enquiry.read')
  @Get(':id')
  get(@Param('id', { schema: idParamSchema }) id: string) {
    return this.enquiries.get(id);
  }

  @RequirePermissions('enquiry.write')
  @Post()
  create(
    @CurrentUser() actor: AuthPrincipal,
    @Body({ schema: createEnquirySchema }) body: z.output<typeof createEnquirySchema>,
  ) {
    return this.enquiries.create(actor, body);
  }

  @RequirePermissions('enquiry.write')
  @Patch(':id')
  update(
    @CurrentUser() actor: AuthPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: updateEnquirySchema }) body: z.output<typeof updateEnquirySchema>,
  ) {
    return this.enquiries.update(actor, id, body);
  }

  @RequirePermissions('enquiry.write')
  @HttpCode(HttpStatus.OK)
  @Post(':id/assign')
  assign(
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: assignEnquirySchema }) body: z.output<typeof assignEnquirySchema>,
  ) {
    return this.enquiries.assign(id, body.userId);
  }

  @RequirePermissions('enquiry.write')
  @Post(':id/follow-ups')
  addFollowUp(
    @CurrentUser() actor: AuthPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: createFollowUpSchema }) body: z.output<typeof createFollowUpSchema>,
  ) {
    return this.enquiries.addFollowUp(actor, id, body);
  }

  @RequirePermissions('enquiry.write')
  @HttpCode(HttpStatus.OK)
  @Post(':id/follow-ups/:followUpId/complete')
  completeFollowUp(
    @Param('id', { schema: idParamSchema }) id: string,
    @Param('followUpId', { schema: idParamSchema }) followUpId: string,
    @Body({ schema: completeFollowUpSchema }) body: z.output<typeof completeFollowUpSchema>,
  ) {
    return this.enquiries.completeFollowUp(id, followUpId, body);
  }

  /** Creates the student and a case at COUNSELLING. 409 STUDENT_EXISTS carries meta.studentId. */
  @RequirePermissions('enquiry.write', 'student.write', 'case.write')
  @Post(':id/convert')
  convert(
    @CurrentUser() actor: AuthPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: convertEnquirySchema }) body: z.output<typeof convertEnquirySchema>,
  ) {
    return this.enquiries.convert(actor, id, body);
  }
}
