import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import type { StaffMember } from './types';

/** API response shapes used by more than one screen. */
export interface Branch {
  id: string;
  name: string;
  code: string;
  address: string;
  phone: string | null;
  email: string | null;
  isHeadOffice: boolean;
  archivedAt: string | null;
}

export const queryKeys = {
  branches: ['branches'] as const,
  organization: ['organization'] as const,
  users: ['users'] as const,
  invites: ['invites'] as const,
  cases: ['cases'] as const,
  case: (id: string) => ['cases', id] as const,
  enquiries: ['enquiries'] as const,
  enquiry: (id: string) => ['enquiries', id] as const,
  students: ['students'] as const,
  student: (id: string) => ['students', id] as const,
  agreementTemplates: ['agreement-templates'] as const,
  agreement: (id: string) => ['agreements', id] as const,
  /** Under the case key, so refreshing a case refreshes its money and documents too. */
  finance: (caseId: string) => ['cases', caseId, 'finance'] as const,
  caseDocuments: (caseId: string) => ['cases', caseId, 'documents'] as const,
  payments: ['payments'] as const,
  refunds: ['refunds'] as const,
  documents: ['documents'] as const,
  checklists: ['checklist-templates'] as const,
};

export function useBranches() {
  return useQuery({ queryKey: queryKeys.branches, queryFn: () => api<Branch[]>('/branches') });
}

/** Active staff who can own enquiries and cases (for "assign to" dropdowns). */
export function useAssignableStaff(branchId?: string | null) {
  const query = useQuery({
    queryKey: queryKeys.users,
    queryFn: () => api<StaffMember[]>('/users'),
  });
  const staff = (query.data ?? []).filter(
    (u) =>
      u.status === 'ACTIVE' &&
      ['OWNER', 'BRANCH_MANAGER', 'COUNSELLOR'].includes(u.role) &&
      (!branchId || !u.branchId || u.branchId === branchId),
  );
  return { ...query, staff };
}

/** Builds `?a=1&b=2`, skipping empty values. */
export function toQueryString(
  params: Record<string, string | number | boolean | null | undefined>,
): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '' && v !== false) sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}
