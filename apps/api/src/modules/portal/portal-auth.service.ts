import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { branchScope } from '../../common/auth/branch-scope';
import { randomToken, sha256 } from '../../common/crypto';
import { AppException, notFound } from '../../common/errors';
import type { Env } from '../../config/env';
import { requestContext } from '../../infra/context/request-context';
import { MailService } from '../../infra/mail/mail.service';
import { MailTemplates } from '../../infra/mail/templates';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

const LINK_MINUTES = 15;
/** More links than this per student per hour are silently not sent (stops email bombing). */
const MAX_LINKS_PER_HOUR = 5;

export interface PortalPrincipal {
  sessionId: string;
  studentId: string;
  organizationId: string;
}

const invalidLink = () =>
  new AppException(
    HttpStatus.BAD_REQUEST,
    'LINK_INVALID',
    'This sign-in link is invalid or was already used. Request a new one.',
  );

/**
 * Students sign in without a password: they enter their email, get a single-use link
 * (15 minutes), and the link starts a session kept in an httpOnly cookie.
 *
 * The same email can belong to students at several consultancies; each gets its own link,
 * and a session is always for exactly one organisation.
 */
@Injectable()
export class PortalAuthService {
  private readonly logger = new Logger('Portal');

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly templates: MailTemplates,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** Always "succeeds", so the response never reveals whether an email is registered. */
  async requestLink(email: string): Promise<void> {
    // Unscoped: we don't know the organisation yet (like staff login).
    const students = await this.prisma.unscoped.student.findMany({
      where: { email },
      select: {
        id: true,
        organizationId: true,
        firstName: true,
        organization: { select: { name: true } },
      },
    });
    for (const s of students) {
      await requestContext.with({ organizationId: s.organizationId, actorType: 'PUBLIC' }, () =>
        this.sendLink(s.id, email, s.firstName, s.organization.name).catch((err: Error) =>
          // Never tell the caller; log without the address.
          this.logger.warn(`Portal link not sent: ${err.name}`),
        ),
      );
    }
  }

  /** Staff send the first link ("invite to portal") from the student's page. */
  async invite(studentId: string) {
    const s = await this.prisma.db.student.findFirst({
      where: { id: studentId, ...branchScope() },
      select: { id: true, email: true, firstName: true },
    });
    if (!s) throw notFound('Student');
    if (!s.email) {
      throw new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'STUDENT_EMAIL_REQUIRED',
        'Add the student’s email address first. The portal signs in by email.',
      );
    }
    const org = await this.prisma.db.organization.findFirstOrThrow({ select: { name: true } });
    const sent = await this.sendLink(s.id, s.email, s.firstName, org.name);
    if (!sent) {
      throw new AppException(
        HttpStatus.TOO_MANY_REQUESTS,
        'TOO_MANY_LINKS',
        'Several links were sent in the last hour. Ask the student to check their email.',
      );
    }
    return { sent: true };
  }

  private async sendLink(studentId: string, email: string, firstName: string, orgName: string) {
    const recent = await this.prisma.db.portalToken.count({
      where: { studentId, createdAt: { gt: new Date(Date.now() - 3_600_000) } },
    });
    if (recent >= MAX_LINKS_PER_HOUR) return false;
    const token = randomToken();
    await this.prisma.db.portalToken.create({
      data: {
        organizationId: requestContext.organizationId()!,
        studentId,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + LINK_MINUTES * 60_000),
      },
    });
    await this.mail.send(this.templates.portalLink(email, { orgName, firstName, token }));
    return true;
  }

  /** Link -> session. Returns the raw session token for the cookie. */
  async startSession(token: string) {
    const found = await this.prisma.unscoped.portalToken.findUnique({
      where: { tokenHash: sha256(token) },
      select: { id: true, organizationId: true, studentId: true, expiresAt: true, usedAt: true },
    });
    if (!found || found.usedAt) throw invalidLink();
    if (found.expiresAt < new Date()) {
      throw new AppException(
        HttpStatus.GONE,
        'LINK_EXPIRED',
        'This sign-in link has expired. Request a new one.',
      );
    }
    requestContext.set({
      organizationId: found.organizationId,
      actorType: 'STUDENT',
      studentId: found.studentId,
    });

    const days = this.config.get('PORTAL_SESSION_DAYS', { infer: true });
    const sessionToken = randomToken();
    const expiresAt = new Date(Date.now() + days * 86_400_000);
    await this.prisma.transaction(async (tx) => {
      // Single use, even if two tabs open the link at the same moment.
      const { count } = await tx.portalToken.updateMany({
        where: { id: found.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (count !== 1) throw invalidLink();
      await tx.portalSession.create({
        data: {
          organizationId: found.organizationId,
          studentId: found.studentId,
          tokenHash: sha256(sessionToken),
          expiresAt,
        },
      });
    });
    await this.audit.record({
      action: 'portal.login',
      entityType: 'Student',
      entityId: found.studentId,
    });
    return { sessionToken, expiresAt };
  }

  /** The cookie -> who is asking. Null if missing, expired or revoked. */
  async resolve(rawToken: string | undefined): Promise<PortalPrincipal | null> {
    if (!rawToken) return null;
    const s = await this.prisma.unscoped.portalSession.findUnique({
      where: { tokenHash: sha256(rawToken) },
      select: { id: true, organizationId: true, studentId: true, expiresAt: true, revokedAt: true },
    });
    if (!s || s.revokedAt || s.expiresAt < new Date()) return null;
    return { sessionId: s.id, studentId: s.studentId, organizationId: s.organizationId };
  }

  async endSession(rawToken: string | undefined) {
    const p = await this.resolve(rawToken);
    if (!p) return;
    await requestContext.with(
      { organizationId: p.organizationId, actorType: 'STUDENT', studentId: p.studentId },
      async () => {
        await this.prisma.db.portalSession.updateMany({
          where: { id: p.sessionId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await this.audit.record({
          action: 'portal.logout',
          entityType: 'Student',
          entityId: p.studentId,
        });
      },
    );
  }
}
