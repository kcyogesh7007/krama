import { can, PERMISSIONS, ROLE_PERMISSIONS } from './permissions.js';
import { ROLES } from './roles.js';

describe('permissions matrix', () => {
  it('gives OWNER every permission', () => {
    for (const p of PERMISSIONS) expect(can('OWNER', p)).toBe(true);
  });

  it('keeps the audit log owner-only', () => {
    for (const role of ROLES.filter((r) => r !== 'OWNER')) {
      expect(can(role, 'audit.read')).toBe(false);
    }
  });

  it('only lets OWNER and BRANCH_MANAGER approve refunds', () => {
    const approvers = ROLES.filter((r) => can(r, 'refund.approve'));
    expect([...approvers].sort()).toEqual(['BRANCH_MANAGER', 'OWNER']);
  });

  it('only references known permissions', () => {
    for (const perms of Object.values(ROLE_PERMISSIONS)) {
      for (const p of perms) expect(PERMISSIONS).toContain(p);
    }
  });
});
