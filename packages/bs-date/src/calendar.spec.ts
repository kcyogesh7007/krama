import {
  adToBs,
  bsFiscalYear,
  bsMonthKey,
  fiscalYearBounds,
  fiscalYearMonths,
  supportedFiscalYears,
  bsToAd,
  daysInBsMonth,
  FIRST_BS_YEAR,
  formatBs,
  formatBsLong,
  isBsSupported,
  LAST_BS_YEAR,
  nepalCalendarDate,
  toBs,
} from './index.js';

/** Nepali New Year (1 Baisakh) for every year in the table. Public, widely reported dates. */
const NEW_YEARS: [number, string][] = [
  [2070, '2013-04-14'],
  [2071, '2014-04-14'],
  [2072, '2015-04-14'],
  [2073, '2016-04-13'],
  [2074, '2017-04-14'],
  [2075, '2018-04-14'],
  [2076, '2019-04-14'],
  [2077, '2020-04-13'],
  [2078, '2021-04-14'],
  [2079, '2022-04-14'],
  [2080, '2023-04-14'],
  [2081, '2024-04-13'],
  [2082, '2025-04-14'],
  [2083, '2026-04-14'],
];

/** Start of Nepal's fiscal year (1 Shrawan). */
const FISCAL_YEAR_STARTS: [number, string][] = [
  [2080, '2023-07-17'],
  [2081, '2024-07-16'],
  [2082, '2025-07-17'],
];

const ad = (iso: string) => {
  const [year, month, day] = iso.split('-').map(Number) as [number, number, number];
  return { year, month, day };
};

describe('BS <-> AD conversion', () => {
  it.each(NEW_YEARS)('1 Baisakh %i is %s', (year, iso) => {
    expect(adToBs(ad(iso))).toEqual({ year, month: 1, day: 1 });
    expect(bsToAd({ year, month: 1, day: 1 })).toEqual(ad(iso));
  });

  it.each(FISCAL_YEAR_STARTS)('1 Shrawan %i is %s', (year, iso) => {
    expect(adToBs(ad(iso))).toEqual({ year, month: 4, day: 1 });
  });

  it('round-trips every day in the table, with no gaps', () => {
    let previous = -1;
    for (let year = FIRST_BS_YEAR; year <= LAST_BS_YEAR; year++) {
      for (let month = 1; month <= 12; month++) {
        for (let day = 1; day <= daysInBsMonth(year, month); day++) {
          const back = bsToAd({ year, month, day });
          expect(adToBs(back)).toEqual({ year, month, day });
          const t = Date.UTC(back.year, back.month - 1, back.day);
          if (previous >= 0) expect(t - previous).toBe(86_400_000); // consecutive days
          previous = t;
        }
      }
    }
  });

  it('every year has 365 or 366 days', () => {
    for (let year = FIRST_BS_YEAR; year <= LAST_BS_YEAR; year++) {
      let total = 0;
      for (let m = 1; m <= 12; m++) total += daysInBsMonth(year, m);
      expect([365, 366]).toContain(total);
    }
  });

  it('rejects dates outside the table and invalid days', () => {
    expect(() => adToBs(ad('2000-01-01'))).toThrow(RangeError);
    expect(() => bsToAd({ year: LAST_BS_YEAR + 1, month: 1, day: 1 })).toThrow(RangeError);
    expect(() => bsToAd({ year: 2083, month: 1, day: 40 })).toThrow(RangeError);
    expect(isBsSupported(new Date('1990-01-01T00:00:00Z'))).toBe(false);
  });

  it('covers at least the next 12 months (extend calendar-data.ts if this fails)', () => {
    const aYearFromNow = new Date(Date.now() + 366 * 86_400_000);
    expect(isBsSupported(aYearFromNow)).toBe(true);
  });
});

describe('Nepal time', () => {
  it('uses the date in Nepal (UTC+05:45), not UTC', () => {
    // 18:15 UTC on 13 April 2026 is already 00:00 on 14 April in Kathmandu: New Year 2083.
    expect(nepalCalendarDate(new Date('2026-04-13T18:15:00Z'))).toEqual(ad('2026-04-14'));
    expect(toBs(new Date('2026-04-13T18:15:00Z'))).toEqual({ year: 2083, month: 1, day: 1 });
    expect(toBs(new Date('2026-04-13T18:14:59Z'))).toEqual({ year: 2082, month: 12, day: 30 });
  });
});

describe('formatting', () => {
  const newYear = new Date('2026-04-14T06:00:00Z');

  it('formats short and long', () => {
    expect(formatBs(newYear)).toBe('2083-01-01');
    expect(formatBsLong(newYear)).toBe('1 Baisakh 2083');
  });

  it('works out the fiscal year from 1 Shrawan', () => {
    expect(bsFiscalYear(newYear)).toEqual({ startYear: 2082, label: '2082/83' });
    expect(bsFiscalYear(new Date('2025-07-17T06:00:00Z'))).toEqual({
      startYear: 2082,
      label: '2082/83',
    });
    expect(bsFiscalYear(new Date('2025-07-16T06:00:00Z'))).toEqual({
      startYear: 2081,
      label: '2081/82',
    });
  });
});

describe('fiscal years', () => {
  it('runs from 1 Shrawan to 1 Shrawan, in Nepal time', () => {
    const fy = fiscalYearBounds(2081);
    // 1 Shrawan 2081 = 16 July 2024; 00:00 in Kathmandu is 18:15 UTC the day before.
    expect(fy.start.toISOString()).toBe('2024-07-15T18:15:00.000Z');
    expect(fy.end.toISOString()).toBe('2025-07-16T18:15:00.000Z');
    expect(fy.label).toBe('2081/82');
  });

  it('lists the 12 months from Shrawan to Asar', () => {
    const months = fiscalYearMonths(2083);
    expect(months).toHaveLength(12);
    expect(months[0]).toEqual({ key: '2083-04', label: 'Shrawan 2083' });
    expect(months[11]).toEqual({ key: '2084-03', label: 'Asar 2084' });
    expect(bsMonthKey(new Date('2026-11-26T06:00:00Z'))).toMatch(/^2083-0[78]$/);
  });

  it('only offers years the table fully covers', () => {
    const years = supportedFiscalYears();
    expect(years[0]).toBe(LAST_BS_YEAR - 1);
    for (const y of years) expect(() => fiscalYearBounds(y)).not.toThrow();
    expect(() => fiscalYearBounds(LAST_BS_YEAR)).toThrow(RangeError);
  });
});
