import { HttpStatus, Injectable } from '@nestjs/common';
import {
  completeFollowUpSchema,
  convertEnquirySchema,
  createEnquirySchema,
  createFollowUpSchema,
  isBranchScoped,
  listEnquiriesQuerySchema,
  updateEnquirySchema,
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
import { createCaseRecord } from '../cases/cases.service';
import { assertNoDuplicate, StudentsService } from '../students/students.service';
import { assertAssignableStaff } from '../users/staff-lookup';

type ListQuery = z.output<typeof listEnquiriesQuerySchema>;
type CreateData = z.output<typeof createEnquirySchema>;
type UpdateData = z.output<typeof updateEnquirySchema>;
type ConvertData = z.output<typeof convertEnquirySchema>;

const ENQUIRY_LIST_SELECT = {
  id: true,
  fullName: true,
  phone: true,
  email: true,
  source: true,
  interestedCountries: true,
  interestedLevel: true,
  intakeYear: true,
  intakeMonth: true,
  status: true,
  nextFollowUpAt: true,
  createdAt: true,
  assignedTo: { select: { id: true, name: true } },
  branch: { select: { id: true, name: true, code: true } },
} as const;

@Injectable()
export class EnquiriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly students: StudentsService,
  ) {}

  async list(q: ListQuery) {
    const where = {
      AND: [
        branchScope(),
        q.branchId ? { branchId: q.branchId } : {},
        q.status?.length ? { status: { in: q.status } } : {},
        q.assignedToId ? { assignedToId: q.assignedToId } : {},
        q.source ? { source: q.source } : {},
        q.overdue ? { nextFollowUpAt: { lt: new Date() } } : {},
        q.q
          ? {
              OR: [
                { fullName: { contains: q.q, mode: 'insensitive' as const } },
                { phone: { contains: q.q.replace(/\D/g, '') || q.q } },
                { email: { contains: q.q, mode: 'insensitive' as const } },
              ],
            }
          : {},
      ],
    };
    const [items, total] = await Promise.all([
      this.prisma.db.enquiry.findMany({
        where,
        select: ENQUIRY_LIST_SELECT,
        // Due follow-ups first, then newest.
        orderBy: [{ nextFollowUpAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }],
        ...pageArgs(q),
      }),
      this.prisma.db.enquiry.count({ where }),
    ]);
    return paginated(items, total, q);
  }

  async get(id: string) {
    const enquiry = await this.prisma.db.enquiry.findFirst({
      where: { id, ...branchScope() },
      include: {
        assignedTo: { select: { id: true, name: true } },
        branch: { select: { id: true, name: true, code: true } },
        followUps: {
          orderBy: { dueAt: 'asc' },
          include: { user: { select: { id: true, name: true } } },
        },
        convertedCase: { select: { id: true, caseNumber: true } },
        convertedStudent: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    if (!enquiry) throw notFound('Enquiry');
    return enquiry;
  }

  async create(actor: AuthPrincipal, input: CreateData) {
    const branchId = await this.students.resolveBranch(actor, input.branchId);
    const assignedToId =
      input.assignedToId !== undefined
        ? input.assignedToId
        : actor.role === 'COUNSELLOR'
          ? actor.userId
          : null;
    if (assignedToId)
      await assertAssignableStaff(this.prisma.db, assignedToId, branchId, 'assignedToId');

    const { nextFollowUpAt, ...rest } = input;
    return this.prisma.transaction(async (tx) => {
      const enquiry = await tx.enquiry.create({
        data: {
          ...rest,
          organizationId: tenantId(),
          branchId,
          assignedToId,
          status: nextFollowUpAt ? 'FOLLOW_UP' : 'NEW',
        },
      });
      if (nextFollowUpAt) {
        await tx.enquiryFollowUp.create({
          data: {
            organizationId: enquiry.organizationId,
            enquiryId: enquiry.id,
            dueAt: new Date(nextFollowUpAt),
            userId: assignedToId ?? actor.userId,
          },
        });
        await syncNextFollowUp(tx, enquiry.id);
      }
      return enquiry;
    });
  }

  async update(actor: AuthPrincipal, id: string, input: UpdateData) {
    const current = await this.getOpen(id);
    if (input.branchId && input.branchId !== current.branchId) {
      if (isBranchScoped(actor.role)) {
        throw new AppException(
          HttpStatus.FORBIDDEN,
          'FORBIDDEN',
          'Only owners can move enquiries between branches',
        );
      }
      await this.students.assertBranch(input.branchId);
    }
    if (input.assignedToId) {
      await assertAssignableStaff(
        this.prisma.db,
        input.assignedToId,
        input.branchId ?? current.branchId,
        'assignedToId',
      );
    }
    return this.prisma.db.enquiry.update({
      where: { id },
      data: {
        ...input,
        lostReason: input.status && input.status !== 'LOST' ? null : input.lostReason,
      },
      select: ENQUIRY_LIST_SELECT,
    });
  }

  async assign(id: string, userId: string | null) {
    const current = await this.getOpen(id);
    if (userId) await assertAssignableStaff(this.prisma.db, userId, current.branchId, 'userId');
    return this.prisma.db.enquiry.update({
      where: { id },
      data: { assignedToId: userId },
      select: ENQUIRY_LIST_SELECT,
    });
  }

  async addFollowUp(
    actor: AuthPrincipal,
    id: string,
    input: z.output<typeof createFollowUpSchema>,
  ) {
    const current = await this.getOpen(id);
    return this.prisma.transaction(async (tx) => {
      const followUp = await tx.enquiryFollowUp.create({
        data: {
          organizationId: tenantId(),
          enquiryId: id,
          dueAt: new Date(input.dueAt),
          note: input.note,
          userId: actor.userId,
        },
      });
      if (current.status === 'NEW' || current.status === 'CONTACTED') {
        await tx.enquiry.update({ where: { id }, data: { status: 'FOLLOW_UP' } });
      }
      await syncNextFollowUp(tx, id);
      return followUp;
    });
  }

  async completeFollowUp(
    id: string,
    followUpId: string,
    input: z.output<typeof completeFollowUpSchema>,
  ) {
    await this.getOpen(id);
    return this.prisma.transaction(async (tx) => {
      const { count } = await tx.enquiryFollowUp.updateMany({
        where: { id: followUpId, enquiryId: id, completedAt: null },
        data: { completedAt: new Date(), outcome: input.outcome },
      });
      if (count !== 1) throw notFound('Follow-up');
      await tx.enquiry.updateMany({ where: { id, status: 'NEW' }, data: { status: 'CONTACTED' } });
      await syncNextFollowUp(tx, id);
      return { id: followUpId };
    });
  }

  /**
   * Turns an enquiry into a student + case (at COUNSELLING) in one transaction.
   * If the phone/email already belongs to a student, responds 409 STUDENT_EXISTS with
   * meta.studentId, so the UI can offer "link to existing student" (existingStudentId).
   */
  async convert(actor: AuthPrincipal, id: string, input: ConvertData) {
    const enquiry = await this.getOpen(id);

    return this.prisma.transaction(async (tx) => {
      let studentId: string;
      if (input.existingStudentId) {
        const existing = await tx.student.findFirst({
          where: { id: input.existingStudentId, ...branchScope() },
          select: { id: true },
        });
        if (!existing) throw notFound('Student');
        studentId = existing.id;
      } else {
        const names = input.student ?? splitName(enquiry.fullName);
        const email = input.student?.email ?? enquiry.email ?? null;
        await assertNoDuplicate(tx, enquiry.phone, email);
        const student = await tx.student.create({
          data: {
            organizationId: tenantId(),
            branchId: enquiry.branchId,
            firstName: names.firstName,
            middleName: names.middleName ?? null,
            lastName: names.lastName,
            phone: enquiry.phone,
            email,
            dateOfBirth: dateOnly(input.student?.dateOfBirth),
          },
        });
        studentId = student.id;
      }

      const counsellorId =
        input.case.counsellorId ??
        enquiry.assignedToId ??
        (actor.role === 'COUNSELLOR' ? actor.userId : null);
      if (counsellorId) await assertAssignableStaff(tx, counsellorId, enquiry.branchId);

      const created = await createCaseRecord(tx, actor, {
        studentId,
        branchId: enquiry.branchId,
        destinationCountry: input.case.destinationCountry,
        intakeYear: input.case.intakeYear,
        intakeMonth: input.case.intakeMonth,
        studyLevel: input.case.studyLevel ?? enquiry.interestedLevel ?? null,
        counsellorId,
        enquiryId: enquiry.id,
        stage: 'COUNSELLING',
      });

      await tx.enquiryFollowUp.updateMany({
        where: { enquiryId: id, completedAt: null },
        data: { completedAt: new Date(), outcome: 'Converted to a case' },
      });
      await tx.enquiry.update({
        where: { id },
        data: {
          status: 'CONVERTED',
          convertedStudentId: studentId,
          convertedAt: new Date(),
          nextFollowUpAt: null,
        },
      });

      return { studentId, caseId: created.id, caseNumber: created.caseNumber };
    });
  }

  /** Converted enquiries are history: they can be read but not changed. */
  private async getOpen(id: string) {
    const enquiry = await this.prisma.db.enquiry.findFirst({ where: { id, ...branchScope() } });
    if (!enquiry) throw notFound('Enquiry');
    if (enquiry.status === 'CONVERTED') {
      throw new AppException(
        HttpStatus.CONFLICT,
        'ENQUIRY_CONVERTED',
        'This enquiry has already been converted',
      );
    }
    return enquiry;
  }
}

/** Keeps Enquiry.nextFollowUpAt equal to the earliest open follow-up, for fast "due" lists. */
async function syncNextFollowUp(tx: ScopedTx, enquiryId: string) {
  const next = await tx.enquiryFollowUp.findFirst({
    where: { enquiryId, completedAt: null },
    orderBy: { dueAt: 'asc' },
    select: { dueAt: true },
  });
  await tx.enquiry.update({
    where: { id: enquiryId },
    data: { nextFollowUpAt: next?.dueAt ?? null },
  });
}

/** "Sita Kumari Sharma" -> first "Sita", middle "Kumari", last "Sharma". One word -> last name "-". */
export function splitName(full: string) {
  const parts = full.trim().split(/\s+/);
  if (parts.length === 1) return { firstName: parts[0]!, middleName: null, lastName: '-' };
  return {
    firstName: parts[0]!,
    middleName: parts.length > 2 ? parts.slice(1, -1).join(' ') : null,
    lastName: parts[parts.length - 1]!,
  };
}
