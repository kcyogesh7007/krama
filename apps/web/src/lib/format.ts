/**
 * Display helpers. The API stores and returns UTC; everything is shown in Nepal time.
 * Bikram Sambat display arrives with the agreements/receipts work in Phase 3.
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
