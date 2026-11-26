import { isBranchScoped } from '@krama/shared';
import { createContext, type ReactNode, useContext, useMemo, useState } from 'react';
import { useUser } from '../lib/auth';

interface BranchContextValue {
  /** null = all branches (owners and accountants only). */
  branchId: string | null;
  setBranchId(id: string | null): void;
  /** Branch-level staff are locked to their own branch. */
  locked: boolean;
}

const BranchContext = createContext<BranchContextValue | null>(null);

/**
 * The branch picked in the top bar. Lists (cases, enquiries, payments...) filter by it from Phase 2.
 * The API enforces branch access on its own; this only narrows the view.
 */
export function BranchProvider({ children }: { children: ReactNode }) {
  const user = useUser();
  const locked = isBranchScoped(user.role);
  const [selected, setSelected] = useState<string | null>(null);

  const value = useMemo<BranchContextValue>(
    () => ({
      branchId: locked ? user.branchId : selected,
      setBranchId: (id) => {
        if (!locked) setSelected(id);
      },
      locked,
    }),
    [locked, user.branchId, selected],
  );
  return <BranchContext.Provider value={value}>{children}</BranchContext.Provider>;
}

export function useBranchFilter(): BranchContextValue {
  const ctx = useContext(BranchContext);
  if (!ctx) throw new Error('useBranchFilter must be used inside <BranchProvider>');
  return ctx;
}
