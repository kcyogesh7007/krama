import { HttpStatus } from '@nestjs/common';
import { BS_MONTH_NAMES, bsMonthKey, fiscalYearBounds, fiscalYearMonths } from '@krama/bs-date';
import type { reportPeriodSchema } from '@krama/shared';
import type { z } from 'zod';
import { AppException } from '../../common/errors';

export type PeriodQuery = z.output<typeof reportPeriodSchema>;

export interface Period {
  /** Inclusive start instant (00:00 Nepal time). */
  start: Date;
  /** Exclusive end instant. */
  end: Date;
  /** "FY 2083/84" or "2026-07-17 to 2026-11-26", for headings and file names. */
  label: string;
  /** BS months covered, in order, for monthly charts. */
  months: { key: string; label: string }[];
  branchId?: string;
}

const NEPAL_OFFSET = (5 * 60 + 45) * 60_000;
const DAY = 86_400_000;
const MAX_DAYS = 3 * 366;

const outOfRange = () =>
  new AppException(
    HttpStatus.UNPROCESSABLE_ENTITY,
    'PERIOD_OUT_OF_RANGE',
    'This period is outside the dates Krama can report on',
  );

/** Nepal midnight of a YYYY-MM-DD date, as a UTC instant. */
export function nepalMidnight(isoDate: string, addDays = 0): Date {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + addDays * DAY - NEPAL_OFFSET);
}

/** Every BS month from the one containing `start` to the one containing `endInclusive`. */
function monthsBetween(start: Date, endInclusive: Date) {
  const [y0, m0] = bsMonthKey(start).split('-').map(Number) as [number, number];
  const last = bsMonthKey(endInclusive);
  const months: { key: string; label: string }[] = [];
  for (let y = y0, m = m0; ;) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    months.push({ key, label: `${BS_MONTH_NAMES[m - 1]} ${y}` });
    if (key === last || months.length > 48) break;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months;
}

export function resolvePeriod(q: PeriodQuery): Period {
  try {
    if (q.fy !== undefined) {
      const fy = fiscalYearBounds(q.fy);
      return {
        start: fy.start,
        end: fy.end,
        label: `FY ${fy.label}`,
        months: fiscalYearMonths(q.fy),
        branchId: q.branchId,
      };
    }
    const start = nepalMidnight(q.from!);
    const end = nepalMidnight(q.to!, 1);
    if (end.getTime() - start.getTime() > MAX_DAYS * DAY) {
      throw new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'PERIOD_TOO_LONG',
        'Choose a period of up to three years',
      );
    }
    return {
      start,
      end,
      label: `${q.from} to ${q.to}`,
      months: monthsBetween(start, new Date(end.getTime() - 1)),
      branchId: q.branchId,
    };
  } catch (err) {
    if (err instanceof RangeError) throw outOfRange();
    throw err;
  }
}

/** `{ gte, lt }` for Prisma date filters. */
export const within = (p: Period) => ({ gte: p.start, lt: p.end });
