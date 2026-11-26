import { HttpStatus, Injectable } from '@nestjs/common';
import type {
  listRefundsQuerySchema,
  markRefundPaidSchema,
  requestRefundSchema,
} from '@krama/shared';
import type { z } from 'zod';
import { branchScope } from '../../common/auth/branch-scope';
import type { AuthPrincipal } from '../../common/auth/decorators';
import { AppException, notFound } from '../../common/errors';
import { pageArgs, paginated } from '../../common/pagination';
import { tenantId } from '../../infra/context/request-context';
import { IdempotencyService } from '../../infra/idempotency/idempotency.service';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { nextSequence } from '../../infra/prisma/sequence';

type RequestData = z.output<typeof requestRefundSchema>;
type PaidData = z.output<typeof markRefundPaidSchema>;
type ListQuery = z.output<typeof listRefundsQuerySchema>;

const OPEN_OR_PAID = {
  in: ['REQUESTED', 'APPROVED', 'PAID'] as ('REQUESTED' | 'APPROVED' | 'PAID')[],
};

const REFUND_INCLUDE = {
  payment: { select: { id: true, receiptNumber: true, amountPaisa: true } },
  case: {
    select: {
      id: true,
      caseNumber: true,
      student: { select: { id: true, firstName: true, lastName: true } },
    },
  },
  requestedBy: { select: { id: true, name: true } },
  approvedBy: { select: { id: true, name: true } },
} as const;

const unprocessable = (code: string, message: string, meta?: Record<string, unknown>) =>
  new AppException(HttpStatus.UNPROCESSABLE_ENTITY, code, message, undefined, meta);
const conflict = (code: string, message: string) =>
  new AppException(HttpStatus.CONFLICT, code, message);

/**
 * Refunds go REQUESTED -> APPROVED -> PAID (or REJECTED). They're checked against the agreement:
 *  - a refund never exceeds what's left of its payment
 *  - all refunds on a case never exceed the agreement's refundable fee lines
 * The policy text itself can't be machine-checked, so the approver sees it next to the request.
 * Approval needs a second person, except for the owner (small consultancies).
 */
@Injectable()
export class RefundsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  async request(actor: AuthPrincipal, paymentId: string, input: RequestData, key?: string) {
    return this.idempotency.run(
      { key, scope: `refund.request:${paymentId}`, userId: actor.userId, payload: input },
      async (tx) => {
        const payment = await tx.payment.findFirst({
          where: { id: paymentId, ...branchScope() },
          select: { id: true, caseId: true, amountPaisa: true, voidedAt: true },
        });
        if (!payment) throw notFound('Payment');
        if (payment.voidedAt) throw conflict('PAYMENT_VOID', 'This payment was voided');

        // Serialises refund requests per case so two at once can't both pass the caps.
        await nextSequence(tx, 'refund', payment.caseId);

        // The agreement in force when the money was taken. It may have been voided since (that's
        // often why a refund is due), but it must have been acknowledged.
        const agreement = await tx.agreement.findFirst({
          where: { caseId: payment.caseId, acknowledgedAt: { not: null } },
          orderBy: { version: 'desc' },
          select: { id: true, feeItems: { select: { amountPaisa: true, refundable: true } } },
        });
        if (!agreement) {
          throw conflict(
            'NO_ACKNOWLEDGED_AGREEMENT',
            'There is no acknowledged agreement to refund against',
          );
        }

        const [onPayment, onCase] = await Promise.all([
          tx.refund.aggregate({
            where: { paymentId, status: OPEN_OR_PAID },
            _sum: { amountPaisa: true },
          }),
          tx.refund.aggregate({
            where: { caseId: payment.caseId, status: OPEN_OR_PAID },
            _sum: { amountPaisa: true },
          }),
        ]);
        const leftOnPayment = payment.amountPaisa - (onPayment._sum.amountPaisa ?? 0);
        if (input.amountPaisa > leftOnPayment) {
          throw unprocessable(
            'REFUND_EXCEEDS_PAYMENT',
            'This is more than is left to refund on this payment',
            { availablePaisa: leftOnPayment },
          );
        }
        const refundable = agreement.feeItems
          .filter((f) => f.refundable)
          .reduce((s, f) => s + f.amountPaisa, 0);
        const leftUnderAgreement = refundable - (onCase._sum.amountPaisa ?? 0);
        if (input.amountPaisa > leftUnderAgreement) {
          throw unprocessable(
            'REFUND_EXCEEDS_REFUNDABLE',
            "This is more than the agreement's refundable fees allow",
            { availablePaisa: Math.max(0, leftUnderAgreement) },
          );
        }

        return tx.refund.create({
          data: {
            organizationId: tenantId(),
            caseId: payment.caseId,
            paymentId,
            agreementId: agreement.id,
            amountPaisa: input.amountPaisa,
            reason: input.reason,
            requestedById: actor.userId,
          },
          include: REFUND_INCLUDE,
        });
      },
    );
  }

  async approve(actor: AuthPrincipal, id: string) {
    const refund = await this.find(id);
    if (refund.status !== 'REQUESTED') {
      throw conflict('REFUND_NOT_REQUESTED', 'Only requested refunds can be approved');
    }
    if (refund.requestedById === actor.userId && actor.role !== 'OWNER') {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'SEPARATION_OF_DUTIES',
        'Someone other than the requester must approve this refund',
      );
    }
    return this.move(id, 'REQUESTED', {
      status: 'APPROVED',
      approvedById: actor.userId,
      approvedAt: new Date(),
    });
  }

  async reject(id: string, reason: string) {
    const refund = await this.find(id);
    if (refund.status !== 'REQUESTED' && refund.status !== 'APPROVED') {
      throw conflict('REFUND_CLOSED', 'This refund is already closed');
    }
    return this.move(id, refund.status, { status: 'REJECTED', rejectionReason: reason });
  }

  /** The money went back to the student, by bank or wallet, with a reference. */
  async markPaid(id: string, input: PaidData) {
    const refund = await this.find(id);
    if (refund.status !== 'APPROVED') {
      throw conflict('REFUND_NOT_APPROVED', 'Only approved refunds can be marked as paid');
    }
    const paidAt = new Date(input.paidAt);
    if (paidAt.getTime() > Date.now() + 5 * 60_000) {
      throw unprocessable('PAID_IN_FUTURE', 'The refund date cannot be in the future');
    }
    return this.move(id, 'APPROVED', {
      status: 'PAID',
      method: input.method,
      referenceNumber: input.referenceNumber,
      paidAt,
    });
  }

  async list(q: ListQuery) {
    const where = {
      AND: [
        { case: branchScope() },
        q.status ? { status: q.status } : {},
        q.caseId ? { caseId: q.caseId } : {},
      ],
    };
    const [items, total] = await Promise.all([
      this.prisma.db.refund.findMany({
        where,
        include: REFUND_INCLUDE,
        orderBy: { createdAt: 'desc' },
        ...pageArgs(q),
      }),
      this.prisma.db.refund.count({ where }),
    ]);
    return paginated(items, total, q);
  }

  private async find(id: string) {
    const refund = await this.prisma.db.refund.findFirst({ where: { id, case: branchScope() } });
    if (!refund) throw notFound('Refund');
    return refund;
  }

  /** Conditional update: fails cleanly if someone else changed the refund first. */
  private async move(
    id: string,
    from: 'REQUESTED' | 'APPROVED',
    data: Parameters<PrismaService['db']['refund']['updateMany']>[0]['data'],
  ) {
    const { count } = await this.prisma.db.refund.updateMany({ where: { id, status: from }, data });
    if (count !== 1) throw conflict('REFUND_CHANGED', 'This refund was just changed. Refresh.');
    return this.prisma.db.refund.findFirstOrThrow({ where: { id }, include: REFUND_INCLUDE });
  }
}
