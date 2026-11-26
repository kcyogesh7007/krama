import { HttpStatus, Injectable } from '@nestjs/common';
import type { CreateInviteInput } from '@krama/shared';
import { branchScope } from '../../common/auth/branch-scope';
import type { AuthPrincipal } from '../../common/auth/decorators';
import { AppException, notFound } from '../../common/errors';
import { randomToken, sha256 } from '../../common/crypto';
import { tenantId } from '../../infra/context/request-context';
import { MailService } from '../../infra/mail/mail.service';
import { MailTemplates } from '../../infra/mail/templates';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { assertBranchMatchesRole, assertCanAssignRole } from './staff-rules';

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const INVITE_SELECT = {
  id: true,
  email: true,
  role: true,
  branchId: true,
  expiresAt: true,
  acceptedAt: true,
  revokedAt: true,
  createdAt: true,
  branch: { select: { id: true, name: true } },
  invitedBy: { select: { id: true, name: true } },
} as const;

@Injectable()
export class InvitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly templates: MailTemplates,
  ) {}

  /** Pending invitations (not accepted, revoked or expired). */
  list() {
    return this.prisma.db.invite.findMany({
      where: { ...branchScope(), acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      select: INVITE_SELECT,
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(actor: AuthPrincipal, input: CreateInviteInput) {
    const branchId = input.branchId ?? null;
    assertBranchMatchesRole(input.role, branchId);
    assertCanAssignRole(actor, { role: input.role, branchId });

    if (branchId) {
      const branch = await this.prisma.db.branch.findFirst({
        where: { id: branchId, archivedAt: null },
      });
      if (!branch) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          'BRANCH_NOT_FOUND',
          'That branch does not exist',
          [{ field: 'branchId', messages: ['That branch does not exist'] }],
        );
      }
    }

    // Emails are global, so check across all organisations (unscoped, existence only).
    const existing = await this.prisma.unscoped.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });
    if (existing) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'EMAIL_TAKEN',
        'This person already has a Krama account',
        [{ field: 'email', messages: ['This person already has a Krama account'] }],
      );
    }

    const token = randomToken();
    const { invite, orgName, inviterName } = await this.prisma.transaction(async (tx) => {
      // Re-inviting replaces any earlier pending invitation for the same email.
      await tx.invite.updateMany({
        where: { email: input.email, acceptedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      const invite = await tx.invite.create({
        data: {
          organizationId: tenantId(),
          email: input.email,
          role: input.role,
          branchId,
          tokenHash: sha256(token),
          invitedById: actor.userId,
          expiresAt: new Date(Date.now() + INVITE_TTL_MS),
        },
        select: INVITE_SELECT,
      });
      const org = await tx.organization.findFirstOrThrow({ select: { name: true } });
      const inviter = await tx.user.findFirstOrThrow({
        where: { id: actor.userId },
        select: { name: true },
      });
      return { invite, orgName: org.name, inviterName: inviter.name };
    });

    await this.mail.send(this.templates.invite(input.email, { orgName, inviterName, token }));
    return invite;
  }

  async revoke(id: string) {
    const invite = await this.prisma.db.invite.findFirst({
      where: { id, ...branchScope(), acceptedAt: null, revokedAt: null },
    });
    if (!invite) throw notFound('Invitation');
    await this.prisma.db.invite.update({ where: { id }, data: { revokedAt: new Date() } });
  }
}
