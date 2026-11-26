import { isBranchScoped } from '@krama/shared';
import { requestContext } from '../../infra/context/request-context';

/**
 * Extra `where` filter for branch-level roles (BRANCH_MANAGER, COUNSELLOR, DOC_OFFICER).
 * Spread it into queries on models that have a `branchId`:
 *
 *   db.user.findMany({ where: { ...branchScope() } })
 *
 * Tenant scoping is automatic (Prisma extension); branch scoping is explicit because
 * not every query should be branch-limited (e.g. listing branches for a dropdown).
 */
export function branchScope(): { branchId?: string } {
  const ctx = requestContext.get();
  if (!ctx?.role || !isBranchScoped(ctx.role)) return {};
  // A branch-scoped user without a branch sees nothing rather than everything.
  return { branchId: ctx.branchId ?? '00000000-0000-0000-0000-000000000000' };
}
