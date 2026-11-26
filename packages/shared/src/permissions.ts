import type { Role } from './roles.js';

/**
 * Single source of truth for "who can do what".
 * The API's RolesGuard and the web app's UI gating both read this matrix,
 * so a permission change here changes both sides.
 */
export const PERMISSIONS = [
  'org.read',
  'org.update',
  'branch.read',
  'branch.manage',
  'user.read',
  'user.manage',
  'enquiry.read',
  'enquiry.write',
  'student.read',
  'student.write',
  'case.read',
  'case.write',
  'case.transition',
  'case.transition.backward',
  'agreement.read',
  'agreement.write',
  'agreement.void',
  'agreementTemplate.manage',
  'application.write',
  'document.read',
  'document.write',
  'document.verify',
  'checklist.manage',
  'payment.read',
  'payment.write',
  'payment.void',
  'refund.request',
  'refund.approve',
  'complaint.read',
  'complaint.write',
  'report.read',
  'export.run',
  'audit.read',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ALL: readonly Permission[] = PERMISSIONS;
const OWNER_ONLY: readonly Permission[] = [
  'org.update',
  'branch.manage',
  'audit.read',
  'agreementTemplate.manage',
  'payment.void',
];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  OWNER: ALL,
  BRANCH_MANAGER: ALL.filter((p) => !OWNER_ONLY.includes(p)),
  COUNSELLOR: [
    'org.read',
    'branch.read',
    'user.read',
    'enquiry.read',
    'enquiry.write',
    'student.read',
    'student.write',
    'case.read',
    'case.write',
    'case.transition',
    'agreement.read',
    'agreement.write',
    'application.write',
    'document.read',
    'document.write',
    'payment.read',
    'complaint.read',
    'complaint.write',
  ],
  DOC_OFFICER: [
    'org.read',
    'branch.read',
    'user.read',
    'student.read',
    'case.read',
    'agreement.read',
    'application.write',
    'document.read',
    'document.write',
    'document.verify',
    'checklist.manage',
    'complaint.read',
  ],
  ACCOUNTANT: [
    'org.read',
    'branch.read',
    'user.read',
    'student.read',
    'case.read',
    'agreement.read',
    'payment.read',
    'payment.write',
    'refund.request',
    'report.read',
    'export.run',
    'complaint.read',
  ],
};

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
