import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  acknowledgeAgreementSchema,
  ackTokenParamSchema,
  createAgreementSchema,
  idParamSchema,
  reasonSchema,
  signedCopySchema,
  updateAgreementSchema,
} from '@krama/shared';
import { z } from 'zod';
import {
  type AuthPrincipal,
  CurrentUser,
  Public,
  RequirePermissions,
} from '../../common/auth/decorators';
import { requestContext } from '../../infra/context/request-context';
import { AgreementAcknowledgementService } from './agreement-acknowledgement.service';
import { AgreementsService } from './agreements.service';

@ApiTags('agreements')
@ApiBearerAuth()
@Controller()
export class AgreementsController {
  constructor(private readonly agreements: AgreementsService) {}

  /** Creates a DRAFT from a template. One live (non-void) agreement per case. */
  @RequirePermissions('agreement.write')
  @Post('cases/:caseId/agreements')
  create(
    @CurrentUser() actor: AuthPrincipal,
    @Param('caseId', { schema: idParamSchema }) caseId: string,
    @Body({ schema: createAgreementSchema }) body: z.output<typeof createAgreementSchema>,
  ) {
    return this.agreements.create(actor, caseId, body);
  }

  @RequirePermissions('agreement.read')
  @Get('agreements/:id')
  get(@Param('id', { schema: idParamSchema }) id: string) {
    return this.agreements.get(id);
  }

  /** DRAFT only. Replaces the fee lines when `feeItems` is given. */
  @RequirePermissions('agreement.write')
  @Patch('agreements/:id')
  update(
    @CurrentUser() actor: AuthPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: updateAgreementSchema }) body: z.output<typeof updateAgreementSchema>,
  ) {
    return this.agreements.update(actor, id, body);
  }

  /** Freezes the content, generates the PDF and emails the student a link (if they have an email). */
  @RequirePermissions('agreement.write')
  @HttpCode(HttpStatus.OK)
  @Post('agreements/:id/send')
  send(@CurrentUser() actor: AuthPrincipal, @Param('id', { schema: idParamSchema }) id: string) {
    return this.agreements.send(actor, id);
  }

  @RequirePermissions('agreement.write')
  @HttpCode(HttpStatus.OK)
  @Post('agreements/:id/resend-link')
  resendLink(
    @CurrentUser() actor: AuthPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
  ) {
    return this.agreements.resendLink(actor, id);
  }

  /** Acknowledge with a signed paper copy, uploaded first as a SIGNED_AGREEMENT document. */
  @RequirePermissions('agreement.write')
  @HttpCode(HttpStatus.OK)
  @Post('agreements/:id/signed-copy')
  signedCopy(
    @CurrentUser() actor: AuthPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: signedCopySchema }) body: z.output<typeof signedCopySchema>,
  ) {
    return this.agreements.acknowledgeWithSignedCopy(actor, id, body.documentId);
  }

  /** Drafts can be discarded by whoever can write agreements; sent ones need agreement.void. */
  @RequirePermissions('agreement.write')
  @HttpCode(HttpStatus.OK)
  @Post('agreements/:id/void')
  void(
    @CurrentUser() actor: AuthPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: reasonSchema }) body: z.output<typeof reasonSchema>,
  ) {
    return this.agreements.void(actor, id, body.reason);
  }

  /** Short-lived presigned URL for the PDF the student received. */
  @RequirePermissions('agreement.read')
  @Get('agreements/:id/pdf-url')
  pdfUrl(@Param('id', { schema: idParamSchema }) id: string) {
    return this.agreements.pdfUrl(id);
  }

  @RequirePermissions('agreement.read')
  @Get('agreements/:id/signed-copy-url')
  signedCopyUrl(@Param('id', { schema: idParamSchema }) id: string) {
    return this.agreements.signedCopyUrl(id);
  }
}

const tokenBody = z.object({ token: ackTokenParamSchema });
const acknowledgeBody = acknowledgeAgreementSchema.extend({ token: ackTokenParamSchema });

/**
 * The student's side, through the emailed link. The token travels in the body, not the URL,
 * so it never ends up in access logs or browser history on a shared computer.
 */
@ApiTags('public')
@Public()
@Controller('public/agreements')
export class PublicAgreementsController {
  constructor(private readonly acknowledgement: AgreementAcknowledgementService) {}

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('view')
  view(@Body({ schema: tokenBody }) body: z.output<typeof tokenBody>) {
    return this.acknowledgement.view(body.token);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('acknowledge')
  acknowledge(@Body({ schema: acknowledgeBody }) body: z.output<typeof acknowledgeBody>) {
    const ctx = requestContext.get();
    return this.acknowledgement.acknowledgeWithLink(body.token, {
      fullName: body.fullName,
      ip: ctx?.ip ?? null,
      userAgent: ctx?.userAgent ?? null,
    });
  }
}
