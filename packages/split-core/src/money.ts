/** Amounts are always integer cents to avoid floating-point drift. */
export type Cents = number;

const AMOUNT_RE = /^-?\d{1,3}(?:[.\s]\d{3})*(?:[.,]\d{1,2})?$|^-?\d+(?:[.,]\d{1,2})?$/;

/**
 * Parses a price as printed on a receipt ("12,50", "12.50", "1.234,56", "-3,00", "8") into cents.
 * Returns null when the text is not a plain amount.
 */
export function parseAmount(raw: string): Cents | null {
  const text = raw.trim().replace(/€|eur$/i, '').trim();
  if (!AMOUNT_RE.test(text)) return null;

  const negative = text.startsWith('-');
  const unsigned = negative ? text.slice(1) : text;

  // The last separator followed by 1-2 digits is the decimal separator; the rest are thousands.
  const decimalMatch = unsigned.match(/[.,](\d{1,2})$/);
  const integerPart = decimalMatch ? unsigned.slice(0, decimalMatch.index) : unsigned;
  const decimals = decimalMatch ? decimalMatch[1].padEnd(2, '0') : '00';
  const integerDigits = integerPart.replace(/[.\s]/g, '');
  if (!/^\d+$/.test(integerDigits)) return null;

  const cents = Number(integerDigits) * 100 + Number(decimals);
  return negative ? -cents : cents;
}

export function formatCents(cents: Cents, currency = 'EUR', locale = 'es-ES'): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(cents / 100);
}

/**
 * Splits `total` into integer parts proportional to `weights`, so that the parts always add up
 * to exactly `total` (largest-remainder method). Ties go to the earliest index.
 */
export function allocate(total: Cents, weights: readonly number[]): Cents[] {
  if (!Number.isInteger(total)) throw new Error(`allocate: total must be integer cents, got ${total}`);
  if (weights.some((w) => w < 0 || !Number.isFinite(w))) throw new Error('allocate: weights must be finite and >= 0');

  const weightSum = weights.reduce((a, b) => a + b, 0);
  if (weights.length === 0) return [];
  if (weightSum === 0) return weights.map(() => 0);

  const sign = total < 0 ? -1 : 1;
  const absTotal = Math.abs(total);
  const exact = weights.map((w) => (absTotal * w) / weightSum);
  const parts = exact.map(Math.floor);
  let remainder = absTotal - parts.reduce((a, b) => a + b, 0);

  const byRemainder = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .filter(({ index }) => weights[index] > 0)
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);

  for (const { index } of byRemainder) {
    if (remainder === 0) break;
    parts[index] += 1;
    remainder -= 1;
  }
  return parts.map((p) => p * sign);
}
