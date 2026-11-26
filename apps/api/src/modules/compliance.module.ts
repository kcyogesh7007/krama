import { Module } from '@nestjs/common';
import { IdempotencyService } from '../infra/idempotency/idempotency.service';
import { PdfService } from '../infra/pdf/pdf.service';
import { AgreementAcknowledgementService } from './agreements/agreement-acknowledgement.service';
import { AgreementTemplatesController } from './agreements/agreement-templates.controller';
import { AgreementTemplatesService } from './agreements/agreement-templates.service';
import {
  AgreementsController,
  PublicAgreementsController,
} from './agreements/agreements.controller';
import { AgreementsService } from './agreements/agreements.service';
import { ChecklistsController, DocumentsController } from './documents/documents.controller';
import { ChecklistsService } from './documents/checklists.service';
import { DocumentsService } from './documents/documents.service';
import { PaymentsController } from './payments/payments.controller';
import { PaymentsService } from './payments/payments.service';
import { RefundsService } from './payments/refunds.service';

/**
 * The July 2026 compliance core: agreements (and the student's acknowledgement), the payments
 * ledger with receipts and refunds, and documents.
 */
@Module({
  controllers: [
    AgreementTemplatesController,
    AgreementsController,
    PublicAgreementsController,
    PaymentsController,
    ChecklistsController,
    DocumentsController,
  ],
  providers: [
    PdfService,
    IdempotencyService,
    AgreementTemplatesService,
    AgreementsService,
    AgreementAcknowledgementService,
    PaymentsService,
    RefundsService,
    ChecklistsService,
    DocumentsService,
  ],
  exports: [AgreementAcknowledgementService, DocumentsService, PaymentsService],
})
export class ComplianceModule {}
