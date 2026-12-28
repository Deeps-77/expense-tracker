import { MINOR_UNITS_PER_UNIT } from './constants';

/**
 * Largest accepted amount: 999,999,999.99 in minor units.
 * Keeps values well inside Number.MAX_SAFE_INTEGER.
 */
const MAX_AMOUNT_MINOR = 99_999_999_999;

export type AmountParseError = 'empty' | 'invalid' | 'zero' | 'too_large';

export type ParseAmountResult =
  | { ok: true; amountMinor: number }
  | { ok: false; error: AmountParseError };

/** User-facing messages for every parse failure, shared by all amount forms. */
export const AMOUNT_ERROR_MESSAGES: Record<AmountParseError, string> = {
  empty: 'Enter an amount first.',
  invalid: 'Use a number like 12.50.',
  zero: 'Amount must be greater than zero.',
  too_large: 'That amount is too large.',
};

/**
 * Parses user input into integer minor units (cents).
 *
 * Accepts "12.34" and "12,34" (decimal dot or comma) and ".5" shorthand.
 * Grouping separators ("1,234.56") are intentionally not supported — the
 * numeric keyboard does not produce them.
 *
 * `options.allowZero` is for fields where zero is meaningful, such as an
 * account opening balance.
 */
export function parseAmountToMinor(
  rawInput: string,
  options: { allowZero?: boolean } = {},
): ParseAmountResult {
  let input = rawInput.trim().replace(/\s+/g, '');
  if (!input) {
    return { ok: false, error: 'empty' };
  }

  input = input.replace(',', '.');
  if (input.startsWith('.')) {
    input = `0${input}`;
  }

  if (!/^\d+(\.\d{1,2})?$/.test(input)) {
    return { ok: false, error: 'invalid' };
  }

  const [whole, fraction = ''] = input.split('.');
  const amountMinor =
    Number(whole) * MINOR_UNITS_PER_UNIT + Number(fraction.padEnd(2, '0'));

  if (!Number.isSafeInteger(amountMinor)) {
    return { ok: false, error: 'invalid' };
  }
  if (amountMinor === 0 && !options.allowZero) {
    return { ok: false, error: 'zero' };
  }
  if (amountMinor > MAX_AMOUNT_MINOR) {
    return { ok: false, error: 'too_large' };
  }

  return { ok: true, amountMinor };
}

/**
 * Formats integer minor units for display. Division by 100 is display-only;
 * all storage and arithmetic stays in integers.
 */
export function formatMoneyMinor(
  amountMinor: number,
  currency: string,
  locale?: string,
): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(amountMinor / MINOR_UNITS_PER_UNIT);
}

/**
 * Formats a signed amount for activity rows, always showing the sign for
 * non-zero values (e.g. "+$12.50" / "-$12.50").
 */
export function formatSignedMoneyMinor(
  amountMinor: number,
  currency: string,
  locale?: string,
): string {
  const formatted = formatMoneyMinor(Math.abs(amountMinor), currency, locale);
  if (amountMinor > 0) {
    return `+${formatted}`;
  }
  if (amountMinor < 0) {
    return `-${formatted}`;
  }
  return formatted;
}

/**
 * Formats integer minor units for an editable amount field (no currency
 * symbol or grouping), e.g. 1234 → "12.34". Round-trips through
 * `parseAmountToMinor`.
 */
export function formatAmountInput(amountMinor: number): string {
  return (amountMinor / MINOR_UNITS_PER_UNIT).toFixed(2);
}
