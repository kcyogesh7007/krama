import { Injectable } from '@nestjs/common';
import {
  type CaseStage,
  createCaseSchema,
  listCasesQuerySchema,
  TERMINAL_STAGES,
  updateCaseSchema,
} from '@krama/shared';
import type { z } from 'zod';
import { branchScope } from '../../common/auth/branch-scope';
import type { AuthPrincipal } from '../../common/auth/decorators';
import { notFound } from '../../common/errors';
import { pageArgs, paginated } from '../../common/pagination';
import { tenantId } from '../../infra/context/request-context';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { nextSequence } from '../../infra/prisma/sequence';
import type { ScopedTx } from '../../infra/prisma/tenant.extension';
import { assertAssignableStaff } from '../users/staff-lookup';
import { assertCanEditCase } from './case-access';
import { CaseStateMachineService } from './case-state-machine.service';

type ListQuery = z.output<typeof listCasesQuerySchema>;
type CreateData = z.output<typeof createCaseSchema>;
type UpdateData = z.output<typeof updateCaseSchema>;

const CASE_LIST_SELECT = {
  id: true,
  caseNumber: true,
  stage: true,
  stageEnteredAt: true,
  destinationCountry: true,
  intakeYear: true,
  intakeMonth: true,
  studyLevel: true,
  createdAt: true,
  student: { select: { id: true, firstName: true, lastName: true, phone: true } },
  counsellor: { select: { id: true, name: true } },
  branch: { select: { id: true, name: true, code: true } },
} as const;

export interface NewCase {
  studentId: string;
  branchId: string;
  destinationCountry: string;
  intakeYear: number;
  intakeMonth: number;
  studyLevel?: string | null;
  counsellorId?: string | null;
  enquiryId?: string | null;
  stage: CaseStage;
}

/**
 * Creates a case with its case number and first stage-history entry.
 * Shared by direct creation and enquiry conversion; call inside a transaction.
 */
export async function createCaseRecord(tx: ScopedTx, actor: AuthPrincipal, data: NewCase) {
  const n = await nextSequence(tx, 'case');
  const created = await tx.case.create({
    data: {
      organizationId: tenantId(),
      ...data,
      caseNumber: `C-${String(n).padStart(5, '0')}`,
    },
  });
  await tx.caseStageEvent.create({
    data: {
      organizationId: created.organizationId,
      caseId: created.id,
      fromStage: null,
      toStage: data.stage,
      actorId: actor.userId,
      note: data.enquiryId ? 'Converted from enquiry' : null,
      createdAt: created.createdAt,
    },
  });
  return created;
}

@Injectable()
export class CasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stateMachine: CaseStateMachineService,
  ) {}

  async list(q: ListQuery) {
    const where = {
      AND: [
        branchScope(),
        q.branchId ? { branchId: q.branchId } : {},
        q.stage?.length ? { stage: { in: q.stage } } : {},
        q.open ? { stage: { notIn: [...TERMINAL_STAGES] } } : {},
        q.counsellorId ? { counsellorId: q.counsellorId } : {},
        q.destination ? { destinationCountry: q.destination } : {},
        q.intakeYear ? { intakeYear: q.intakeYear } : {},
        q.intakeMonth ? { intakeMonth: q.intakeMonth } : {},
        q.q
          ? {
              OR: [
                { caseNumber: { contains: q.q, mode: 'insensitive' as const } },
                { student: { firstName: { contains: q.q, mode: 'insensitive' as const } } },
                { student: { lastName: { contains: q.q, mode: 'insensitive' as const } } },
                { student: { phone: { contains: q.q.replace(/\D/g, '') || q.q } } },
              ],
            }
          : {},
      ],
    };
    const [items, total] = await Promise.all([
      this.prisma.db.case.findMany({
        where,
        select: CASE_LIST_SELECT,
        orderBy: { stageEnteredAt: 'desc' },
        ...pageArgs(q),
      }),
      this.prisma.db.case.count({ where }),
    ]);
    return paginated(items, total, q);
  }

  async get(actor: AuthPrincipal, id: string) {
    const found = await this.prisma.db.case.findFirst({
      where: { id, ...branchScope() },
      include: {
        student: {
          select: {
            id: true,
            firstName: true,
            middleName: true,
            lastName: true,
            phone: true,
            email: true,
            dateOfBirth: true,
          },
        },
        counsellor: { select: { id: true, name: true } },
        branch: { select: { id: true, name: true, code: true } },
        enquiry: { select: { id: true, source: true, createdAt: true } },
        stageEvents: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            fromStage: true,
            toStage: true,
            note: true,
            createdAt: true,
            actor: { select: { id: true, name: true } },
          },
        },
        agreements: {
          orderBy: { version: 'desc' },
          select: {
            id: true,
            version: true,
            status: true,
            totalFeePaisa: true,
            sentAt: true,
            acknowledgedAt: true,
            voidedAt: true,
          },
        },
      },
    });
    if (!found) throw notFound('Case');
    const transitions = await this.stateMachine.options(actor, found);
    return { ...found, transitions };
  }

  async create(actor: AuthPrincipal, input: CreateData) {
    const student = await this.prisma.db.student.findFirst({
      where: { id: input.studentId, ...branchScope() },
      select: { id: true, branchId: true },
    });
    if (!student) throw notFound('Student');

    const counsellorId =
      input.counsellorId !== undefined
        ? input.counsellorId
        : actor.role === 'COUNSELLOR'
          ? actor.userId
          : null;
    if (counsellorId) await assertAssignableStaff(this.prisma.db, counsellorId, student.branchId);

    return this.prisma.transaction((tx) =>
      createCaseRecord(tx, actor, {
        studentId: student.id,
        branchId: student.branchId,
        destinationCountry: input.destinationCountry,
        intakeYear: input.intakeYear,
        intakeMonth: input.intakeMonth,
        studyLevel: input.studyLevel ?? null,
        counsellorId,
        stage: input.initialStage,
      }),
    );
  }

  /** Case details only. The stage is changed through transition(), never here. */
  async update(actor: AuthPrincipal, id: string, input: UpdateData) {
    const current = await this.prisma.db.case.findFirst({
      where: { id, ...branchScope() },
      select: { id: true, branchId: true, counsellorId: true },
    });
    if (!current) throw notFound('Case');
    assertCanEditCase(actor, current);
    if (input.counsellorId)
      await assertAssignableStaff(this.prisma.db, input.counsellorId, current.branchId);

    return this.prisma.db.case.update({ where: { id }, data: input, select: CASE_LIST_SELECT });
  }
}
