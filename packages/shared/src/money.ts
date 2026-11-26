/**
 * Money is always an integer number of paisa (1 rupee = 100 paisa). Never use floats for money:
 * 0.1 + 0.2 !== 0.3. These helpers convert between what people type and the integer we store,
 * using string arithmetic only.
 */

/** Largest value of a Postgres `integer` column: about NPR 2.14 crore per row. */
export const MAX_PAISA = 2_147_483_647;

const rupeeFormatter = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/**
 * 15000050 -> "1,50,000.50" (Nepali/Indian digit grouping: lakh, crore).
 * Pass `{ symbol: true }` for "NPR 1,50,000.50".
 */
export function formatPaisa(paisa: number, opts: { symbol?: boolean } = {}): string {
  if (!Number.isSafeInteger(paisa)) throw new TypeError('Money must be an integer number of paisa');
  const negative = paisa < 0;
  const abs = Math.abs(paisa);
  const rupees = Math.floor(abs / 100);
  const rest = abs % 100;
  const text = `${rupeeFormatter.format(rupees)}.${String(rest).padStart(2, '0')}`;
  const signed = negative ? `-${text}` : text;
  return opts.symbol ? `NPR ${signed}` : signed;
}

/**
 * What a person typed -> paisa. "1,50,000" -> 15000000, "1500.5" -> 150050, "Rs. 25" -> 2500.
 * Returns null for anything that isn't a non-negative amount with at most 2 decimals.
 */
export function parseRupeesToPaisa(input: string): number | null {
  const cleaned = input
    .trim()
    .replace(/^(npr|rs\.?|रु\.?)\s*/i, '')
    .replace(/[,\s]/g, '');
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const rupees = match[1]!;
  const fraction = (match[2] ?? '').padEnd(2, '0');
  if (rupees.length > 9) return null; // beyond MAX_PAISA anyway
  const paisa = Number(rupees) * 100 + Number(fraction);
  return paisa <= MAX_PAISA ? paisa : null;
}

/** Paisa -> the plain string for an input box: 150050 -> "1500.50", 15000000 -> "150000". */
export function paisaToInput(paisa: number): string {
  const rupees = Math.floor(paisa / 100);
  const rest = paisa % 100;
  return rest ? `${rupees}.${String(rest).padStart(2, '0')}` : String(rupees);
}

export function sumPaisa(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0);
}
