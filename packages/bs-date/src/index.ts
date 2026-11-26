import {
  ANCHOR_AD,
  BS_MONTH_NAMES,
  FIRST_BS_YEAR,
  LAST_BS_YEAR,
  MONTH_LENGTHS,
} from './calendar-data.js';

export { BS_MONTH_NAMES, FIRST_BS_YEAR, LAST_BS_YEAR } from './calendar-data.js';

/** A calendar date. `month` is 1-12 in both calendars. */
export interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

const DAY_MS = 86_400_000;
/** Nepal Standard Time is UTC+05:45 all year (no daylight saving). */
const NEPAL_OFFSET_MS = (5 * 60 + 45) * 60_000;
const ANCHOR_DAY = Math.floor(
  Date.UTC(ANCHOR_AD.year, ANCHOR_AD.month - 1, ANCHOR_AD.day) / DAY_MS,
);

function monthsOf(year: number): readonly number[] {
  const months = MONTH_LENGTHS[year - FIRST_BS_YEAR];
  if (!months) {
    throw new RangeError(
      `BS year ${year} is outside the supported range ${FIRST_BS_YEAR}-${LAST_BS_YEAR}`,
    );
  }
  return months;
}

export function daysInBsMonth(year: number, month: number): number {
  const days = monthsOf(year)[month - 1];
  if (!days) throw new RangeError(`Invalid BS month ${month}`);
  return days;
}

/** Days since 1970-01-01 for a Gregorian calendar date. */
function epochDay(ad: CalendarDate): number {
  return Math.floor(Date.UTC(ad.year, ad.month - 1, ad.day) / DAY_MS);
}

function fromEpochDay(day: number): CalendarDate {
  const d = new Date(day * DAY_MS);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

/** The date it is in Nepal at this instant. */
export function nepalCalendarDate(instant: Date): CalendarDate {
  return fromEpochDay(Math.floor((instant.getTime() + NEPAL_OFFSET_MS) / DAY_MS));
}

/** Gregorian calendar date -> BS. */
export function adToBs(ad: CalendarDate): CalendarDate {
  let remaining = epochDay(ad) - ANCHOR_DAY;
  if (remaining < 0) throw new RangeError('Date is before the supported BS range');
  for (let year = FIRST_BS_YEAR; year <= LAST_BS_YEAR; year++) {
    const months = monthsOf(year);
    for (let m = 0; m < 12; m++) {
      const len = months[m]!;
      if (remaining < len) return { year, month: m + 1, day: remaining + 1 };
      remaining -= len;
    }
  }
  throw new RangeError('Date is after the supported BS range');
}

/** BS -> Gregorian calendar date. */
export function bsToAd(bs: CalendarDate): CalendarDate {
  if (bs.day < 1 || bs.day > daysInBsMonth(bs.year, bs.month)) {
    throw new RangeError(`Invalid BS date ${bs.year}-${bs.month}-${bs.day}`);
  }
  let days = 0;
  for (let year = FIRST_BS_YEAR; year < bs.year; year++) {
    days += monthsOf(year).reduce((a, b) => a + b, 0);
  }
  const months = monthsOf(bs.year);
  for (let m = 0; m < bs.month - 1; m++) days += months[m]!;
  return fromEpochDay(ANCHOR_DAY + days + bs.day - 1);
}

/** The BS date in Nepal at this instant (what a Nepali reader expects on a document). */
export function toBs(instant: Date): CalendarDate {
  return adToBs(nepalCalendarDate(instant));
}

/** True if `instant` falls inside the lookup table. */
export function isBsSupported(instant: Date): boolean {
  try {
    toBs(instant);
    return true;
  } catch {
    return false;
  }
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** "2083-08-10" */
export function formatBs(instant: Date): string {
  const { year, month, day } = toBs(instant);
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** "10 Mangsir 2083" */
export function formatBsLong(instant: Date): string {
  const { year, month, day } = toBs(instant);
  return `${day} ${BS_MONTH_NAMES[month - 1]} ${year}`;
}

/**
 * Nepal's fiscal year starts on 1 Shrawan (BS month 4).
 * 10 Mangsir 2083 -> { startYear: 2083, label: "2083/84" }.
 */
export function bsFiscalYear(instant: Date): { startYear: number; label: string } {
  const { year, month } = toBs(instant);
  const startYear = month >= 4 ? year : year - 1;
  return { startYear, label: `${startYear}/${pad((startYear + 1) % 100)}` };
}
