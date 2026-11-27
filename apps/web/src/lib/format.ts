import { formatBs, isBsSupported } from '@krama/bs-date';
import { formatPaisa } from '@krama/shared';

/**
 * Display helpers. The API stores and returns UTC; everything is shown in Nepal time.
 * Money arrives as integer paisa and is only turned into rupees here, for display.
 */
const TZ = 'Asia/Kathmandu';

const dateFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const dateTimeFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatDate(iso: string | null | undefined): string {
  return iso ? dateFmt.format(new Date(iso)) : '';
}

export function formatDateTime(iso: string | null | undefined): string {
  return iso ? dateTimeFmt.format(new Date(iso)) : '';
}

/** Intake as "Feb 2027". */
export function formatIntake(
  year: number | null | undefined,
  month: number | null | undefined,
): string {
  if (!year) return '';
  if (!month) return String(year);
  return new Intl.DateTimeFormat('en-GB', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

/** Whole days since an ISO timestamp (for "in stage for 12 days"). */
export function daysSince(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
}

/** 'YYYY-MM-DD' for <input type="date">, from an ISO timestamp (date-only fields are stored at UTC midnight). */
export function toDateInput(iso: string | null | undefined): string {
  return iso ? iso.slice(0, 10) : '';
}

/** "2083-08-10" (Bikram Sambat), or "" outside the supported calendar range. */
export function formatBsDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return isBsSupported(d) ? formatBs(d) : '';
}

/** 15000050 -> "NPR 1,50,000.50" */
export function formatMoney(paisa: number | null | undefined): string {
  return formatPaisa(paisa ?? 0, { symbol: true });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Today in Nepal as YYYY-MM-DD (for date inputs). */
export function todayInNepal(now: number): string {
  return new Date(now + (5 * 60 + 45) * 60_000).toISOString().slice(0, 10);
}

/**
 * A date picked in a form (Nepal calendar day) -> the instant to send to the API.
 * Today means "now" (noon would be in the future for anything recorded in the morning, which
 * the API rightly refuses); earlier days mean noon Nepal time, safely inside that day.
 * Call it when submitting, not while rendering.
 */
export function instantForNepalDate(date: string): string {
  return date === todayInNepal(Date.now()) ? new Date().toISOString() : `${date}T12:00:00+05:45`;
}
