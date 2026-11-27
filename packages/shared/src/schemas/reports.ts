import { z } from 'zod';
import { paginationSchema } from './pipeline.js';

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));
const isoDate = z.iso.date();

// ───────────── Complaints register ─────────────

export const COMPLAINT_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const;
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];

export const COMPLAINT_CATEGORIES = [
  'FEES_REFUND',
  'MISREPRESENTATION',
  'DOCUMENTATION',
  'SERVICE_QUALITY',
  'STAFF_CONDUCT',
  'OTHER',
] as const;
export type ComplaintCategory = (typeof COMPLAINT_CATEGORIES)[number];

export const COMPLAINT_CHANNELS = [
  'WALK_IN',
  'PHONE',
  'EMAIL',
  'LETTER',
  'SOCIAL_MEDIA',
  'MINISTRY_REFERRAL',
  'OTHER',
] as const;

export const createComplaintSchema = z.object({
  /** The complainant may not be a student (a parent, a sponsor). */
  complainantName: text(160),
  complainantContact: optionalText(160),
  channel: z.enum(COMPLAINT_CHANNELS),
  receivedAt: z.iso.datetime({ offset: true }),
  category: z.enum(COMPLAINT_CATEGORIES),
  description: text(5000),
  /** Link to a case by its number, e.g. C-00042 (optional). */
  caseNumber: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^C-\d{5,}$/, 'Use the case number, e.g. C-00042')
    .nullish()
    .or(z.literal('').transform(() => null)),
  branchId: z.uuid().optional(),
  assignedToId: z.uuid().nullish(),
});
export type CreateComplaintInput = z.input<typeof createComplaintSchema>;

/** The original description can't be edited: the register must show what was reported. */
export const updateComplaintSchema = z
  .object({
    status: z.enum(COMPLAINT_STATUSES),
    category: z.enum(COMPLAINT_CATEGORIES),
    assignedToId: z.uuid().nullable(),
    resolution: optionalText(5000),
  })
  .partial()
  .refine((v) => !(v.status === 'RESOLVED' || v.status === 'CLOSED') || v.resolution !== null, {
    path: ['resolution'],
    message: 'Describe how the complaint was resolved',
  });
export type UpdateComplaintInput = z.input<typeof updateComplaintSchema>;

export const listComplaintsQuerySchema = paginationSchema.extend({
  status: z.enum(COMPLAINT_STATUSES).optional(),
  category: z.enum(COMPLAINT_CATEGORIES).optional(),
  branchId: z.uuid().optional(),
  open: z.stringbool().optional(),
});

// ───────────── Report period ─────────────

/** "2083/84" -> 2083 */
const fiscalYearSchema = z
  .string()
  .regex(/^\d{4}\/\d{2}$/, 'Use a fiscal year like 2083/84')
  .transform((s) => Number(s.slice(0, 4)));

/** Either a BS fiscal year or a from/to date range (inclusive, Nepal dates). */
export const reportPeriodSchema = z
  .object({
    fy: fiscalYearSchema.optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
    branchId: z.uuid().optional(),
  })
  .refine((v) => (v.fy !== undefined) !== (v.from !== undefined || v.to !== undefined), {
    message: 'Give either a fiscal year or a from/to range',
  })
  .refine((v) => v.fy !== undefined || (v.from && v.to && v.from <= v.to), {
    message: 'Give both from and to, with from before to',
  });
export type ReportPeriodQuery = z.input<typeof reportPeriodSchema>;

export const EXPORT_KINDS = ['student-data', 'income-refunds', 'complaints'] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];
export const exportParamsSchema = z.object({
  kind: z.enum(EXPORT_KINDS),
  format: z.enum(['csv', 'xlsx']),
});

// ───────────── Audit log ─────────────

export const listAuditQuerySchema = paginationSchema.extend({
  entityType: z.string().max(60).optional(),
  entityId: z.string().max(60).optional(),
  actorUserId: z.uuid().optional(),
  action: z.string().max(80).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});
