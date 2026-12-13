import { and, eq, isNull } from 'drizzle-orm';

import { db } from '@/db/client';
import { budgets, type Budget } from '@/db/schema';

export async function getBudgetForMonth(
  monthKey: string,
): Promise<Budget | null> {
  const [row] = await db
    .select()
    .from(budgets)
    .where(and(eq(budgets.month, monthKey), isNull(budgets.deletedAt)))
    .limit(1);

  return row ?? null;
}

export async function setBudgetForMonth(
  monthKey: string,
  amountMinor: number,
  currency: string,
): Promise<void> {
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
