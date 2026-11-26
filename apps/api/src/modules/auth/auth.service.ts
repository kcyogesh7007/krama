import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import type {
  AcceptInviteInput,
  AuthResponse,
  AuthUser,
  LoginInput,
  ResetPasswordInput,
  SignupInput,
} from '@krama/shared';
import * as argon2 from 'argon2';
import { AppException } from '../../common/errors';
import { randomToken, sha256 } from '../../common/crypto';
import { requestContext } from '../../infra/context/request-context';
import { MailService } from '../../infra/mail/mail.service';
import { MailTemplates } from '../../infra/mail/templates';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { type ClientMeta, TokenService } from './token.service';

const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;

const invalidCredentials = () =>
  new AppException(
    HttpStatus.UNAUTHORIZED,
    'INVALID_CREDENTIALS',
    'Email or password is incorrect',
  );

/** What the controller needs to answer and to set the refresh cookie. */
export interface AuthResult {
  response: AuthResponse;
  refreshToken: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  /** Verified against when the email doesn't exist, so response time doesn't reveal which emails are registered. */
  private dummyHash?: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly templates: MailTemplates,
  ) {}

  /** Creates the organisation, its head-office branch and the OWNER account in one transaction. */
  async signup(input: SignupInput, meta: ClientMeta): Promise<AuthResult> {
    await this.assertEmailFree(input.owner.email, 'owner.email');

    const organizationId = randomUUID();
    const userId = randomUUID();
    const slug = await this.uniqueSlug(input.organization.name);
    const passwordHash = await argon2.hash(input.owner.password);

    // Signup is a public action, so the audit actor is PUBLIC (the owner doesn't exist yet).
    await requestContext.with({ organizationId, actorType: 'PUBLIC' }, () =>
      this.prisma.transaction(async (tx) => {
        await tx.organization.create({ data: { id: organizationId, slug, ...input.organization } });
        await tx.branch.create({
          data: { organizationId, ...input.branch, isHeadOffice: true },
        });
        await tx.user.create({
          data: {
            id: userId,
            organizationId,
            email: input.owner.email,
            name: input.owner.name,
            passwordHash,
            role: 'OWNER',
            branchId: null,
          },
        });
      }),
    );

    return this.startSession(userId, meta);
  }

  async login(input: LoginInput, meta: ClientMeta): Promise<AuthResult> {
    const user = await this.prisma.unscoped.user.findUnique({ where: { email: input.email } });
    if (!user) {
      await argon2.verify(await this.getDummyHash(), input.password).catch(() => false);
      throw invalidCredentials();
    }
    const ok = await argon2.verify(user.passwordHash, input.password).catch(() => false);
    if (!ok) throw invalidCredentials();
    if (user.status !== 'ACTIVE') {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'ACCOUNT_DISABLED',
        'This account has been disabled',
      );
    }
    return this.startSession(user.id, meta, 'auth.login');
  }

  async refresh(rawRefreshToken: string | undefined, meta: ClientMeta): Promise<AuthResult> {
    if (!rawRefreshToken) {
      throw new AppException(HttpStatus.UNAUTHORIZED, 'SESSION_EXPIRED', 'Please sign in again');
    }
    const { userId, raw } = await this.tokens.rotate(rawRefreshToken, meta);
    const user = await this.loadAuthUser(userId);
    if (!user) {
      await this.tokens.revokeAllForUser(userId);
      throw new AppException(HttpStatus.UNAUTHORIZED, 'SESSION_EXPIRED', 'Please sign in again');
    }
    return { response: this.toResponse(user), refreshToken: raw };
  }

  /** Works from the refresh cookie alone, so an expired access token doesn't block signing out. */
  async logout(rawRefreshToken: string | undefined): Promise<void> {
    if (!rawRefreshToken) return;
    const userId = await this.tokens.revokeByRaw(rawRefreshToken);
    if (!userId) return;
    const user = await this.prisma.unscoped.user.findUnique({ where: { id: userId } });
    if (!user) return;
    await requestContext.with(
      { organizationId: user.organizationId, userId, role: user.role, actorType: 'USER' },
      () => this.audit.record({ action: 'auth.logout', entityType: 'User', entityId: userId }),
    );
  }

  async me(userId: string): Promise<AuthUser> {
    const user = await this.loadAuthUser(userId);
    if (!user)
      throw new AppException(HttpStatus.UNAUTHORIZED, 'SESSION_EXPIRED', 'Please sign in again');
    return user;
  }

  /** Always succeeds from the caller's point of view, so it can't be used to discover accounts. */
  async forgotPassword(email: string): Promise<void> {
    const user = await this.prisma.unscoped.user.findUnique({ where: { email } });
    if (!user || user.status !== 'ACTIVE') return;

    const token = randomToken();
    await this.prisma.unscoped.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS),
      },
    });
    await this.mail.send(this.templates.passwordReset(user.email, { token }));
  }

  async resetPassword(input: ResetPasswordInput): Promise<void> {
    const db = this.prisma.unscoped;
    const row = await db.passwordResetToken.findUnique({
      where: { tokenHash: sha256(input.token) },
      include: { user: true },
    });
    if (!row || row.usedAt || row.expiresAt <= new Date() || row.user.status !== 'ACTIVE') {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'INVALID_TOKEN',
        'This link is invalid or has expired',
      );
    }

    // Single use, even if two requests race.
    const { count } = await db.passwordResetToken.updateMany({
      where: { id: row.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (count !== 1) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'INVALID_TOKEN',
        'This link is invalid or has expired',
      );
    }

    const passwordHash = await argon2.hash(input.password);
    await requestContext.with(
      { organizationId: row.user.organizationId, userId: row.userId, actorType: 'USER' },
      () => this.prisma.db.user.update({ where: { id: row.userId }, data: { passwordHash } }),
    );
    // Sign out everywhere: whoever knew the old password loses access.
    await this.tokens.revokeAllForUser(row.userId);
  }

  /** Public: shows "You're invited to X as Y" before the person sets a password. */
  async previewInvite(token: string) {
    const invite = await this.findUsableInvite(token);
    return {
      email: invite.email,
      role: invite.role,
      organizationName: invite.organization.name,
      branchName: invite.branch?.name ?? null,
    };
  }

  async acceptInvite(input: AcceptInviteInput, meta: ClientMeta): Promise<AuthResult> {
    const invite = await this.findUsableInvite(input.token);
    await this.assertEmailFree(invite.email);

    const userId = randomUUID();
    const passwordHash = await argon2.hash(input.password);

    await requestContext.with({ organizationId: invite.organizationId, actorType: 'PUBLIC' }, () =>
      this.prisma.transaction(async (tx) => {
        const { count } = await tx.invite.updateMany({
          where: { id: invite.id, acceptedAt: null, revokedAt: null },
          data: { acceptedAt: new Date() },
        });
        if (count !== 1) {
          throw new AppException(
            HttpStatus.BAD_REQUEST,
            'INVALID_TOKEN',
            'This invitation is no longer valid',
          );
        }
        await tx.user.create({
          data: {
            id: userId,
            organizationId: invite.organizationId,
            email: invite.email,
            name: input.name,
            passwordHash,
            role: invite.role,
            branchId: invite.branchId,
          },
        });
      }),
    );

    return this.startSession(userId, meta);
  }

  // ───────────── helpers ─────────────

  private async startSession(
    userId: string,
    meta: ClientMeta,
    auditAction?: string,
  ): Promise<AuthResult> {
    const user = await this.loadAuthUser(userId);
    if (!user) throw invalidCredentials();

    const { raw } = await this.tokens.issueRefreshToken(userId, meta);
    await this.prisma.unscoped.user.update({
      where: { id: userId },
      data: { lastLoginAt: new Date() },
    });
    if (auditAction) {
      await requestContext.with(
        { organizationId: user.organization.id, userId, role: user.role, actorType: 'USER' },
        () => this.audit.record({ action: auditAction, entityType: 'User', entityId: userId }),
      );
    }
    return { response: this.toResponse(user), refreshToken: raw };
  }

  private toResponse(user: AuthUser): AuthResponse {
    return {
      accessToken: this.tokens.signAccessToken({
        id: user.id,
        organizationId: user.organization.id,
        role: user.role,
        branchId: user.branchId,
      }),
      expiresIn: this.tokens.accessTtlSeconds,
      user,
    };
  }

  /** Active user with their organisation, or null. Uses `unscoped` because there is no tenant context yet. */
  private async loadAuthUser(userId: string): Promise<AuthUser | null> {
    const user = await this.prisma.unscoped.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        branchId: true,
        status: true,
        organization: { select: { id: true, name: true, slug: true } },
      },
    });
    if (!user || user.status !== 'ACTIVE') return null;
    const { status: _status, ...rest } = user;
    return rest;
  }

  private async findUsableInvite(token: string) {
    const invite = await this.prisma.unscoped.invite.findUnique({
      where: { tokenHash: sha256(token) },
      include: { organization: { select: { name: true } }, branch: { select: { name: true } } },
    });
    if (!invite || invite.acceptedAt || invite.revokedAt || invite.expiresAt <= new Date()) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'INVALID_TOKEN',
        'This invitation is invalid or has expired',
      );
    }
    return invite;
  }

  private async assertEmailFree(email: string, field = 'email') {
    const existing = await this.prisma.unscoped.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'EMAIL_TAKEN',
        'An account with this email already exists',
        [{ field, messages: ['An account with this email already exists'] }],
      );
    }
  }

  private async uniqueSlug(name: string): Promise<string> {
    const base =
      name
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'org';
    let slug = base;
    while (
      await this.prisma.unscoped.organization.findUnique({ where: { slug }, select: { id: true } })
    ) {
      slug = `${base}-${randomToken().slice(0, 5).toLowerCase()}`;
    }
    return slug;
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= argon2.hash('not-a-real-password-just-for-timing');
    return this.dummyHash;
  }
}
