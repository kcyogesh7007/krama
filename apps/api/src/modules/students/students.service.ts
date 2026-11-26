import { HttpStatus, Injectable } from '@nestjs/common';
import {
  createStudentSchema,
  isBranchScoped,
  listStudentsQuerySchema,
  updateStudentSchema,
} from '@krama/shared';
import type { z } from 'zod';
import { branchScope } from '../../common/auth/branch-scope';
import type { AuthPrincipal } from '../../common/auth/decorators';
import { dateOnly } from '../../common/dates';
import { AppException, notFound } from '../../common/errors';
import { pageArgs, paginated } from '../../common/pagination';
import { tenantId } from '../../infra/context/request-context';
import { PrismaService } from '../../infra/prisma/prisma.service';
import type { ScopedTx } from '../../infra/prisma/tenant.extension';

type CreateData = z.output<typeof createStudentSchema>;
type UpdateData = z.output<typeof updateStudentSchema>;
type ListQuery = z.output<typeof listStudentsQuerySchema>;

export const STUDENT_LIST_SELECT = {
  id: true,
  firstName: true,
  middleName: true,
  lastName: true,
  phone: true,
  email: true,
  createdAt: true,
  branch: { select: { id: true, name: true, code: true } },
  _count: { select: { cases: true } },
} as const;

@Injectable()
export class StudentsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(q: ListQuery) {
    const where = {
      AND: [
        branchScope(),
        q.branchId ? { branchId: q.branchId } : {},
        q.q
          ? {
              OR: [
                { firstName: { contains: q.q, mode: 'insensitive' as const } },
                { lastName: { contains: q.q, mode: 'insensitive' as const } },
                { phone: { contains: q.q.replace(/\D/g, '') || q.q } },
                { email: { contains: q.q, mode: 'insensitive' as const } },
              ],
            }
          : {},
      ],
    };
    const [items, total] = await Promise.all([
      this.prisma.db.student.findMany({
        where,
        select: STUDENT_LIST_SELECT,
        orderBy: { createdAt: 'desc' },
        ...pageArgs(q),
      }),
      this.prisma.db.student.count({ where }),
    ]);
    return paginated(items, total, q);
  }

  async get(id: string) {
    const student = await this.prisma.db.student.findFirst({
      where: { id, ...branchScope() },
      include: {
        branch: { select: { id: true, name: true, code: true } },
        cases: {
          select: {
            id: true,
            caseNumber: true,
            stage: true,
            destinationCountry: true,
            intakeYear: true,
            intakeMonth: true,
            counsellor: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!student) throw notFound('Student');
    return student;
  }

  async create(actor: AuthPrincipal, input: CreateData) {
    const branchId = await this.resolveBranch(actor, input.branchId);
    return this.prisma.transaction(async (tx) => {
      await assertNoDuplicate(tx, input.phone, input.email ?? null);
      return tx.student.create({
        data: {
          ...input,
          organizationId: tenantId(),
          branchId,
          dateOfBirth: dateOnly(input.dateOfBirth),
          passportExpiry: dateOnly(input.passportExpiry),
        },
      });
    });
  }

  async update(actor: AuthPrincipal, id: string, input: UpdateData) {
    const current = await this.get(id);
    if (input.branchId && input.branchId !== current.branchId && isBranchScoped(actor.role)) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'FORBIDDEN',
        'Only owners can move students between branches',
      );
    }
    if (input.branchId) await this.assertBranch(input.branchId);

    return this.prisma.transaction(async (tx) => {
      await assertNoDuplicate(tx, input.phone ?? null, input.email ?? null, id);
      return tx.student.update({
        where: { id },
        data: {
          ...input,
          dateOfBirth: dateOnly(input.dateOfBirth),
          passportExpiry: dateOnly(input.passportExpiry),
        },
      });
    });
  }

  /** Branch-level staff always create in their own branch; others choose, defaulting to head office. */
  async resolveBranch(actor: AuthPrincipal, requested?: string | null): Promise<string> {
    if (isBranchScoped(actor.role)) return actor.branchId!;
    if (requested) {
      await this.assertBranch(requested);
      return requested;
    }
    const head = await this.prisma.db.branch.findFirst({
      where: { isHeadOffice: true },
      select: { id: true },
    });
    if (!head) throw new AppException(HttpStatus.CONFLICT, 'NO_BRANCH', 'Create a branch first');
    return head.id;
  }

  async assertBranch(branchId: string) {
    const ok = await this.prisma.db.branch.findFirst({ where: { id: branchId, archivedAt: null } });
    if (!ok) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'BRANCH_NOT_FOUND',
        'That branch does not exist',
        [{ field: 'branchId', messages: ['That branch does not exist'] }],
      );
    }
  }
}

/**
 * Students are unique per organisation by phone and by email. Checked up front so the
 * client gets the existing student's id (to link instead of duplicating), not just a 409.
 */
export async function assertNoDuplicate(
  tx: ScopedTx,
  phone: string | null,
  email: string | null,
  excludeId?: string,
): Promise<void> {
  const or = [...(phone ? [{ phone }] : []), ...(email ? [{ email }] : [])];
  if (!or.length) return;
  const existing = await tx.student.findFirst({
    where: { OR: or, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { id: true, firstName: true, lastName: true, phone: true, email: true },
  });
  if (!existing) return;
  const field = phone && existing.phone === phone ? 'phone' : 'email';
  throw new AppException(
    HttpStatus.CONFLICT,
    'STUDENT_EXISTS',
    `${existing.firstName} ${existing.lastName} already has this ${field}`,
    [{ field, messages: [`Already used by ${existing.firstName} ${existing.lastName}`] }],
    { studentId: existing.id, studentName: `${existing.firstName} ${existing.lastName}` },
  );
}
