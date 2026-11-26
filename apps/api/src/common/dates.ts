/** 'YYYY-MM-DD' (date-only fields) -> Date at UTC midnight; passes through null/undefined. */
export function dateOnly(value: string | null | undefined): Date | null | undefined {
  if (value === undefined || value === null) return value;
  return new Date(`${value}T00:00:00.000Z`);
}
