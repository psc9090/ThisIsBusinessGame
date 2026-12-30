/**
 * Fixed-point money utilities for THIS IS BUSINESS.
 * Authoritative scale: 1 M USD = 10,000 integer units (0.0001 M USD precision).
 * All arithmetic uses integer / BigInt operations — zero floating-point drift.
 */

export const MONEY_SCALE = 10_000;
export const MONEY_SCALE_BIG = 10_000n;
export const MONEY_UNIT_LABEL = 'M USD';

/**
 * Parse a decimal string (up to `maxDecimals` fractional digits) into scaled integer units.
 * Rejects malformed, non-finite, empty, or over-precision inputs.
 */
export function parseMoneyToUnits(
  raw: string | number,
  options: { allowZero?: boolean; allowNegative?: boolean; maxDecimals?: number } = {}
): { ok: true; units: number } | { ok: false; error: string } {
  const { allowZero = false, allowNegative = false, maxDecimals = 2 } = options;
  const text = String(raw).trim();
  if (!text) return { ok: false, error: 'Amount is required.' };

  const pattern = maxDecimals === 0
    ? /^-?\d+$/
    : new RegExp(`^-?\\d+(?:\\.\\d{1,${maxDecimals}})?$`);

  if (!pattern.test(text)) {
    return {
      ok: false,
      error: `Enter a valid amount with at most ${maxDecimals} decimal place${maxDecimals === 1 ? '' : 's'}.`,
    };
  }

  const isNeg = text.startsWith('-');
  if (isNeg && !allowNegative) {
    return { ok: false, error: 'Amount cannot be negative.' };
  }

  const unsigned = isNeg ? text.slice(1) : text;
  const [intPart, fracPart = ''] = unsigned.split('.');
  const paddedFrac = fracPart.padEnd(4, '0').slice(0, 4);

  const big = BigInt(intPart) * MONEY_SCALE_BIG + BigInt(paddedFrac);
  const signed = isNeg ? -big : big;

  if (signed > BigInt(Number.MAX_SAFE_INTEGER) || signed < BigInt(Number.MIN_SAFE_INTEGER)) {
    return { ok: false, error: 'Amount exceeds supported numeric range.' };
  }

  const units = Number(signed);
  if (units === 0 && !allowZero) {
    return { ok: false, error: 'Amount must be greater than zero.' };
  }
  return { ok: true, units };
}

/**
 * Exact M USD whole integer to scaled units.
 */
export function mUsdToUnits(amountM: number): number {
  return Math.round(amountM * MONEY_SCALE);
}

/**
 * Multiply integer money units by a rational percentage (e.g., 237% => numerator=237, denom=100).
 * Preserves exact value to 4 decimal places (units of 0.0001 M USD).
 * Example: parseMoneyToUnits('12.35') -> 123500; multiplyUnitsByPercent(123500, 237) -> 292695 (29.2695 M USD).
 */
export function multiplyUnitsByPercent(units: number, percentInteger: number): number {
  const num = BigInt(units) * BigInt(percentInteger);
  const result = num / 100n;
  return Number(result);
}

/**
 * Multiply integer money units by a decimal multiplier (e.g., 1.5x, 2.0x) exact to 4 decimals.
 */
export function multiplyUnitsByFactor(units: number, factor: number): number {
  const factorUnits = Math.round(factor * 10_000);
  const res = (BigInt(units) * BigInt(factorUnits)) / 10_000n;
  return Number(res);
}

/**
 * Compute authoritative stock simulator outcome using fixed-point integer math.
 * For PROFIT (+20..+300): profit = investment * pct / 100; return = investment + profit.
 * For LOSS (-20..-100): loss = investment * |pct| / 100; return = investment - loss (>= 0).
 */
export function calculateStockOutcome(
  investmentUnits: number,
  category: 'PROFIT' | 'LOSS',
  percentage: number
): {
  deltaUnits: number; // positive for profit, negative for loss
  returnUnits: number; // always >= 0
  bankNetChangeUnits: number; // investment - return (positive means bank gained)
} {
  if (category === 'PROFIT') {
    const profitUnits = multiplyUnitsByPercent(investmentUnits, percentage);
    const returnUnits = investmentUnits + profitUnits;
    return {
      deltaUnits: profitUnits,
      returnUnits,
      bankNetChangeUnits: investmentUnits - returnUnits,
    };
  } else {
    const absPct = Math.abs(percentage);
    const lossUnits = Math.min(investmentUnits, multiplyUnitsByPercent(investmentUnits, absPct));
    const returnUnits = Math.max(0, investmentUnits - lossUnits);
    return {
      deltaUnits: -lossUnits,
      returnUnits,
      bankNetChangeUnits: investmentUnits - returnUnits,
    };
  }
}

/**
 * Format scaled integer units as exact decimal string (up to 4 decimals, trims trailing zeros past minDecimals).
 */
export function formatUnitsPlain(units: number, minDecimals = 2, maxDecimals = 4): string {
  const isNeg = units < 0;
  const absBig = BigInt(Math.abs(Math.trunc(units)));
  const intPart = absBig / MONEY_SCALE_BIG;
  const fracPart = String(absBig % MONEY_SCALE_BIG).padStart(4, '0');

  let trimmed = fracPart;
  while (trimmed.length > minDecimals && trimmed.endsWith('0')) {
    trimmed = trimmed.slice(0, -1);
  }
  if (trimmed.length > maxDecimals) {
    trimmed = trimmed.slice(0, maxDecimals);
  }

  const formattedInt = intPart.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const sign = isNeg ? '−' : '';
  return trimmed.length > 0 ? `${sign}${formattedInt}.${trimmed}` : `${sign}${formattedInt}`;
}

/**
 * Format scaled integer units with M USD suffix.
 */
export function formatMoney(units: number, options?: { showSign?: boolean; compact?: boolean }): string {
  const { showSign = false, compact = false } = options ?? {};
  const isZero = units === 0;
  const hasSubCent = Math.abs(units) % 100 !== 0;
  const minDec = compact && Math.abs(units) % MONEY_SCALE === 0 ? 0 : 2;
  const plain = formatUnitsPlain(Math.abs(units), minDec, hasSubCent ? 4 : 2);
  const prefix = units < 0 ? '−' : showSign && !isZero ? '+' : '';
  return `${prefix}${plain} ${MONEY_UNIT_LABEL}`;
}

/**
 * Convert units to numeric M USD ONLY for display charts (never for authoritative math).
 */
export function unitsToDisplayNumber(units: number): number {
  return units / MONEY_SCALE;
}
