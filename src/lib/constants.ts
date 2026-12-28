export const APP_NAME = 'Expense Tracker';

/** Currencies offered in Settings. All use 2 decimal places (minor units). */
export const CURRENCY_OPTIONS = [
  { code: 'INR', name: 'Indian Rupee', symbol: '₹' },
  { code: 'USD', name: 'US Dollar', symbol: '$' },
  { code: 'EUR', name: 'Euro', symbol: '€' },
  { code: 'GBP', name: 'British Pound', symbol: '£' },
] as const;

export type CurrencyCode = (typeof CURRENCY_OPTIONS)[number]['code'];

/**
 * Fallback until the user picks a currency in Settings. The choice is stored
 * in the `settings` table; transactions keep the currency they were saved in.
 */
export const DEFAULT_CURRENCY: CurrencyCode = 'INR';

export function isCurrencyCode(
  value: string | null | undefined,
): value is CurrencyCode {
  return CURRENCY_OPTIONS.some((option) => option.code === value);
}

/** Minor units (cents/paise) per major unit for 2-decimal currencies. */
export const MINOR_UNITS_PER_UNIT = 100;
