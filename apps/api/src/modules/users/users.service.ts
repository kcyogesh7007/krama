import { HttpStatus, Injectable } from '@nestjs/common';
import type { UpdateUserInput } from '@krama/shared';
import { branchScope } from '../../common/auth/branch-scope';
import type { AuthPrincipal } from '../../common/auth/decorators';
import { AppException, notFound } from '../../common/errors';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { TokenService } from '../auth/token.service';
import { assertBranchMatchesRole, assertCanAssignRole } from './staff-rules';

/** Never return password hashes. */
const USER_SELECT = {
  id: true,
  email: true,
  name: true,
  phone: true,
  role: true,
  status: true,
  branchId: true,
  lastLoginAt: true,
  createdAt: true,
  branch: { select: { id: true, name: true, code: true } },
} as const;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
  ) {}

  list() {
    return this.prisma.db.user.findMany({
      where: { ...branchScope() },
      select: USER_SELECT,
      orderBy: [{ status: 'asc' }, { name: 'asc' }],
    });
  }

  async get(id: string) {
    const user = await this.prisma.db.user.findFirst({
      where: { id, ...branchScope() },
      select: USER_SELECT,
    });
    if (!user) throw notFound('User');
    return user;
  }

  async update(actor: AuthPrincipal, id: string, input: UpdateUserInput) {
    const current = await this.get(id);

    if (id === actor.userId && (input.role !== undefined || input.status !== undefined)) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'CANNOT_CHANGE_SELF',
        'You cannot change your own role or disable your own account',
      );
    }

    const next = {
      role: input.role ?? current.role,
      branchId: input.branchId !== undefined ? input.branchId : current.branchId,
    };
    // The actor must be allowed to manage the user both as they are now and as they will be.
    assertCanAssignRole(actor, current);
    assertCanAssignRole(actor, next);
    assertBranchMatchesRole(next.role, next.branchId);
    if (next.branchId) await this.assertBranchExists(next.branchId);

    const losesOwner =
      current.role === 'OWNER' && (next.role !== 'OWNER' || input.status === 'DISABLED');
    if (losesOwner) await this.assertAnotherActiveOwner(id);

    const updated = await this.prisma.db.user.update({
      where: { id },
      data: { name: input.name, role: next.role, branchId: next.branchId, status: input.status },
      select: USER_SELECT,
    });

    // Disabling or changing access ends existing sessions; the user signs in again with new rights.
    if (
      input.status === 'DISABLED' ||
      next.role !== current.role ||
      next.branchId !== current.branchId
    ) {
      await this.tokens.revokeAllForUser(id);
    }
    return updated;
  }

  private async assertBranchExists(branchId: string) {
    const branch = await this.prisma.db.branch.findFirst({
      where: { id: branchId, archivedAt: null },
    });
    if (!branch) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'BRANCH_NOT_FOUND',
        'That branch does not exist',
        [{ field: 'branchId', messages: ['That branch does not exist'] }],
      );
    }
  }

  private async assertAnotherActiveOwner(exceptUserId: string) {
    const others = await this.prisma.db.user.count({
      where: { role: 'OWNER', status: 'ACTIVE', id: { not: exceptUserId } },
    });
    if (others === 0) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'LAST_OWNER',
        'The organisation must keep at least one active owner',
      );
    }
  }
}
