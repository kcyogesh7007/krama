import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { bsFiscalYear } from '@krama/bs-date';
import type { createPaymentSchema, listPaymentsQuerySchema } from '@krama/shared';
import type { z } from 'zod';
import { branchScope } from '../../common/auth/branch-scope';
import type { AuthPrincipal } from '../../common/auth/decorators';
import { AppException, notFound } from '../../common/errors';
import { pageArgs, paginated } from '../../common/pagination';
import { tenantId } from '../../infra/context/request-context';
import { IdempotencyService } from '../../infra/idempotency/idempotency.service';
import { PdfService } from '../../infra/pdf/pdf.service';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { nextSequence } from '../../infra/prisma/sequence';
import type { ScopedTx } from '../../infra/prisma/tenant.extension';
import { StorageService, storageKeys } from '../../infra/storage/storage.service';
import { studentFullName } from '../agreements/agreements.service';
import { buildReceiptPdf } from './receipt-pdf';

type CreateData = z.output<typeof createPaymentSchema>;
type ListQuery = z.output<typeof listPaymentsQuerySchema>;
type Db = ScopedTx | PrismaService['db'];

/** Allow for clock differences between the browser and the server. */
const FUTURE_TOLERANCE_MS = 5 * 60_000;

const unprocessable = (code: string, message: string, meta?: Record<string, unknown>) =>
  new AppException(HttpStatus.UNPROCESSABLE_ENTITY, code, message, undefined, meta);

export const PAYMENT_SELECT = {
  id: true,
  caseId: true,
  amountPaisa: true,
  method: true,
  referenceNumber: true,
  payerName: true,
  receivedAt: true,
  receiptNumber: true,
  note: true,
  voidedAt: true,
  voidReason: true,
  createdAt: true,
  recordedBy: { select: { id: true, name: true } },
} as const;

/** `KTM-2083/84-000042`: branch code, BS fiscal year, 6-digit counter that restarts each year. */
export function formatReceiptNumber(branchCode: string, fiscalYear: string, n: number): string {
  return `${branchCode}-${fiscalYear}-${String(n).padStart(6, '0')}`;
}

/**
 * Money totals for a case. "Net received" is payments minus refunds actually paid out;
 * outstanding is what's still owed under the acknowledged agreement.
 */
export async function caseMoney(db: Db, caseId: string) {
  const [paid, refunded, pending, agreement] = await Promise.all([
    db.payment.aggregate({ where: { caseId, voidedAt: null }, _sum: { amountPaisa: true } }),
    db.refund.aggregate({ where: { caseId, status: 'PAID' }, _sum: { amountPaisa: true } }),
    db.refund.aggregate({
      where: { caseId, status: { in: ['REQUESTED', 'APPROVED'] } },
      _sum: { amountPaisa: true },
    }),
    db.agreement.findFirst({
      where: { caseId, status: 'ACKNOWLEDGED' },
      select: {
        id: true,
        version: true,
        totalFeePaisa: true,
        refundPolicy: true,
        feeItems: { select: { amountPaisa: true, refundable: true } },
      },
    }),
  ]);
  const receivedPaisa = paid._sum.amountPaisa ?? 0;
  const refundedPaisa = refunded._sum.amountPaisa ?? 0;
  const netPaisa = receivedPaisa - refundedPaisa;
  const agreedPaisa = agreement?.totalFeePaisa ?? 0;
  return {
    agreement: agreement && {
      id: agreement.id,
      version: agreement.version,
      totalFeePaisa: agreement.totalFeePaisa,
      refundablePaisa: agreement.feeItems
        .filter((f) => f.refundable)
        .reduce((s, f) => s + f.amountPaisa, 0),
      refundPolicy: agreement.refundPolicy,
    },
    agreedPaisa,
    receivedPaisa,
    refundedPaisa,
    pendingRefundPaisa: pending._sum.amountPaisa ?? 0,
    netPaisa,
    outstandingPaisa: Math.max(0, agreedPaisa - netPaisa),
  };
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger('Payments');

  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly pdf: PdfService,
    private readonly storage: StorageService,
  ) {}

  /**
   * Records a payment. Rules:
   *  - the case has an ACKNOWLEDGED agreement (fees are only taken under a written agreement)
   *  - a bank/wallet reference is required, and the same transaction can't be recorded twice
   *  - the total can't exceed the agreed fees
   *  - the receipt number is gapless per branch and BS fiscal year (same transaction)
   */
  async create(actor: AuthPrincipal, caseId: string, input: CreateData, key: string | undefined) {
    const result = await this.idempotency.run(
      { key, scope: `payment.create:${caseId}`, userId: actor.userId, payload: input },
      async (tx) => {
        const c = await tx.case.findFirst({
          where: { id: caseId, ...branchScope() },
          select: { id: true, branchId: true, branch: { select: { code: true } } },
        });
        if (!c) throw notFound('Case');

        const receivedAt = new Date(input.receivedAt);
        if (receivedAt.getTime() > Date.now() + FUTURE_TOLERANCE_MS) {
          throw unprocessable('RECEIVED_IN_FUTURE', 'The payment date cannot be in the future');
        }

        // Taking the receipt number first also locks the branch's counter row until commit, so
        // two payments recorded at the same moment can't both pass the "outstanding" check below.
        // If a check fails, the rollback returns the number: no gaps.
        const issuedAt = new Date();
        const fy = bsFiscalYear(issuedAt).label;
        const n = await nextSequence(tx, 'receipt', `${c.branch.code}:${fy}`);

        const money = await caseMoney(tx, caseId);
        if (!money.agreement) {
          throw new AppException(
            HttpStatus.CONFLICT,
            'AGREEMENT_NOT_ACKNOWLEDGED',
            'Payments can only be recorded once the student has acknowledged the agreement',
          );
        }
        if (input.amountPaisa > money.outstandingPaisa) {
          throw unprocessable(
            'EXCEEDS_AGREED_FEES',
            'This is more than the student still owes under the agreement',
            { outstandingPaisa: money.outstandingPaisa },
          );
        }

        const duplicate = await tx.payment.findFirst({
          where: { method: input.method, referenceNumber: input.referenceNumber },
          select: { receiptNumber: true },
        });
        if (duplicate) {
          throw new AppException(
            HttpStatus.CONFLICT,
            'DUPLICATE_REFERENCE',
            `This transaction was already recorded (receipt ${duplicate.receiptNumber})`,
            [{ field: 'referenceNumber', messages: ['Already recorded'] }],
            { receiptNumber: duplicate.receiptNumber },
          );
        }

        return tx.payment.create({
          data: {
            organizationId: tenantId(),
            caseId,
            branchId: c.branchId,
            amountPaisa: input.amountPaisa,
            method: input.method,
            referenceNumber: input.referenceNumber,
            payerName: input.payerName,
            receivedAt,
            note: input.note,
            receiptNumber: formatReceiptNumber(c.branch.code, fy, n),
            recordedById: actor.userId,
            createdAt: issuedAt,
          },
          select: PAYMENT_SELECT,
        });
      },
    );

    if (!result.replayed) {
      // Best effort: the receipt URL endpoint creates it on demand if this fails.
      await this.ensureReceipt(result.body.id).catch((err: Error) =>
        this.logger.warn(`Receipt PDF not generated yet: ${err.name}`),
      );
    }
    return result;
  }

  async list(q: ListQuery) {
    const where = {
      AND: [
        branchScope(),
        q.branchId ? { branchId: q.branchId } : {},
        q.caseId ? { caseId: q.caseId } : {},
        q.method ? { method: q.method } : {},
        q.includeVoided ? {} : { voidedAt: null },
        q.from ? { receivedAt: { gte: kathmanduStartOfDay(q.from) } } : {},
        q.to ? { receivedAt: { lt: kathmanduStartOfDay(q.to, 1) } } : {},
        q.q
          ? {
              OR: [
                { receiptNumber: { contains: q.q, mode: 'insensitive' as const } },
                { referenceNumber: { contains: q.q, mode: 'insensitive' as const } },
                { case: { caseNumber: { contains: q.q, mode: 'insensitive' as const } } },
              ],
            }
          : {},
      ],
    };
    const [items, total, sum] = await Promise.all([
      this.prisma.db.payment.findMany({
        where,
        select: {
          ...PAYMENT_SELECT,
          branch: { select: { id: true, code: true } },
          case: {
            select: {
              id: true,
              caseNumber: true,
              student: { select: { id: true, firstName: true, lastName: true } },
            },
          },
        },
        orderBy: { receivedAt: 'desc' },
        ...pageArgs(q),
      }),
      this.prisma.db.payment.count({ where }),
      this.prisma.db.payment.aggregate({
        where: { AND: [...where.AND, { voidedAt: null }] },
        _sum: { amountPaisa: true },
      }),
    ]);
    return { ...paginated(items, total, q), totalPaisa: sum._sum.amountPaisa ?? 0 };
  }

  /** Everything the case page's money card needs. */
  async finance(caseId: string) {
    const c = await this.prisma.db.case.findFirst({
      where: { id: caseId, ...branchScope() },
      select: { id: true },
    });
    if (!c) throw notFound('Case');
    const [money, payments, refunds] = await Promise.all([
      caseMoney(this.prisma.db, caseId),
      this.prisma.db.payment.findMany({
        where: { caseId },
        select: PAYMENT_SELECT,
        orderBy: { receivedAt: 'desc' },
      }),
      this.prisma.db.refund.findMany({
        where: { caseId },
        include: {
          payment: { select: { receiptNumber: true } },
          requestedBy: { select: { id: true, name: true } },
          approvedBy: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return { ...money, payments, refunds };
  }

  /** Payments are never edited or deleted. A mistake is voided (owner only) and re-entered. */
  async void(id: string, reason: string) {
    const payment = await this.find(id);
    if (payment.voidedAt) {
      throw new AppException(HttpStatus.CONFLICT, 'PAYMENT_VOID', 'This payment is already void');
    }
    const openRefunds = await this.prisma.db.refund.count({
      where: { paymentId: id, status: { not: 'REJECTED' } },
    });
    if (openRefunds) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'PAYMENT_HAS_REFUNDS',
        'This payment has refunds. Reject them before voiding it.',
      );
    }
    await this.prisma.db.payment.updateMany({
      where: { id, voidedAt: null },
      data: { voidedAt: new Date(), voidReason: reason },
    });
    return this.prisma.db.payment.findFirstOrThrow({ where: { id }, select: PAYMENT_SELECT });
  }

  async receiptUrl(id: string) {
    const payment = await this.find(id);
    const key = payment.receiptPdfKey ?? (await this.ensureReceipt(id));
    return this.storage.presignDownload(key, {
      inline: true,
      fileName: `Receipt ${payment.receiptNumber.replace('/', '-')}.pdf`,
    });
  }

  /** Generates and stores the receipt PDF once. Receipts are never regenerated (DB trigger). */
  async ensureReceipt(id: string): Promise<string> {
    const p = await this.prisma.db.payment.findFirstOrThrow({
      where: { id },
      include: {
        branch: { select: { name: true, address: true } },
        recordedBy: { select: { name: true } },
        case: {
          select: {
            caseNumber: true,
            student: { select: { firstName: true, middleName: true, lastName: true } },
          },
        },
      },
    });
    if (p.receiptPdfKey) return p.receiptPdfKey;

    const [org, money, receivedToDate] = await Promise.all([
      this.prisma.db.organization.findFirstOrThrow({}),
      caseMoney(this.prisma.db, p.caseId),
      this.prisma.db.payment.aggregate({
        where: { caseId: p.caseId, voidedAt: null, createdAt: { lte: p.createdAt } },
        _sum: { amountPaisa: true },
      }),
    ]);
    const { buffer } = await this.pdf.render(
      buildReceiptPdf({
        org,
        branch: p.branch,
        receiptNumber: p.receiptNumber,
        issuedAt: p.createdAt,
        receivedAt: p.receivedAt,
        amountPaisa: p.amountPaisa,
        method: p.method,
        referenceNumber: p.referenceNumber,
        payerName: p.payerName,
        studentName: studentFullName(p.case.student),
        caseNumber: p.case.caseNumber,
        recordedBy: p.recordedBy.name,
        agreedTotalPaisa: money.agreedPaisa,
        receivedToDatePaisa: receivedToDate._sum.amountPaisa ?? 0,
      }),
    );
    const key = storageKeys.receiptPdf(tenantId(), p.caseId, p.id);
    await this.storage.put(key, buffer, 'application/pdf');
    await this.prisma.db.payment.updateMany({
      where: { id, receiptPdfKey: null },
      data: { receiptPdfKey: key },
    });
    return key;
  }

  private async find(id: string) {
    const payment = await this.prisma.db.payment.findFirst({ where: { id, ...branchScope() } });
    if (!payment) throw notFound('Payment');
    return payment;
  }
}

/** Midnight in Kathmandu (UTC+05:45) of a YYYY-MM-DD date, plus `addDays`. */
function kathmanduStartOfDay(isoDate: string, addDays = 0): Date {
  const utcMidnight = Date.parse(`${isoDate}T00:00:00Z`) + addDays * 86_400_000;
  return new Date(utcMidnight - (5 * 60 + 45) * 60_000);
}
