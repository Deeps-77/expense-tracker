/**
 * Date helpers for calendar dates.
 *
 * Expense dates are stored as local calendar strings ("YYYY-MM-DD"), not
 * timestamps, so a purchase on the 1st never shifts to the previous month
 * because of a timezone conversion. Always construct local dates with
 * `new Date(year, month - 1, day)` when parsing these keys.
 */

export function toDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function todayKey(): string {
  return toDateKey(new Date());
}

export function monthKeyOf(date: Date): string {
  return toDateKey(date).slice(0, 7);
}

export function currentMonthKey(): string {
  return monthKeyOf(new Date());
}

/** True when `value` is a valid "YYYY-MM" month key. */
export function isMonthKey(value: string | null | undefined): value is string {
  return value != null && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function monthStart(monthKey: string): string {
  return `${monthKey}-01`;
}

/** First day of the month after `monthKey`, as a "YYYY-MM-DD" string. */
export function nextMonthStart(monthKey: string): string {
  const [year, month] = monthKey.split('-').map(Number);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`;
}

/** Shifts a "YYYY-MM" month key by `delta` months (e.g. -1 or +1). */
export function shiftMonthKey(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split('-').map(Number);
  return monthKeyOf(new Date(year, month - 1 + delta, 1));
}

/** Converts a "YYYY-MM-DD" key into a local Date at midnight (no UTC shift). */
export function dateKeyToDate(dateKey: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function formatMonthLabel(monthKey: string, locale?: string): string {
  return dateKeyToDate(`${monthKey}-01`).toLocaleDateString(locale, {
    month: 'long',
    year: 'numeric',
  });
}

export function formatDayLabel(dateKey: string, locale?: string): string {
  return dateKeyToDate(dateKey).toLocaleDateString(locale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}
