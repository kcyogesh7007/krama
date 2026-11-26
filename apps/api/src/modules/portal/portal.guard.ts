import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { AppException } from '../../common/errors';
import { requestContext } from '../../infra/context/request-context';
import { type PortalPrincipal, PortalAuthService } from './portal-auth.service';

export const PORTAL_COOKIE = 'krama_portal';
/** The portal cookie is only ever sent to portal routes. */
export const PORTAL_COOKIE_PATH = '/api/v1/portal';

export function readPortalCookie(req: Request): string | undefined {
  const value = (req.cookies as Record<string, unknown> | undefined)?.[PORTAL_COOKIE];
  return typeof value === 'string' ? value : undefined;
}

/**
 * Authenticates portal routes by the session cookie and switches the request into the student's
 * tenant, as actor STUDENT. Portal controllers are @Public() (no staff JWT) and use this guard.
 * A staff token on the same request is ignored: the cookie alone decides.
 */
@Injectable()
export class PortalGuard implements CanActivate {
  constructor(private readonly auth: PortalAuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request & { portal?: PortalPrincipal }>();
    const principal = await this.auth.resolve(readPortalCookie(req));
    if (!principal) {
      throw new AppException(HttpStatus.UNAUTHORIZED, 'PORTAL_SIGNED_OUT', 'Please sign in again');
    }
    req.portal = principal;
    requestContext.set({
      actorType: 'STUDENT',
      organizationId: principal.organizationId,
      studentId: principal.studentId,
      userId: undefined,
      role: undefined,
      branchId: undefined,
    });
    return true;
  }
}

export const CurrentStudent = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  return ctx.switchToHttp().getRequest<{ portal: PortalPrincipal }>().portal;
});
