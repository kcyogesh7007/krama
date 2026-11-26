import { z } from 'zod';
import { unknownPlaceholders } from '../agreement-text.js';
import { MAX_PAISA } from '../money.js';
import {
  DOCUMENT_STATUSES,
  MAX_UPLOAD_BYTES,
  PAYMENT_METHODS,
  REFUND_STATUSES,
  UPLOAD_CONTENT_TYPE_LIST,
} from '../reference.js';
import { destinationSchema, paginationSchema } from './pipeline.js';

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));
const isoDate = z.iso.date();
const isoDateTime = z.iso.datetime({ offset: true });

/** Money in paisa: a whole number. 1500.50 rupees is sent as 150050. */
export const paisaSchema = z
  .int('Amounts are whole paisa (no decimals)')
  .min(0)
  .max(MAX_PAISA, 'Amount is too large');
export const positivePaisaSchema = paisaSchema.min(1, 'Amount must be more than zero');

/** Bank/wallet transaction id. Required: there is no cash. */
export const referenceNumberSchema = z
  .string()
  .trim()
  .min(3, 'Enter the bank or wallet transaction reference')
  .max(100)
  .transform((s) => s.replace(/\s+/g, ' '));

// ───────────── Agreement templates ─────────────

const templateBody = z
  .string()
  .trim()
  .min(20)
  .max(30_000)
  .superRefine((body, ctx) => {
    const unknown = unknownPlaceholders(body);
    if (unknown.length) {
      ctx.addIssue({ code: 'custom', message: `Unknown placeholders: ${unknown.join(', ')}` });
    }
  });

export const agreementTemplateSchema = z.object({
  name: text(120),
  body: templateBody,
  defaultRefundPolicy: text(10_000),
  defaultAdmissionConditions: text(10_000),
  defaultScholarshipTerms: text(10_000),
});
export type AgreementTemplateInput = z.input<typeof agreementTemplateSchema>;

// ───────────── Agreements ─────────────

export const feeItemSchema = z.object({
  label: text(120),
  amountPaisa: paisaSchema,
  /** Non-refundable items (e.g. visa application fees paid on the student's behalf) cap refunds. */
  refundable: z.boolean().default(true),
});
export type FeeItemInput = z.input<typeof feeItemSchema>;

const feeItems = z
  .array(feeItemSchema)
  .min(1, 'Add at least one fee')
  .max(20)
  .refine((items) => items.reduce((a, i) => a + i.amountPaisa, 0) <= MAX_PAISA, {
    message: 'Total is too large',
  });

const agreementTerms = {
  refundPolicy: text(10_000),
  admissionConditions: text(10_000),
  scholarshipTerms: text(10_000),
};

export const createAgreementSchema = z.object({
  templateId: z.uuid(),
  feeItems,
  /** Leave out to use the template's defaults. */
  refundPolicy: agreementTerms.refundPolicy.optional(),
  admissionConditions: agreementTerms.admissionConditions.optional(),
  scholarshipTerms: agreementTerms.scholarshipTerms.optional(),
});
export type CreateAgreementInput = z.input<typeof createAgreementSchema>;

export const updateAgreementSchema = z.object({ feeItems, ...agreementTerms }).partial();
export type UpdateAgreementInput = z.input<typeof updateAgreementSchema>;

export const reasonSchema = z.object({ reason: text(1000) });
export type ReasonInput = z.input<typeof reasonSchema>;

export const ackTokenParamSchema = z.string().min(20).max(200);

/** The student types their name and ticks the box. Both are recorded as evidence. */
export const acknowledgeAgreementSchema = z.object({
  fullName: text(200),
  accept: z.literal(true, 'Tick the box to confirm you have read and agree'),
});
export type AcknowledgeAgreementInput = z.input<typeof acknowledgeAgreementSchema>;

/** Staff record a paper copy signed in the office, uploaded as a SIGNED_AGREEMENT document. */
export const signedCopySchema = z.object({ documentId: z.uuid() });

// ───────────── Payments and refunds ─────────────

export const createPaymentSchema = z.object({
  amountPaisa: positivePaisaSchema,
  method: z.enum(PAYMENT_METHODS),
  referenceNumber: referenceNumberSchema,
  payerName: optionalText(160),
  receivedAt: isoDateTime,
  note: optionalText(1000),
});
export type CreatePaymentInput = z.input<typeof createPaymentSchema>;

/** Header value; generate one per form submission (crypto.randomUUID()). */
export const idempotencyKeySchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{8,100}$/, 'Idempotency-Key must be 8-100 letters, digits, - or _');

export const listPaymentsQuerySchema = paginationSchema.extend({
  from: isoDate.optional(),
  to: isoDate.optional(),
  method: z.enum(PAYMENT_METHODS).optional(),
  branchId: z.uuid().optional(),
  caseId: z.uuid().optional(),
  includeVoided: z.stringbool().default(false),
});
export type ListPaymentsQuery = z.input<typeof listPaymentsQuerySchema>;

export const requestRefundSchema = z.object({
  amountPaisa: positivePaisaSchema,
  reason: text(1000),
});
export type RequestRefundInput = z.input<typeof requestRefundSchema>;

export const markRefundPaidSchema = z.object({
  method: z.enum(PAYMENT_METHODS),
  referenceNumber: referenceNumberSchema,
  paidAt: isoDateTime,
});
export type MarkRefundPaidInput = z.input<typeof markRefundPaidSchema>;

export const listRefundsQuerySchema = paginationSchema.extend({
  status: z.enum(REFUND_STATUSES).optional(),
  caseId: z.uuid().optional(),
});

// ───────────── Checklists and documents ─────────────

export const documentTypeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9_]{2,40}$/, 'Use capital letters, digits and _ (e.g. BANK_STATEMENT)');

const requirementFields = {
  documentType: documentTypeSchema,
  label: text(160),
  description: optionalText(500),
  required: z.boolean().default(true),
  requiresExpiry: z.boolean().default(false),
  /** Shown to the student in the portal so they can upload it themselves. */
  requestFromStudent: z.boolean().default(true),
};

export const checklistItemSchema = z.object(requirementFields);

export const checklistTemplateSchema = z.object({
  destinationCountry: destinationSchema,
  name: text(120),
  items: z
    .array(checklistItemSchema)
    .min(1)
    .max(60)
    .refine((items) => new Set(items.map((i) => i.documentType)).size === items.length, {
      message: 'Each document type can appear once',
    }),
});
export type ChecklistTemplateInput = z.input<typeof checklistTemplateSchema>;

export const applyChecklistSchema = z.object({ templateId: z.uuid() });

export const createRequirementSchema = z.object({
  ...requirementFields,
  dueAt: isoDateTime.nullish(),
});
export type CreateRequirementInput = z.input<typeof createRequirementSchema>;

export const requestUploadSchema = z.object({
  /** The checklist line this file satisfies. Optional for ad-hoc files. */
  requirementId: z.uuid().nullish(),
  documentType: documentTypeSchema,
  fileName: text(200),
  contentType: z.enum(UPLOAD_CONTENT_TYPE_LIST, 'Upload a PDF, JPG, PNG or WebP file'),
  sizeBytes: z
    .int()
    .min(1)
    .max(MAX_UPLOAD_BYTES, `Files can be up to ${MAX_UPLOAD_BYTES / 1024 / 1024} MB`),
});
export type RequestUploadInput = z.input<typeof requestUploadSchema>;

export const confirmUploadSchema = z.object({ expiresOn: isoDate.nullish() });
export const verifyDocumentSchema = z.object({ expiresOn: isoDate.nullish() });

export const listDocumentsQuerySchema = paginationSchema.extend({
  status: z.enum(DOCUMENT_STATUSES).optional(),
  /** Verified documents whose expiry date is within this many days. */
  expiringWithinDays: z.coerce.number().int().min(1).max(365).optional(),
  branchId: z.uuid().optional(),
});
export type ListDocumentsQuery = z.input<typeof listDocumentsQuerySchema>;
