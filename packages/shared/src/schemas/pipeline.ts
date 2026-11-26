import { z } from 'zod';
import {
  DESTINATION_CODES,
  ENQUIRY_SOURCES,
  ENQUIRY_STATUSES,
  normalizePhone,
  STUDY_LEVELS,
  TEST_TYPES,
} from '../reference.js';
import { CASE_STAGES } from '../stages.js';
import { emailSchema, phoneSchema } from './common.js';

const isoDate = z.iso.date();
const text = (max: number) => z.string().trim().min(1).max(max);
/** Optional free text: '' and null both mean "not set". */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const normalizedPhoneSchema = phoneSchema.transform(normalizePhone);
export const destinationSchema = z.enum(DESTINATION_CODES);
export const intakeYearSchema = z.int().min(2020).max(2100);
export const intakeMonthSchema = z.int().min(1).max(12);

// ───────────── Students ─────────────

export const educationEntrySchema = z.object({
  level: text(60), // e.g. "SEE", "+2 Science", "Bachelor"
  institution: text(200),
  board: optionalText(100),
  yearCompleted: z.int().min(1950).max(2100).nullish(),
  grade: optionalText(30), // GPA or percentage as written on the transcript
});
export type EducationEntry = z.infer<typeof educationEntrySchema>;

export const testScoreSchema = z.object({
  test: z.enum(TEST_TYPES),
  overall: text(20), // "6.5", "N4", "79"
  takenOn: isoDate.nullish(),
});
export type TestScore = z.infer<typeof testScoreSchema>;

const studentFields = {
  firstName: text(80),
  middleName: optionalText(80),
  lastName: text(80),
  dateOfBirth: isoDate.nullish(),
  gender: optionalText(20),
  phone: normalizedPhoneSchema,
  email: emailSchema.nullish().or(z.literal('').transform(() => null)),
  address: optionalText(300),
  guardianName: optionalText(120),
  guardianPhone: normalizedPhoneSchema.nullish().or(z.literal('').transform(() => null)),
  passportNumber: optionalText(20),
  passportExpiry: isoDate.nullish(),
  educationHistory: z.array(educationEntrySchema).max(10),
  testScores: z.array(testScoreSchema).max(10),
  notes: optionalText(2000),
  branchId: z.uuid(),
};

export const createStudentSchema = z.object({
  ...studentFields,
  educationHistory: studentFields.educationHistory.default([]),
  testScores: studentFields.testScores.default([]),
  branchId: studentFields.branchId.optional(),
});
export type CreateStudentInput = z.input<typeof createStudentSchema>;
export type CreateStudentData = z.output<typeof createStudentSchema>;

export const updateStudentSchema = z.object(studentFields).partial();
export type UpdateStudentInput = z.input<typeof updateStudentSchema>;

// ───────────── Enquiries ─────────────

const enquiryFields = {
  fullName: text(160),
  phone: normalizedPhoneSchema,
  email: emailSchema.nullish().or(z.literal('').transform(() => null)),
  source: z.enum(ENQUIRY_SOURCES),
  interestedCountries: z.array(destinationSchema).max(5),
  interestedLevel: z.enum(STUDY_LEVELS).nullish(),
  intakeYear: intakeYearSchema.nullish(),
  intakeMonth: intakeMonthSchema.nullish(),
  message: optionalText(2000),
  branchId: z.uuid(),
  assignedToId: z.uuid().nullish(),
};

export const createEnquirySchema = z.object({
  ...enquiryFields,
  interestedCountries: enquiryFields.interestedCountries.default([]),
  branchId: enquiryFields.branchId.optional(),
  nextFollowUpAt: z.iso.datetime({ offset: true }).nullish(),
});
export type CreateEnquiryInput = z.input<typeof createEnquirySchema>;

export const updateEnquirySchema = z
  .object({
    ...enquiryFields,
    // CONVERTED is set only by the convert endpoint.
    status: z.enum(ENQUIRY_STATUSES).exclude(['CONVERTED']),
    lostReason: optionalText(500),
  })
  .partial()
  .refine((v) => v.status !== 'LOST' || !!v.lostReason, {
    path: ['lostReason'],
    message: 'Say why this enquiry was lost',
  });
export type UpdateEnquiryInput = z.input<typeof updateEnquirySchema>;

export const assignEnquirySchema = z.object({ userId: z.uuid().nullable() });

export const createFollowUpSchema = z.object({
  dueAt: z.iso.datetime({ offset: true }),
  note: optionalText(1000),
});
export type CreateFollowUpInput = z.input<typeof createFollowUpSchema>;

export const completeFollowUpSchema = z.object({ outcome: optionalText(1000) });

/** Public website form: fewer fields, plus a honeypot that bots fill in and humans never see. */
export const publicEnquirySchema = z.object({
  fullName: text(160),
  phone: normalizedPhoneSchema,
  email: emailSchema.nullish().or(z.literal('').transform(() => null)),
  interestedCountries: z.array(destinationSchema).max(5).default([]),
  interestedLevel: z.enum(STUDY_LEVELS).nullish(),
  intakeYear: intakeYearSchema.nullish(),
  intakeMonth: intakeMonthSchema.nullish(),
  message: optionalText(2000),
  branchId: z.uuid().nullish(),
  /** Honeypot: hidden from humans. If filled, the API pretends to accept and discards it. */
  website: z.string().max(500).optional(),
});
export type PublicEnquiryInput = z.input<typeof publicEnquirySchema>;

// ───────────── Cases ─────────────

const caseCore = {
  destinationCountry: destinationSchema,
  intakeYear: intakeYearSchema,
  intakeMonth: intakeMonthSchema,
  studyLevel: z.enum(STUDY_LEVELS).nullish(),
  counsellorId: z.uuid().nullish(),
};

export const createCaseSchema = z.object({
  ...caseCore,
  studentId: z.uuid(),
  /** Cases normally start at COUNSELLING; ENQUIRY is for walk-ins not yet counselled. */
  initialStage: z.enum(['ENQUIRY', 'COUNSELLING']).default('COUNSELLING'),
});
export type CreateCaseInput = z.input<typeof createCaseSchema>;

export const updateCaseSchema = z.object(caseCore).partial();
export type UpdateCaseInput = z.input<typeof updateCaseSchema>;

export const caseCoreSchema = z.object(caseCore);

export const convertEnquirySchema = z.object({
  /** Link to a student who already exists (e.g. a returning student) instead of creating one. */
  existingStudentId: z.uuid().optional(),
  student: z
    .object({
      firstName: text(80),
      middleName: optionalText(80),
      lastName: text(80),
      email: emailSchema.nullish().or(z.literal('').transform(() => null)),
      dateOfBirth: isoDate.nullish(),
    })
    .optional(),
  case: caseCoreSchema,
});
export type ConvertEnquiryInput = z.input<typeof convertEnquirySchema>;

export const transitionCaseSchema = z.object({
  to: z.enum(CASE_STAGES),
  note: optionalText(1000),
});
export type TransitionCaseInput = z.input<typeof transitionCaseSchema>;

// ───────────── List queries ─────────────

/** `?stage=APPLICATION,OFFER` -> ['APPLICATION', 'OFFER'], each validated. */
const csv = <T extends z.ZodType<string, string>>(item: T) =>
  z
    .string()
    .transform((s) => s.split(',').filter(Boolean))
    .pipe(z.array(item));

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(100).optional(),
});

export const listCasesQuerySchema = paginationSchema.extend({
  stage: csv(z.enum(CASE_STAGES)).optional(),
  counsellorId: z.uuid().optional(),
  branchId: z.uuid().optional(),
  destination: destinationSchema.optional(),
  intakeYear: z.coerce.number().int().optional(),
  intakeMonth: z.coerce.number().int().min(1).max(12).optional(),
  /** Only open cases (not CLOSED_* / VISA_REFUSED). */
  open: z.stringbool().optional(),
});
export type ListCasesQuery = z.input<typeof listCasesQuerySchema>;

export const listEnquiriesQuerySchema = paginationSchema.extend({
  status: csv(z.enum(ENQUIRY_STATUSES)).optional(),
  assignedToId: z.uuid().optional(),
  branchId: z.uuid().optional(),
  source: z.enum(ENQUIRY_SOURCES).optional(),
  /** Follow-up date has passed. */
  overdue: z.stringbool().optional(),
});
export type ListEnquiriesQuery = z.input<typeof listEnquiriesQuerySchema>;

export const listStudentsQuerySchema = paginationSchema.extend({
  branchId: z.uuid().optional(),
});
