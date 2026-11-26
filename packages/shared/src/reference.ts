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
