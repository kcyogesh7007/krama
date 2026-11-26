export const ROLES = [
  'OWNER',
  'BRANCH_MANAGER',
  'COUNSELLOR',
  'DOC_OFFICER',
  'ACCOUNTANT',
] as const;
export type Role = (typeof ROLES)[number];

/**
 * Roles whose data access is limited to their own branch.
 * OWNER and ACCOUNTANT work across the whole organisation.
 */
export const BRANCH_SCOPED_ROLES: readonly Role[] = ['BRANCH_MANAGER', 'COUNSELLOR', 'DOC_OFFICER'];

export function isBranchScoped(role: Role): boolean {
  return BRANCH_SCOPED_ROLES.includes(role);
}
