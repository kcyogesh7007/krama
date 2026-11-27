import { HttpStatus, Injectable } from '@nestjs/common';
import { bsFiscalYear } from '@krama/bs-date';
import {
  type createComplaintSchema,
  isBranchScoped,
  type listComplaintsQuerySchema,
  type updateComplaintSchema,
} from '@krama/shared';
import type { z } from 'zod';
import { branchScope } from '../../common/auth/branch-scope';
import type { AuthPrincipal } from '../../common/auth/decorators';
import { AppException, notFound } from '../../common/errors';
import { pageArgs, paginated } from '../../common/pagination';
import { tenantId } from '../../infra/context/request-context';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { nextSequence } from '../../infra/prisma/sequence';
import { assertAssignableStaff } from '../users/staff-lookup';

type CreateData = z.output<typeof createComplaintSchema>;
type UpdateData = z.output<typeof updateComplaintSchema>;
type ListQuery = z.output<typeof listComplaintsQuerySchema>;

const INCLUDE = {
  branch: { select: { id: true, name: true, code: true } },
  student: { select: { id: true, firstName: true, lastName: true } },
  case: { select: { id: true, caseNumber: true } },
  assignedTo: { select: { id: true, name: true } },
} as const;

/** `CMP-2083/84-0007`: per organisation and BS fiscal year, gapless. */
export function formatComplaintNumber(fiscalYear: string, n: number) {
  return `CMP-${fiscalYear}-${String(n).padStart(4, '0')}`;
}

/**
 * The complaints register. Complaints are recorded as received and never deleted; staff move
 * them through OPEN -> IN_PROGRESS -> RESOLVED -> CLOSED, and resolving needs a written outcome.
 */
@Injectable()
export class ComplaintsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(q: ListQuery) {
    const where = {
      AND: [
        branchScope(),
        q.branchId ? { branchId: q.branchId } : {},
        q.status ? { status: q.status } : {},
        q.open ? { status: { in: ['OPEN' as const, 'IN_PROGRESS' as const] } } : {},
        q.category ? { category: q.category } : {},
        q.q
          ? {
              OR: [
                { referenceNumber: { contains: q.q, mode: 'insensitive' as const } },
                { complainantName: { contains: q.q, mode: 'insensitive' as const } },
                { case: { caseNumber: { contains: q.q, mode: 'insensitive' as const } } },
              ],
            }
          : {},
      ],
    };
    const [items, total] = await Promise.all([
      this.prisma.db.complaint.findMany({
        where,
        include: INCLUDE,
        orderBy: { receivedAt: 'desc' },
        ...pageArgs(q),
      }),
      this.prisma.db.complaint.count({ where }),
    ]);
    return paginated(items, total, q);
  }

  async get(id: string) {
    const found = await this.prisma.db.complaint.findFirst({
      where: { id, ...branchScope() },
      include: INCLUDE,
    });
    if (!found) throw notFound('Complaint');
    return found;
  }

  async create(actor: AuthPrincipal, input: CreateData) {
    const receivedAt = new Date(input.receivedAt);
    if (receivedAt.getTime() > Date.now() + 5 * 60_000) {
      throw new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'RECEIVED_IN_FUTURE',
        'The date received cannot be in the future',
      );
    }

    // Linked case (optional): it decides the branch and the student.
    let linked: { id: string; studentId: string; branchId: string } | null = null;
    if (input.caseNumber) {
      linked = await this.prisma.db.case.findFirst({
        where: { caseNumber: input.caseNumber, ...branchScope() },
        select: { id: true, studentId: true, branchId: true },
      });
      if (!linked) {
        throw new AppException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'CASE_NOT_FOUND',
          'No case with this number',
          [{ field: 'caseNumber', messages: ['No case with this number'] }],
        );
      }
    }
    const branchId = linked?.branchId ?? (await this.resolveBranch(actor, input.branchId));
    if (input.assignedToId)
      await assertAssignableStaff(this.prisma.db, input.assignedToId, branchId, 'assignedToId');

    return this.prisma.transaction(async (tx) => {
      const fy = bsFiscalYear(receivedAt).label;
      const n = await nextSequence(tx, 'complaint', fy);
      return tx.complaint.create({
        data: {
          organizationId: tenantId(),
          branchId,
          referenceNumber: formatComplaintNumber(fy, n),
          studentId: linked?.studentId ?? null,
          caseId: linked?.id ?? null,
          complainantName: input.complainantName,
          complainantContact: input.complainantContact,
          channel: input.channel,
          receivedAt,
          category: input.category,
          description: input.description,
          assignedToId: input.assignedToId ?? null,
        },
        include: INCLUDE,
      });
    });
  }

  async update(id: string, input: UpdateData) {
    const current = await this.get(id);
    if (current.status === 'CLOSED') {
      throw new AppException(HttpStatus.CONFLICT, 'COMPLAINT_CLOSED', 'This complaint is closed');
    }
    const status = input.status ?? current.status;
    const resolution = input.resolution !== undefined ? input.resolution : current.resolution;
    if ((status === 'RESOLVED' || status === 'CLOSED') && !resolution) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'RESOLUTION_REQUIRED',
        'Describe how the complaint was resolved',
        [{ field: 'resolution', messages: ['Required to resolve or close'] }],
      );
    }
    if (input.assignedToId) {
      await assertAssignableStaff(
        this.prisma.db,
        input.assignedToId,
        current.branchId,
        'assignedToId',
      );
    }
    const resolvedNow =
      (status === 'RESOLVED' || status === 'CLOSED') && !current.resolvedAt
        ? new Date()
        : undefined;
    return this.prisma.db.complaint.update({
      where: { id },
      data: { ...input, ...(resolvedNow ? { resolvedAt: resolvedNow } : {}) },
      include: INCLUDE,
    });
  }

  /** Branch staff record complaints in their own branch; others choose (default head office). */
  private async resolveBranch(actor: AuthPrincipal, requested?: string) {
    if (isBranchScoped(actor.role)) {
      if (!actor.branchId) throw notFound('Branch');
      return actor.branchId;
    }
    const branch = await this.prisma.db.branch.findFirst({
      where: requested ? { id: requested, archivedAt: null } : { isHeadOffice: true },
      select: { id: true },
    });
    if (!branch) throw notFound('Branch');
    return branch.id;
  }
}
