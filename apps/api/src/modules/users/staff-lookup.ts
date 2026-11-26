import { HttpStatus } from '@nestjs/common';
import { isBranchScoped, type Role } from '@krama/shared';
import { AppException } from '../../common/errors';
import type { ScopedTx } from '../../infra/prisma/tenant.extension';
import type { PrismaService } from '../../infra/prisma/prisma.service';

const CAN_OWN_CASES: Role[] = ['OWNER', 'BRANCH_MANAGER', 'COUNSELLOR'];

/**
 * Checks that `userId` can be made responsible for an enquiry or case in `branchId`:
 * an active owner, branch manager or counsellor, and in the same branch if they are branch-level.
 */
export async function assertAssignableStaff(
  db: ScopedTx | PrismaService['db'],
  userId: string,
  branchId: string,
  field = 'counsellorId',
): Promise<void> {
  const user = await db.user.findFirst({
    where: { id: userId, status: 'ACTIVE' },
    select: { role: true, branchId: true },
  });
  const fail = (message: string) =>
    new AppException(HttpStatus.BAD_REQUEST, 'INVALID_ASSIGNEE', message, [
      { field, messages: [message] },
    ]);
  if (!user || !CAN_OWN_CASES.includes(user.role)) {
    throw fail('Choose an active counsellor, branch manager or owner');
  }
  if (isBranchScoped(user.role) && user.branchId !== branchId) {
    throw fail('This person works in a different branch');
  }
}
