export const APP_NAME = 'Expense Tracker';

/**
 * Single default currency for v1. Settings will make this configurable in a
 * later milestone; transactions already store their own currency code.
 */
export const DEFAULT_CURRENCY = 'USD';

/** Minor units (cents) per major unit for 2-decimal currencies. */
export const MINOR_UNITS_PER_UNIT = 100;
