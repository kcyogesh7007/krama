import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Role } from '@krama/shared';
import { AppException } from '../../common/errors';
import { randomToken, sha256 } from '../../common/crypto';
import { ACCESS_TOKEN_AUDIENCE, type AccessTokenClaims } from '../../common/auth/guards';
import type { Env } from '../../config/env';
import { PrismaService } from '../../infra/prisma/prisma.service';

export interface TokenSubject {
  id: string;
  organizationId: string;
  role: Role;
  branchId: string | null;
}

export interface ClientMeta {
  ip?: string;
  userAgent?: string;
}

const invalidSession = () =>
  new AppException(
    HttpStatus.UNAUTHORIZED,
    'SESSION_EXPIRED',
    'Your session has ended. Please sign in again.',
  );

/**
 * Access tokens: short-lived JWTs (15 min), kept in memory by the web app.
 * Refresh tokens: random strings in an httpOnly cookie, stored hashed, rotated on every use.
 *
 * Rotation + reuse detection: each refresh replaces the token with a new one in the same "family".
 * If an already-replaced token is presented again, someone else has a copy (stolen cookie),
 * so the whole family is revoked and both parties must sign in again.
 */
@Injectable()
export class TokenService {
  private readonly logger = new Logger(TokenService.name);

  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  get accessTtlSeconds(): number {
    return this.config.get('JWT_ACCESS_TTL_SECONDS', { infer: true });
  }

  get refreshTtlMs(): number {
    return this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true }) * 24 * 60 * 60 * 1000;
  }

  signAccessToken(user: TokenSubject): string {
    const claims: AccessTokenClaims = {
      sub: user.id,
      org: user.organizationId,
      role: user.role,
      branch: user.branchId,
    };
    return this.jwt.sign(claims, {
      audience: ACCESS_TOKEN_AUDIENCE,
      expiresIn: this.accessTtlSeconds,
    });
  }

  /** Starts a new token family (on login/signup/invite acceptance). Returns the raw token. */
  async issueRefreshToken(userId: string, meta: ClientMeta, familyId: string = randomUUID()) {
    const raw = randomToken();
    const row = await this.prisma.unscoped.refreshToken.create({
      data: {
        userId,
        familyId,
        tokenHash: sha256(raw),
        expiresAt: new Date(Date.now() + this.refreshTtlMs),
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
    });
    return { raw, id: row.id };
  }

  /** Exchanges a refresh token for a new one. Returns the user id and the new raw token. */
  async rotate(raw: string, meta: ClientMeta): Promise<{ userId: string; raw: string }> {
    const db = this.prisma.unscoped;
    const current = await db.refreshToken.findUnique({ where: { tokenHash: sha256(raw) } });
    if (!current) throw invalidSession();

    if (current.revokedAt) {
      if (current.replacedById) {
        // Reuse of a rotated token: treat as theft.
        await this.revokeFamily(current.familyId);
        this.logger.warn(`Refresh token reuse detected; revoked family ${current.familyId}`);
      }
      throw invalidSession();
    }
    if (current.expiresAt <= new Date()) throw invalidSession();

    const next = randomToken();
    return db.$transaction(async (tx) => {
      const created = await tx.refreshToken.create({
        data: {
          userId: current.userId,
          familyId: current.familyId,
          tokenHash: sha256(next),
          expiresAt: new Date(Date.now() + this.refreshTtlMs),
          ip: meta.ip,
          userAgent: meta.userAgent,
        },
      });
      // Conditional update: if two requests race with the same token, only one wins.
      const { count } = await tx.refreshToken.updateMany({
        where: { id: current.id, revokedAt: null },
        data: { revokedAt: new Date(), replacedById: created.id },
      });
      if (count !== 1) throw invalidSession();
      return { userId: current.userId, raw: next };
    });
  }

  /** Logout: ends this device's session family. Returns the user id, or null for unknown tokens. */
  async revokeByRaw(raw: string): Promise<string | null> {
    const row = await this.prisma.unscoped.refreshToken.findUnique({
      where: { tokenHash: sha256(raw) },
    });
    if (!row) return null;
    await this.revokeFamily(row.familyId);
    return row.userId;
  }

  async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.unscoped.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Every session of a user (password reset, account disabled). */
  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.unscoped.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
