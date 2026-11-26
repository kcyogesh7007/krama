import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  acknowledgeAgreementSchema,
  confirmUploadSchema,
  idParamSchema,
  portalLinkSchema,
  portalSessionSchema,
  portalUploadSchema,
} from '@krama/shared';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { Public, RequirePermissions } from '../../common/auth/decorators';
import type { Env } from '../../config/env';
import { requestContext } from '../../infra/context/request-context';
import { AgreementAcknowledgementService } from '../agreements/agreement-acknowledgement.service';
import { DocumentsService } from '../documents/documents.service';
import { type PortalPrincipal, PortalAuthService } from './portal-auth.service';
import {
  CurrentStudent,
  PORTAL_COOKIE,
  PORTAL_COOKIE_PATH,
  PortalGuard,
  readPortalCookie,
} from './portal.guard';
import { PortalService } from './portal.service';

/** Signing in. Public, rate-limited, and never reveals whether an email is known. */
@ApiTags('portal')
@Public()
@Controller('portal')
export class PortalAuthController {
  constructor(
    private readonly auth: PortalAuthService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** Emails a sign-in link if the address belongs to a student. Always answers 202. */
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.ACCEPTED)
  @Post('magic-link')
  async magicLink(@Body({ schema: portalLinkSchema }) body: z.output<typeof portalLinkSchema>) {
    await this.auth.requestLink(body.email);
    return { sent: true };
  }

  /** Exchanges the emailed token for a session cookie (httpOnly, SameSite=Strict, portal path only). */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('session')
  async session(
    @Body({ schema: portalSessionSchema }) body: z.output<typeof portalSessionSchema>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { sessionToken, expiresAt } = await this.auth.startSession(body.token);
    res.cookie(PORTAL_COOKIE, sessionToken, {
      httpOnly: true,
      secure: this.config.get('COOKIE_SECURE', { infer: true }),
      sameSite: 'strict',
      path: PORTAL_COOKIE_PATH,
      expires: expiresAt,
    });
    return { signedIn: true, expiresAt };
  }

  @HttpCode(HttpStatus.OK)
  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.endSession(readPortalCookie(req));
    res.clearCookie(PORTAL_COOKIE, { path: PORTAL_COOKIE_PATH });
    return { signedOut: true };
  }
}

/**
 * The student's own data. Read-only except two things the rules allow students to do:
 * acknowledge their agreement and upload the documents they were asked for.
 */
@ApiTags('portal')
@ApiCookieAuth(PORTAL_COOKIE)
@Public()
@UseGuards(PortalGuard)
@Controller('portal')
export class PortalController {
  constructor(
    private readonly portal: PortalService,
    private readonly acknowledgement: AgreementAcknowledgementService,
    private readonly documents: DocumentsService,
  ) {}

  @Get('me')
  me(@CurrentStudent() s: PortalPrincipal) {
    return this.portal.me(s.studentId);
  }

  @Get('cases/:id')
  caseView(
    @CurrentStudent() s: PortalPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
  ) {
    return this.portal.caseView(s.studentId, id);
  }

  @Get('agreements/:id')
  agreement(
    @CurrentStudent() s: PortalPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
  ) {
    return this.acknowledgement.viewForStudent(s.studentId, id);
  }

  @Get('agreements/:id/pdf-url')
  agreementPdf(
    @CurrentStudent() s: PortalPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
  ) {
    return this.portal.agreementPdfUrl(s.studentId, id);
  }

  @HttpCode(HttpStatus.OK)
  @Post('agreements/:id/acknowledge')
  acknowledge(
    @CurrentStudent() s: PortalPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: acknowledgeAgreementSchema }) body: z.output<typeof acknowledgeAgreementSchema>,
  ) {
    const ctx = requestContext.get();
    return this.acknowledgement.acknowledgeAsStudent(id, s.studentId, {
      fullName: body.fullName,
      ip: ctx?.ip ?? null,
      userAgent: ctx?.userAgent ?? null,
    });
  }

  @Get('payments/:id/receipt-url')
  receipt(
    @CurrentStudent() s: PortalPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
  ) {
    return this.portal.receiptUrl(s.studentId, id);
  }

  /** Presigned upload for a document the consultancy asked this student for. */
  @Post('cases/:caseId/documents/upload-url')
  uploadUrl(
    @CurrentStudent() s: PortalPrincipal,
    @Param('caseId', { schema: idParamSchema }) caseId: string,
    @Body({ schema: portalUploadSchema }) body: z.output<typeof portalUploadSchema>,
  ) {
    return this.documents.requestStudentUpload(s.studentId, caseId, body);
  }

  @HttpCode(HttpStatus.OK)
  @Post('documents/:id/confirm')
  confirm(
    @CurrentStudent() s: PortalPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: confirmUploadSchema }) body: z.output<typeof confirmUploadSchema>,
  ) {
    return this.documents.confirmStudentUpload(s.studentId, id, body.expiresOn);
  }
}

/** Staff side: send a student their first portal link. */
@ApiTags('portal')
@ApiBearerAuth()
@Controller('students')
export class PortalInviteController {
  constructor(private readonly auth: PortalAuthService) {}

  @RequirePermissions('student.write')
  @HttpCode(HttpStatus.OK)
  @Post(':id/portal-invite')
  invite(@Param('id', { schema: idParamSchema }) id: string) {
    return this.auth.invite(id);
  }
}
