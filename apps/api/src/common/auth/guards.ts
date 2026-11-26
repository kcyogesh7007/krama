import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { can, type Permission, type Role, ROLES } from '@krama/shared';
import type { Request } from 'express';
import { requestContext } from '../../infra/context/request-context';
import { AppException, forbidden } from '../errors';
import { type AuthPrincipal, IS_PUBLIC_KEY, PERMISSIONS_KEY, ROLES_KEY } from './decorators';

/** Claims inside a staff access token. Kept small: it travels with every request. */
export interface AccessTokenClaims {
  sub: string;
  org: string;
  role: Role;
  branch: string | null;
}

export const ACCESS_TOKEN_AUDIENCE = 'krama:staff';

const unauthorized = () =>
  new AppException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Please sign in again');

/**
 * Global guard #1: every route needs a valid staff access token unless marked @Public().
 * On success it fills the request context, which is what scopes all DB queries to the tenant.
 *
 * Note: the token is trusted for its 15-minute life. Disabling a user revokes their refresh
 * tokens, so they are locked out within 15 minutes at most without a DB hit per request.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<Request & { principal?: AuthPrincipal }>();
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw unauthorized();

    let claims: AccessTokenClaims;
    try {
      claims = await this.jwt.verifyAsync<AccessTokenClaims>(header.slice(7), {
        audience: ACCESS_TOKEN_AUDIENCE,
      });
    } catch {
      throw unauthorized();
    }
    if (!claims.sub || !claims.org || !ROLES.includes(claims.role)) throw unauthorized();

    const principal: AuthPrincipal = {
      userId: claims.sub,
      organizationId: claims.org,
      role: claims.role,
      branchId: claims.branch ?? null,
    };
    req.principal = principal;
    requestContext.set({ actorType: 'USER', ...principal });
    return true;
  }
}

/**
 * Global guard #2: checks @RequirePermissions / @Roles against the matrix in @krama/shared.
 * Routes without either decorator only need a signed-in user.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    const permissions = this.reflector.getAllAndOverride<Permission[]>(PERMISSIONS_KEY, targets);
    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, targets);
    if (!permissions?.length && !roles?.length) return true;

    const principal = context.switchToHttp().getRequest<{ principal?: AuthPrincipal }>().principal;
    if (!principal) throw unauthorized();

    if (roles?.length && !roles.includes(principal.role)) throw forbidden();
    if (permissions?.some((p) => !can(principal.role, p))) throw forbidden();
    return true;
  }
}
