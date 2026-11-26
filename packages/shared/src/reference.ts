/** Reference data shared by the API (validation) and web (dropdowns). */

/** Common study destinations for Nepali students. ISO-3166 alpha-2. Extend as needed. */
export const DESTINATIONS = [
  { code: 'AU', name: 'Australia' },
  { code: 'JP', name: 'Japan' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'CA', name: 'Canada' },
  { code: 'US', name: 'United States' },
  { code: 'NZ', name: 'New Zealand' },
  { code: 'KR', name: 'South Korea' },
  { code: 'DE', name: 'Germany' },
  { code: 'IE', name: 'Ireland' },
  { code: 'FR', name: 'France' },
  { code: 'NL', name: 'Netherlands' },
  { code: 'FI', name: 'Finland' },
  { code: 'DK', name: 'Denmark' },
  { code: 'SE', name: 'Sweden' },
  { code: 'CY', name: 'Cyprus' },
  { code: 'MT', name: 'Malta' },
  { code: 'AE', name: 'United Arab Emirates' },
  { code: 'MY', name: 'Malaysia' },
  { code: 'IN', name: 'India' },
  { code: 'CN', name: 'China' },
] as const;

export type DestinationCode = (typeof DESTINATIONS)[number]['code'];
export const DESTINATION_CODES = DESTINATIONS.map((d) => d.code) as [
  DestinationCode,
  ...DestinationCode[],
];

export function destinationName(code: string): string {
  return DESTINATIONS.find((d) => d.code === code)?.name ?? code;
}

export const STUDY_LEVELS = [
  'LANGUAGE',
  'FOUNDATION',
  'DIPLOMA',
  'BACHELOR',
  'MASTER',
  'PHD',
  'VOCATIONAL',
] as const;
export type StudyLevel = (typeof STUDY_LEVELS)[number];

export const ENQUIRY_SOURCES = [
  'WALK_IN',
  'PHONE',
  'PUBLIC_FORM',
  'FACEBOOK',
  'INSTAGRAM',
  'TIKTOK',
  'REFERRAL',
  'EDUCATION_FAIR',
  'OTHER',
] as const;
export type EnquirySource = (typeof ENQUIRY_SOURCES)[number];

export const ENQUIRY_STATUSES = ['NEW', 'CONTACTED', 'FOLLOW_UP', 'CONVERTED', 'LOST'] as const;
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number];

export const TEST_TYPES = [
  'IELTS',
  'PTE',
  'TOEFL',
  'DUOLINGO',
  'JLPT',
  'NAT',
  'TOPIK',
  'GRE',
  'GMAT',
  'SAT',
  'OTHER',
] as const;

// ───────────── Money ─────────────

/** Cash is deliberately absent: July 2026 rules require bank or wallet payments only. */
export const PAYMENT_METHODS = [
  'BANK_TRANSFER',
  'ESEWA',
  'KHALTI',
  'FONEPAY',
  'CONNECTIPS',
  'CARD',
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const REFUND_STATUSES = ['REQUESTED', 'APPROVED', 'PAID', 'REJECTED'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

// ───────────── Documents ─────────────

export const DOCUMENT_STATUSES = ['PENDING', 'UPLOADED', 'VERIFIED', 'REJECTED'] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

/** Common document types. Checklists may also use their own UPPER_SNAKE keys. */
export const DOCUMENT_TYPES = {
  PASSPORT: 'Passport',
  CITIZENSHIP: 'Citizenship certificate',
  PHOTO: 'Passport-size photo',
  SEE_CERTIFICATE: 'SEE/SLC certificate and marksheet',
  PLUS_TWO_TRANSCRIPT: '+2 transcript and certificate',
  BACHELOR_TRANSCRIPT: "Bachelor's transcript and certificate",
  CHARACTER_CERTIFICATE: 'Character certificate',
  ENGLISH_TEST: 'English test result (IELTS/PTE/TOEFL)',
  JAPANESE_TEST: 'Japanese test result (JLPT/NAT)',
  KOREAN_TEST: 'Korean test result (TOPIK)',
  CV: 'CV',
  SOP: 'Statement of purpose',
  RECOMMENDATION_LETTER: 'Recommendation letter',
  WORK_EXPERIENCE: 'Work experience letter',
  BANK_BALANCE_CERTIFICATE: 'Bank balance certificate',
  BANK_STATEMENT: 'Bank statement',
  SPONSOR_INCOME: 'Sponsor income source documents',
  RELATIONSHIP_CERTIFICATE: 'Relationship verification certificate',
  TAX_CLEARANCE: 'Tax clearance certificate',
  PROPERTY_VALUATION: 'Property valuation',
  OFFER_LETTER: 'Offer letter',
  COE: 'Confirmation of enrolment (CoE)',
  GTE_STATEMENT: 'Genuine student statement',
  MEDICAL: 'Medical examination',
  POLICE_REPORT: 'Police clearance report',
  NOC: 'No objection certificate (MoEST)',
  VISA_GRANT: 'Visa grant',
  SIGNED_AGREEMENT: 'Signed service agreement',
  OTHER: 'Other',
} as const;
export type KnownDocumentType = keyof typeof DOCUMENT_TYPES;

export function documentTypeLabel(type: string): string {
  return (DOCUMENT_TYPES as Record<string, string>)[type] ?? type;
}

/** What may be uploaded. Checked when signing the upload URL and again after upload (HEAD). */
export const UPLOAD_CONTENT_TYPES = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
} as const;
export type UploadContentType = keyof typeof UPLOAD_CONTENT_TYPES;
export const UPLOAD_CONTENT_TYPE_LIST = Object.keys(UPLOAD_CONTENT_TYPES) as [
  UploadContentType,
  ...UploadContentType[],
];
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Presigned URLs never live longer than this (security rule: under 10 minutes). */
export const PRESIGNED_URL_MAX_SECONDS = 600;

/**
 * Normalises Nepali phone numbers to E.164 so "984-1234567", "9841234567" and
 * "+977 9841234567" are recognised as the same student.
 *  - 10-digit mobiles starting with 9        -> +977XXXXXXXXXX
 *  - landlines with a leading 0 (01-4412345)  -> +977 + number without the 0
 *  - 00 international prefix                 -> +
 * Anything else is returned with formatting characters removed.
 */
export function normalizePhone(raw: string): string {
  let s = raw.trim().replace(/[\s\-().]/g, '');
  if (s.startsWith('00')) s = `+${s.slice(2)}`;
  if (s.startsWith('+')) return s;
  if (/^977\d{8,10}$/.test(s)) return `+${s}`;
  if (/^9\d{9}$/.test(s)) return `+977${s}`;
  if (/^0\d{7,9}$/.test(s)) return `+977${s.slice(1)}`;
  return s;
}
