import { Injectable } from '@nestjs/common';
import { destinationName, documentTypeLabel } from '@krama/shared';
import { notFound } from '../../common/errors';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { StorageService } from '../../infra/storage/storage.service';
import { caseMoney, PaymentsService } from '../payments/payments.service';

/**
 * What a student sees about their own cases. Read-only, and deliberately narrow: no internal
 * notes, no staff contact details beyond their counsellor's name, nothing about other students.
 * Every query filters by the signed-in studentId on top of the tenant scope.
 */
@Injectable()
export class PortalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly payments: PaymentsService,
  ) {}

  async me(studentId: string) {
    const [student, org, cases] = await Promise.all([
      this.prisma.db.student.findFirstOrThrow({
        where: { id: studentId },
        select: { firstName: true, lastName: true, email: true },
      }),
      this.prisma.db.organization.findFirstOrThrow({
        select: { name: true, phone: true, email: true },
      }),
      this.prisma.db.case.findMany({
        where: { studentId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          caseNumber: true,
          stage: true,
          destinationCountry: true,
          intakeYear: true,
          intakeMonth: true,
        },
      }),
    ]);
    return {
      student,
      organization: org,
      cases: cases.map((c) => ({ ...c, destination: destinationName(c.destinationCountry) })),
    };
  }

  async caseView(studentId: string, caseId: string) {
    const c = await this.prisma.db.case.findFirst({
      where: { id: caseId, studentId },
      select: {
        id: true,
        caseNumber: true,
        stage: true,
        stageEnteredAt: true,
        destinationCountry: true,
        intakeYear: true,
        intakeMonth: true,
        studyLevel: true,
        counsellor: { select: { name: true } },
        branch: { select: { name: true, phone: true, address: true } },
        stageEvents: {
          orderBy: { createdAt: 'desc' },
          select: { fromStage: true, toStage: true, createdAt: true },
        },
      },
    });
    if (!c) throw notFound('Case');

    const [agreement, requirements, payments, money] = await Promise.all([
      this.prisma.db.agreement.findFirst({
        where: { caseId, status: { in: ['SENT', 'ACKNOWLEDGED'] } },
        orderBy: { version: 'desc' },
        select: {
          id: true,
          version: true,
          status: true,
          sentAt: true,
          acknowledgedAt: true,
          totalFeePaisa: true,
        },
      }),
      this.prisma.db.documentRequirement.findMany({
        where: { caseId, requestFromStudent: true },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          documentType: true,
          label: true,
          description: true,
          required: true,
          requiresExpiry: true,
          status: true,
          dueAt: true,
          documents: {
            where: { status: { not: 'PENDING' } },
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { fileName: true, status: true, rejectionReason: true, uploadedAt: true },
          },
        },
      }),
      this.prisma.db.payment.findMany({
        where: { caseId, voidedAt: null },
        orderBy: { receivedAt: 'desc' },
        select: {
          id: true,
          receiptNumber: true,
          amountPaisa: true,
          method: true,
          receivedAt: true,
        },
      }),
      caseMoney(this.prisma.db, caseId),
    ]);

    return {
      ...c,
      destination: destinationName(c.destinationCountry),
      agreement,
      documents: requirements.map(({ documents, ...r }) => ({
        ...r,
        label: r.label || documentTypeLabel(r.documentType),
        latest: documents[0] ?? null,
      })),
      payments,
      money: {
        agreedPaisa: money.agreedPaisa,
        receivedPaisa: money.receivedPaisa,
        refundedPaisa: money.refundedPaisa,
        outstandingPaisa: money.outstandingPaisa,
      },
    };
  }

  async agreementPdfUrl(studentId: string, agreementId: string) {
    const a = await this.prisma.db.agreement.findFirst({
      where: { id: agreementId, case: { studentId }, status: { in: ['SENT', 'ACKNOWLEDGED'] } },
      select: { pdfKey: true, version: true, case: { select: { caseNumber: true } } },
    });
    if (!a?.pdfKey) throw notFound('Agreement');
    return this.storage.presignDownload(a.pdfKey, {
      inline: true,
      fileName: `Agreement ${a.case.caseNumber} v${a.version}.pdf`,
    });
  }

  async receiptUrl(studentId: string, paymentId: string) {
    const p = await this.prisma.db.payment.findFirst({
      where: { id: paymentId, voidedAt: null, case: { studentId } },
      select: { id: true, receiptNumber: true, receiptPdfKey: true },
    });
    if (!p) throw notFound('Receipt');
    const key = p.receiptPdfKey ?? (await this.payments.ensureReceipt(p.id));
    return this.storage.presignDownload(key, {
      inline: true,
      fileName: `Receipt ${p.receiptNumber.replace('/', '-')}.pdf`,
    });
  }
}
