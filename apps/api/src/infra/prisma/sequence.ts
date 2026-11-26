import type { ScopedTx } from './tenant.extension';
import { tenantId } from '../context/request-context';

/**
 * Next value of a per-organisation counter, atomically (INSERT ... ON CONFLICT DO UPDATE).
 * Call inside the same transaction as the row that uses the number, so a rollback
 * doesn't leave a gap.
 */
export async function nextSequence(tx: ScopedTx, name: string, scope = ''): Promise<number> {
  const organizationId = tenantId();
  const row = await tx.sequence.upsert({
    where: { organizationId_name_scope: { organizationId, name, scope } },
    create: { organizationId, name, scope, value: 1 },
    update: { value: { increment: 1 } },
  });
  return row.value;
}
