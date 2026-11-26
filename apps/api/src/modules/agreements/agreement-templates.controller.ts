import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { agreementTemplateSchema, idParamSchema } from '@krama/shared';
import type { z } from 'zod';
import { RequirePermissions } from '../../common/auth/decorators';
import { AgreementTemplatesService } from './agreement-templates.service';

type TemplateBody = z.output<typeof agreementTemplateSchema>;

@ApiTags('agreements')
@ApiBearerAuth()
@Controller('agreement-templates')
export class AgreementTemplatesController {
  constructor(private readonly templates: AgreementTemplatesService) {}

  /** The latest version of each active template. */
  @RequirePermissions('agreement.read')
  @Get()
  list() {
    return this.templates.list();
  }

  @RequirePermissions('agreement.read')
  @Get(':id')
  get(@Param('id', { schema: idParamSchema }) id: string) {
    return this.templates.get(id);
  }

  @RequirePermissions('agreementTemplate.manage')
  @Post()
  create(@Body({ schema: agreementTemplateSchema }) body: TemplateBody) {
    return this.templates.create(body);
  }

  /** Templates are never edited in place: this creates the next version. */
  @RequirePermissions('agreementTemplate.manage')
  @Post(':id/versions')
  newVersion(
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: agreementTemplateSchema }) body: TemplateBody,
  ) {
    return this.templates.newVersion(id, body);
  }

  @RequirePermissions('agreementTemplate.manage')
  @HttpCode(HttpStatus.OK)
  @Post(':id/archive')
  archive(@Param('id', { schema: idParamSchema }) id: string) {
    return this.templates.archive(id);
  }
}
