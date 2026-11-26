import { HttpStatus } from '@nestjs/common';
import { isBranchScoped, type Role } from '@krama/shared';
import type { AuthPrincipal } from '../../common/auth/decorators';
import { AppException, forbidden } from '../../common/errors';

/**
 * Who may give which role to whom. Shared by invites and user edits so the rules can't drift.
 *  - OWNER: anything.
 *  - BRANCH_MANAGER: only COUNSELLOR / DOC_OFFICER, only in their own branch.
 */
export function assertCanAssignRole(
  actor: AuthPrincipal,
  target: { role: Role; branchId: string | null },
): void {
  if (actor.role === 'OWNER') return;
  if (actor.role === 'BRANCH_MANAGER') {
    if (!['COUNSELLOR', 'DOC_OFFICER'].includes(target.role)) {
      throw forbidden('Branch managers can only add counsellors and documentation officers');
    }
    if (target.branchId !== actor.branchId) {
      throw forbidden('Branch managers can only manage staff in their own branch');
    }
    return;
  }
  throw forbidden();
}

/** Branch-level roles need a branch; organisation-wide roles must not have one. */
export function assertBranchMatchesRole(role: Role, branchId: string | null | undefined): void {
  if (isBranchScoped(role) && !branchId) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      'BRANCH_REQUIRED',
      'Choose a branch for this role',
      [{ field: 'branchId', messages: ['Choose a branch for this role'] }],
    );
  }
  if (!isBranchScoped(role) && branchId) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      'BRANCH_NOT_ALLOWED',
      'Owners and accountants work across all branches',
      [{ field: 'branchId', messages: ['This role works across all branches'] }],
    );
  }
}
