import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  applyChecklistSchema,
  checklistTemplateSchema,
  confirmUploadSchema,
  createRequirementSchema,
  idParamSchema,
  listDocumentsQuerySchema,
  reasonSchema,
  requestUploadSchema,
  verifyDocumentSchema,
} from '@krama/shared';
import type { z } from 'zod';
import { type AuthPrincipal, CurrentUser, RequirePermissions } from '../../common/auth/decorators';
import { ChecklistsService } from './checklists.service';
import { DocumentsService } from './documents.service';

type ChecklistBody = z.output<typeof checklistTemplateSchema>;

@ApiTags('documents')
@ApiBearerAuth()
@Controller('checklist-templates')
export class ChecklistsController {
  constructor(private readonly checklists: ChecklistsService) {}

  @RequirePermissions('document.read')
  @Get()
  list() {
    return this.checklists.list();
  }

  @RequirePermissions('document.read')
  @Get(':id')
  get(@Param('id', { schema: idParamSchema }) id: string) {
    return this.checklists.get(id);
  }

  @RequirePermissions('checklist.manage')
  @Post()
  create(@Body({ schema: checklistTemplateSchema }) body: ChecklistBody) {
    return this.checklists.create(body);
  }

  /** Replaces name, destination and items. Cases keep the copy they already have. */
  @RequirePermissions('checklist.manage')
  @Put(':id')
  update(
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: checklistTemplateSchema }) body: ChecklistBody,
  ) {
    return this.checklists.update(id, body);
  }

  @RequirePermissions('checklist.manage')
  @HttpCode(HttpStatus.OK)
  @Post(':id/archive')
  archive(@Param('id', { schema: idParamSchema }) id: string) {
    return this.checklists.archive(id);
  }
}

@ApiTags('documents')
@ApiBearerAuth()
@Controller()
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  /** Queue across cases: `status=UPLOADED` to verify, `expiringWithinDays=30` for renewals. */
  @RequirePermissions('document.read')
  @Get('documents')
  list(@Query({ schema: listDocumentsQuerySchema }) q: z.output<typeof listDocumentsQuerySchema>) {
    return this.documents.list(q);
  }

  @RequirePermissions('document.read')
  @Get('cases/:caseId/documents')
  forCase(@Param('caseId', { schema: idParamSchema }) caseId: string) {
    return this.documents.forCase(caseId);
  }

  /** Copies a checklist's items onto the case (document types it already has are skipped). */
  @RequirePermissions('document.write')
  @HttpCode(HttpStatus.OK)
  @Post('cases/:caseId/checklist')
  applyChecklist(
    @CurrentUser() actor: AuthPrincipal,
    @Param('caseId', { schema: idParamSchema }) caseId: string,
    @Body({ schema: applyChecklistSchema }) body: z.output<typeof applyChecklistSchema>,
  ) {
    return this.documents.applyChecklist(actor, caseId, body.templateId);
  }

  @RequirePermissions('document.write')
  @Post('cases/:caseId/requirements')
  addRequirement(
    @CurrentUser() actor: AuthPrincipal,
    @Param('caseId', { schema: idParamSchema }) caseId: string,
    @Body({ schema: createRequirementSchema }) body: z.output<typeof createRequirementSchema>,
  ) {
    return this.documents.addRequirement(actor, caseId, body);
  }

  @RequirePermissions('document.write')
  @Delete('requirements/:id')
  removeRequirement(
    @CurrentUser() actor: AuthPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
  ) {
    return this.documents.removeRequirement(actor, id);
  }

  /**
   * Step 1 of an upload: returns a presigned PUT URL (5 minutes) for a server-chosen key.
   * PUT the file there with the returned headers, then call `confirm`.
   */
  @RequirePermissions('document.write')
  @Post('cases/:caseId/documents/upload-url')
  requestUpload(
    @CurrentUser() actor: AuthPrincipal,
    @Param('caseId', { schema: idParamSchema }) caseId: string,
    @Body({ schema: requestUploadSchema }) body: z.output<typeof requestUploadSchema>,
  ) {
    return this.documents.requestUpload(actor, caseId, body);
  }

  /** Step 2: checks the stored object's size and type, then marks the document UPLOADED. */
  @RequirePermissions('document.write')
  @HttpCode(HttpStatus.OK)
  @Post('documents/:id/confirm')
  confirm(
    @CurrentUser() actor: AuthPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: confirmUploadSchema }) body: z.output<typeof confirmUploadSchema>,
  ) {
    return this.documents.confirm(actor, id, body.expiresOn);
  }

  @RequirePermissions('document.verify')
  @HttpCode(HttpStatus.OK)
  @Post('documents/:id/verify')
  verify(
    @CurrentUser() actor: AuthPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: verifyDocumentSchema }) body: z.output<typeof verifyDocumentSchema>,
  ) {
    return this.documents.verify(actor, id, body.expiresOn);
  }

  @RequirePermissions('document.verify')
  @HttpCode(HttpStatus.OK)
  @Post('documents/:id/reject')
  reject(
    @CurrentUser() actor: AuthPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: reasonSchema }) body: z.output<typeof reasonSchema>,
  ) {
    return this.documents.reject(actor, id, body.reason);
  }

  /** Presigned GET URL, valid for 5 minutes. */
  @RequirePermissions('document.read')
  @Get('documents/:id/download-url')
  downloadUrl(@Param('id', { schema: idParamSchema }) id: string) {
    return this.documents.downloadUrl(id);
  }
}
