/**
 * Days in each month of each Bikram Sambat year (Baisakh..Chaitra).
 *
 * There is no formula for BS: month lengths are set each year by the official calendar
 * (Nepal Panchanga Nirnayak Samiti). This table must be checked against the published
 * calendar and extended before its last year. `calendar.spec.ts` fails a year ahead of time.
 *
 * Anchor: 1 Baisakh 2070 = 14 April 2013 (Gregorian).
 *
 * VERIFY BEFORE PRODUCTION: the anchor and every year's start date are tested against known
 * Nepali New Year dates, but individual month lengths came from open-source tables and should be
 * compared against an official calendar.
 */
export const FIRST_BS_YEAR = 2070;
export const ANCHOR_AD = { year: 2013, month: 4, day: 14 } as const;

export const MONTH_LENGTHS: readonly (readonly number[])[] = [
  /* 2070 */ [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  /* 2071 */ [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  /* 2072 */ [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  /* 2073 */ [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  /* 2074 */ [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  /* 2075 */ [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  /* 2076 */ [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  /* 2077 */ [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  /* 2078 */ [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  /* 2079 */ [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  /* 2080 */ [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  /* 2081 */ [31, 31, 32, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  /* 2082 */ [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30],
  /* 2083 */ [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30],
  /* 2084 */ [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30],
  /* 2085 */ [31, 32, 31, 32, 30, 31, 30, 30, 29, 30, 30, 30],
];

export const LAST_BS_YEAR = FIRST_BS_YEAR + MONTH_LENGTHS.length - 1;

export const BS_MONTH_NAMES = [
  'Baisakh',
  'Jestha',
  'Asar',
  'Shrawan',
  'Bhadra',
  'Ashwin',
  'Kartik',
  'Mangsir',
  'Poush',
  'Magh',
  'Falgun',
  'Chaitra',
] as const;
