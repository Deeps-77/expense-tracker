/**
 * Pure aggregation helpers for the Insights tab.
 *
 * Rows contain integer minor units, so all totals and averages stay integers.
 * Percentages/shares are derived only at display time.
 */

/** The subset of a transaction row the charts need. */
export interface InsightExpense {
  amountMinor: number;
  currency: string;
  occurredOn: string;
  categoryId: string | null;
  categoryName: string | null;
  categoryEmoji: string | null;
  categoryColor: string | null;
}

export interface CurrencyTotal {
  currency: string;
  amountMinor: number;
}

export interface CategoryBreakdownItem {
  categoryId: string;
  name: string;
  emoji: string;
  color: string;
  amountMinor: number;
  /** Fraction of the currency's total, 0–1. Display-only. */
  share: number;
}

export interface DailySpendPoint {
  dateKey: string;
  day: number;
  amountMinor: number;
}

export interface MonthComparison {
  currentMinor: number;
  previousMinor: number;
  deltaMinor: number;
  /** Relative change vs. the previous month (0.25 = +25%); null without a baseline. */
  changeRatio: number | null;
  direction: 'up' | 'down' | 'flat';
}

export const UNCATEGORIZED_ID = 'uncategorized';
export const UNCATEGORIZED_LABEL = 'Uncategorized';
export const FALLBACK_CATEGORY_EMOJI = '🏷️';
export const FALLBACK_CATEGORY_COLOR = '#64748B';

export function sumMinor(rows: readonly InsightExpense[]): number {
  return rows.reduce((sum, row) => sum + row.amountMinor, 0);
}

/** Totals per currency, sorted by code so chip order is stable. */
export function currencyTotals(
  rows: readonly InsightExpense[],
): CurrencyTotal[] {
  const byCurrency = new Map<string, number>();

  for (const row of rows) {
    byCurrency.set(
      row.currency,
      (byCurrency.get(row.currency) ?? 0) + row.amountMinor,
    );
  }

  return Array.from(byCurrency, ([currency, amountMinor]) => ({
    currency,
    amountMinor,
  })).sort((a, b) => a.currency.localeCompare(b.currency));
}

/** Groups one currency's rows by category, largest spend first. */
export function groupByCategory(
  rows: readonly InsightExpense[],
): CategoryBreakdownItem[] {
  const byCategory = new Map<string, CategoryBreakdownItem>();

  for (const row of rows) {
    const categoryId = row.categoryId ?? UNCATEGORIZED_ID;
    const existing = byCategory.get(categoryId);

    if (existing) {
      existing.amountMinor += row.amountMinor;
    } else {
      byCategory.set(categoryId, {
        categoryId,
        name: row.categoryName ?? UNCATEGORIZED_LABEL,
        emoji: row.categoryEmoji ?? FALLBACK_CATEGORY_EMOJI,
        color: row.categoryColor ?? FALLBACK_CATEGORY_COLOR,
        amountMinor: row.amountMinor,
        share: 0,
      });
    }
  }

  const total = sumMinor(rows);

  return Array.from(byCategory.values())
    .sort((a, b) => b.amountMinor - a.amountMinor)
    .map((item) => ({
      ...item,
      share: total > 0 ? item.amountMinor / total : 0,
    }));
}

/**
 * Daily totals for every day in `monthKey`, including zero-spend days, so the
 * trend chart always spans the entire month.
 */
export function dailyTotals(
  rows: readonly InsightExpense[],
  monthKey: string,
): DailySpendPoint[] {
  const [year, month] = monthKey.split('-').map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();
  const totals = new Array<number>(daysInMonth).fill(0);
  const prefix = `${monthKey}-`;

  for (const row of rows) {
    if (!row.occurredOn.startsWith(prefix)) {
      continue;
    }

    const day = Number(row.occurredOn.slice(8, 10));
    if (day >= 1 && day <= daysInMonth) {
      totals[day - 1] += row.amountMinor;
    }
  }

  return totals.map((amountMinor, index) => ({
    dateKey: `${prefix}${String(index + 1).padStart(2, '0')}`,
    day: index + 1,
    amountMinor,
  }));
}

/**
 * Compares one currency's spend between two months. Rows from either month may
 * contain other currencies; they are ignored so unlike units are never mixed.
 */
export function compareMonths(
  rows: readonly InsightExpense[],
  previousRows: readonly InsightExpense[],
  currency: string,
): MonthComparison {
  const currentMinor = sumMinor(
    rows.filter((row) => row.currency === currency),
  );
  const previousMinor = sumMinor(
    previousRows.filter((row) => row.currency === currency),
  );
  const deltaMinor = currentMinor - previousMinor;

  return {
    currentMinor,
    previousMinor,
    deltaMinor,
    changeRatio: previousMinor > 0 ? deltaMinor / previousMinor : null,
    direction: deltaMinor > 0 ? 'up' : deltaMinor < 0 ? 'down' : 'flat',
  };
}

/** Highest-spend day, or null when there are no days. */
export function highestSpendDay(
  points: readonly DailySpendPoint[],
): DailySpendPoint | null {
  let highest: DailySpendPoint | null = null;

  for (const point of points) {
    if (!highest || point.amountMinor > highest.amountMinor) {
      highest = point;
    }
  }

  return highest;
}
