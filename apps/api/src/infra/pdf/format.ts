import { formatBsLong, isBsSupported } from '@krama/bs-date';

const adFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kathmandu',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

/** "26 November 2026", in Nepal time. */
export function adLong(date: Date): string {
  return adFormatter.format(date);
}

/** "10 Mangsir 2083", or "" if the date is outside the BS table (never fail a document over it). */
export function bsLong(date: Date): string {
  return isBsSupported(date) ? formatBsLong(date) : '';
}

/** "26 November 2026 (10 Mangsir 2083 BS)" */
export function adAndBs(date: Date): string {
  const bs = bsLong(date);
  return bs ? `${adLong(date)} (${bs} BS)` : adLong(date);
}
