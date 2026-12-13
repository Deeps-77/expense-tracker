import { and, eq, isNull } from 'drizzle-orm';

import { db } from '@/db/client';
import { budgets, type Budget } from '@/db/schema';

/** Live-queryable budget lookup for a "YYYY-MM" month. */
export function budgetQuery(monthKey: string) {
  return db
    .select()
    .from(budgets)
    .where(and(eq(budgets.month, monthKey), isNull(budgets.deletedAt)))
    .limit(1);
}

export async function getBudgetForMonth(
  monthKey: string,
): Promise<Budget | null> {
  const [row] = await budgetQuery(monthKey);
  return row ?? null;
}

export async function setBudgetForMonth(
  monthKey: string,
  amountMinor: number,
  currency: string,
): Promise<void> {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new Error('Budget must be a positive amount.');
  }

  const now = Date.now();

  await db
    .insert(budgets)
    .values({
      month: monthKey,
      amountMinor,
      currency,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: budgets.month,
      set: {
        amountMinor,
        currency,
        deletedAt: null,
        updatedAt: now,
      },
    });
}

/** Soft-deletes the budget for a month; spending data is untouched. */
export async function softDeleteBudgetForMonth(
  monthKey: string,
): Promise<void> {
  const now = Date.now();

  await db
    .update(budgets)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(budgets.month, monthKey), isNull(budgets.deletedAt)));
}
