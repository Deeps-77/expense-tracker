/**
 * Pure budget-progress math. Amounts are integer minor units; the ratio is
 * display-only and never persisted.
 */

export type BudgetStatus = 'safe' | 'warning' | 'over';

/** The bar turns amber once 80% of the budget is used. */
export const BUDGET_WARNING_THRESHOLD = 0.8;

export interface BudgetProgress {
  spentMinor: number;
  budgetMinor: number;
  /** Budget minus spend. Negative when over budget. */
  remainingMinor: number;
  /** Spend divided by budget; can exceed 1. */
  ratio: number;
  /** Ratio clamped to 0–1 for progress-bar width. */
  barRatio: number;
  status: BudgetStatus;
}

export function computeBudgetProgress(
  spentMinor: number,
  budgetMinor: number,
): BudgetProgress {
  // Defensive: saved budgets are validated as positive, but a corrupt or
  // imported value should not divide by zero or produce a negative bar.
  const safeBudgetMinor = budgetMinor > 0 ? budgetMinor : 0;
  const safeSpentMinor = Math.max(spentMinor, 0);
  const ratio =
    safeBudgetMinor > 0 ? safeSpentMinor / safeBudgetMinor : 0;

  return {
    spentMinor: safeSpentMinor,
    budgetMinor: safeBudgetMinor,
    remainingMinor: safeBudgetMinor - safeSpentMinor,
    ratio,
    barRatio: Math.min(Math.max(ratio, 0), 1),
    status:
      ratio > 1
        ? 'over'
        : ratio >= BUDGET_WARNING_THRESHOLD
          ? 'warning'
          : 'safe',
  };
}
