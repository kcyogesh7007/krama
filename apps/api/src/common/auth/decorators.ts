import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Permission, Role } from '@krama/shared';

export const IS_PUBLIC_KEY = 'krama:isPublic';
export const PERMISSIONS_KEY = 'krama:permissions';
export const ROLES_KEY = 'krama:roles';

/** Skips JWT authentication (login, signup, public enquiry form...). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Requires ALL listed permissions (from the matrix in @krama/shared).
 * Prefer this over @Roles: permissions are what the matrix and the UI understand.
 */
export const RequirePermissions = (...permissions: Permission[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);

/** Requires ONE of the listed roles. Use only when a rule is genuinely about the role itself. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** What the JWT guard puts on the request once a staff user is authenticated. */
export interface AuthPrincipal {
  userId: string;
  organizationId: string;
  role: Role;
  branchId: string | null;
}

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const req = ctx.switchToHttp().getRequest<{ principal?: AuthPrincipal }>();
  return req.principal;
});
