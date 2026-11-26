import type { AuthPrincipal } from '../../common/auth/decorators';
import { AppException } from '../../common/errors';
import { assertBranchMatchesRole, assertCanAssignRole } from './staff-rules';

const owner: AuthPrincipal = { userId: 'u1', organizationId: 'o1', role: 'OWNER', branchId: null };
const manager: AuthPrincipal = {
  userId: 'u2',
  organizationId: 'o1',
  role: 'BRANCH_MANAGER',
  branchId: 'b1',
};
const counsellor: AuthPrincipal = {
  userId: 'u3',
  organizationId: 'o1',
  role: 'COUNSELLOR',
  branchId: 'b1',
};

describe('assertCanAssignRole', () => {
  it('lets the owner assign any role', () => {
    expect(() => assertCanAssignRole(owner, { role: 'OWNER', branchId: null })).not.toThrow();
    expect(() =>
      assertCanAssignRole(owner, { role: 'BRANCH_MANAGER', branchId: 'b2' }),
    ).not.toThrow();
  });

  it('lets a branch manager add counsellors and doc officers to their own branch', () => {
    expect(() =>
      assertCanAssignRole(manager, { role: 'COUNSELLOR', branchId: 'b1' }),
    ).not.toThrow();
    expect(() =>
      assertCanAssignRole(manager, { role: 'DOC_OFFICER', branchId: 'b1' }),
    ).not.toThrow();
  });

  it('stops a branch manager from assigning senior roles or other branches', () => {
    expect(() => assertCanAssignRole(manager, { role: 'OWNER', branchId: null })).toThrow(
      AppException,
    );
    expect(() => assertCanAssignRole(manager, { role: 'ACCOUNTANT', branchId: null })).toThrow(
      AppException,
    );
    expect(() => assertCanAssignRole(manager, { role: 'COUNSELLOR', branchId: 'b2' })).toThrow(
      AppException,
    );
  });

  it('stops other roles entirely', () => {
    expect(() => assertCanAssignRole(counsellor, { role: 'COUNSELLOR', branchId: 'b1' })).toThrow(
      AppException,
    );
  });
});

describe('assertBranchMatchesRole', () => {
  it('requires a branch for branch-level roles', () => {
    expect(() => assertBranchMatchesRole('COUNSELLOR', null)).toThrow(AppException);
    expect(() => assertBranchMatchesRole('COUNSELLOR', 'b1')).not.toThrow();
  });

  it('forbids a branch for organisation-wide roles', () => {
    expect(() => assertBranchMatchesRole('ACCOUNTANT', 'b1')).toThrow(AppException);
    expect(() => assertBranchMatchesRole('OWNER', null)).not.toThrow();
  });
});
