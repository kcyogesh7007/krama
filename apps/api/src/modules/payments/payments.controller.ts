import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  createPaymentSchema,
  idParamSchema,
  listPaymentsQuerySchema,
  listRefundsQuerySchema,
  markRefundPaidSchema,
  reasonSchema,
  requestRefundSchema,
} from '@krama/shared';
import type { Response } from 'express';
import type { z } from 'zod';
import { type AuthPrincipal, CurrentUser, RequirePermissions } from '../../common/auth/decorators';
import type { IdempotentResult } from '../../infra/idempotency/idempotency.service';
import { PaymentsService } from './payments.service';
import { RefundsService } from './refunds.service';

const IDEMPOTENCY_HEADER = {
  name: 'Idempotency-Key',
  required: true,
  description:
    'A new UUID per submission. Retrying with the same key and body returns the original response instead of recording the money twice.',
};

/** Sends a stored response with its original status, and says so in a header. */
function reply<T>(res: Response, result: IdempotentResult<T>): T {
  res.status(result.status);
  if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
  return result.body;
}

@ApiTags('payments')
@ApiBearerAuth()
@Controller()
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly refunds: RefundsService,
  ) {}

  /** The ledger. `totalPaisa` sums the non-void payments matching the filters. */
  @RequirePermissions('payment.read')
  @Get('payments')
  list(@Query({ schema: listPaymentsQuerySchema }) q: z.output<typeof listPaymentsQuerySchema>) {
    return this.payments.list(q);
  }

  @RequirePermissions('payment.write')
  @ApiHeader(IDEMPOTENCY_HEADER)
  @Post('cases/:caseId/payments')
  async create(
    @CurrentUser() actor: AuthPrincipal,
    @Param('caseId', { schema: idParamSchema }) caseId: string,
    @Body({ schema: createPaymentSchema }) body: z.output<typeof createPaymentSchema>,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return reply(res, await this.payments.create(actor, caseId, body, key));
  }

  /** Agreed fees, received, refunded, outstanding, plus the case's payments and refunds. */
  @RequirePermissions('payment.read')
  @Get('cases/:caseId/finance')
  finance(@Param('caseId', { schema: idParamSchema }) caseId: string) {
    return this.payments.finance(caseId);
  }

  @RequirePermissions('payment.read')
  @Get('payments/:id/receipt-url')
  receiptUrl(@Param('id', { schema: idParamSchema }) id: string) {
    return this.payments.receiptUrl(id);
  }

  /** Owner only. Payments are never edited or deleted. */
  @RequirePermissions('payment.void')
  @HttpCode(HttpStatus.OK)
  @Post('payments/:id/void')
  void(
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: reasonSchema }) body: z.output<typeof reasonSchema>,
  ) {
    return this.payments.void(id, body.reason);
  }

  // ───────────── Refunds ─────────────

  @RequirePermissions('refund.request')
  @ApiHeader(IDEMPOTENCY_HEADER)
  @Post('payments/:id/refunds')
  async requestRefund(
    @CurrentUser() actor: AuthPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: requestRefundSchema }) body: z.output<typeof requestRefundSchema>,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return reply(res, await this.refunds.request(actor, id, body, key));
  }

  @RequirePermissions('payment.read')
  @Get('refunds')
  listRefunds(
    @Query({ schema: listRefundsQuerySchema }) q: z.output<typeof listRefundsQuerySchema>,
  ) {
    return this.refunds.list(q);
  }

  @RequirePermissions('refund.approve')
  @HttpCode(HttpStatus.OK)
  @Post('refunds/:id/approve')
  approve(@CurrentUser() actor: AuthPrincipal, @Param('id', { schema: idParamSchema }) id: string) {
    return this.refunds.approve(actor, id);
  }

  @RequirePermissions('refund.approve')
  @HttpCode(HttpStatus.OK)
  @Post('refunds/:id/reject')
  reject(
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: reasonSchema }) body: z.output<typeof reasonSchema>,
  ) {
    return this.refunds.reject(id, body.reason);
  }

  @RequirePermissions('payment.write')
  @HttpCode(HttpStatus.OK)
  @Post('refunds/:id/mark-paid')
  markPaid(
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: markRefundPaidSchema }) body: z.output<typeof markRefundPaidSchema>,
  ) {
    return this.refunds.markPaid(id, body);
  }
}
