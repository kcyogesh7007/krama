import { formatPaisa, MAX_PAISA, paisaToInput, parseRupeesToPaisa } from './money.js';
import { createPaymentSchema, feeItemSchema } from './schemas/compliance.js';

describe('formatPaisa', () => {
  it.each([
    [0, '0.00'],
    [5, '0.05'],
    [150050, '1,500.50'],
    [15000000, '1,50,000.00'],
    [1234567890, '1,23,45,678.90'],
    [-2500, '-25.00'],
  ])('%i paisa -> %s', (paisa, text) => {
    expect(formatPaisa(paisa)).toBe(text);
  });

  it('adds the currency on request', () => {
    expect(formatPaisa(2500, { symbol: true })).toBe('NPR 25.00');
  });

  it('refuses fractional paisa', () => {
    expect(() => formatPaisa(10.5)).toThrow(TypeError);
  });
});

describe('parseRupeesToPaisa', () => {
  it.each([
    ['1,50,000', 15000000],
    ['150000', 15000000],
    ['1500.5', 150050],
    ['1500.50', 150050],
    ['0.10', 10],
    ['  Rs. 25 ', 2500],
    ['NPR 1,000', 100000],
    ['रु 100', 10000],
  ])('%s -> %i', (input, paisa) => {
    expect(parseRupeesToPaisa(input)).toBe(paisa);
  });

  it('never uses float arithmetic (0.1 + 0.2 style errors)', () => {
    // 1.15 * 100 === 114.99999999999999 in floating point.
    expect(parseRupeesToPaisa('1.15')).toBe(115);
    expect(parseRupeesToPaisa('4.35')).toBe(435);
    expect(parseRupeesToPaisa('19999999.99')).toBe(1999999999);
  });

  it.each(['', 'abc', '-5', '1.234', '1e5', '12.', '.5', '1,00,00,000,000'])(
    'rejects %p',
    (input) => {
      expect(parseRupeesToPaisa(input)).toBeNull();
    },
  );

  it('rejects amounts above the column limit', () => {
    expect(parseRupeesToPaisa(String(Math.floor(MAX_PAISA / 100) + 1))).toBeNull();
  });

  it('round-trips with paisaToInput', () => {
    for (const p of [0, 1, 99, 100, 150050, 15000000]) {
      expect(parseRupeesToPaisa(paisaToInput(p))).toBe(p);
    }
  });
});

describe('money in schemas', () => {
  const payment = {
    method: 'ESEWA',
    referenceNumber: '0012ABC',
    receivedAt: '2026-11-20T10:00:00+05:45',
  };

  it('accepts whole paisa', () => {
    expect(createPaymentSchema.safeParse({ ...payment, amountPaisa: 150050 }).success).toBe(true);
  });

  it.each([1500.5, 0, -100, MAX_PAISA + 1, '150050'])('rejects amount %p', (amountPaisa) => {
    expect(createPaymentSchema.safeParse({ ...payment, amountPaisa }).success).toBe(false);
  });

  it('requires a reference and has no cash method', () => {
    expect(
      createPaymentSchema.safeParse({ ...payment, amountPaisa: 100, referenceNumber: '' }).success,
    ).toBe(false);
    expect(
      createPaymentSchema.safeParse({ ...payment, amountPaisa: 100, method: 'CASH' }).success,
    ).toBe(false);
  });

  it('allows zero-value fee lines but not fractions', () => {
    expect(feeItemSchema.safeParse({ label: 'Waived', amountPaisa: 0 }).success).toBe(true);
    expect(feeItemSchema.safeParse({ label: 'Fee', amountPaisa: 0.5 }).success).toBe(false);
  });
});
