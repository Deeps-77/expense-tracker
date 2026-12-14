import { and, eq, gte, isNull, lt, sql } from 'drizzle-orm';

import { db } from '@/db/client';
import { budgetLimits, budgets, transactions, type BudgetLimit } from '@/db/schema';
import { monthStart, nextMonthStart } from '@/lib/dates';

/** Live-queryable budget limit lookup for a "YYYY-MM" month, optionally scoped. */
export function budgetLimitQuery(monthKey: string, accountId?: string | null, categoryId?: string | null) {
  return db
    .select()
    .from(budgetLimits)
    .where(and(
      eq(budgetLimits.month, monthKey),
      isNull(budgetLimits.deletedAt),
      ...(accountId != null ? [eq(budgetLimits.accountId, accountId)] : []),
      ...(categoryId != null ? [eq(budgetLimits.categoryId, categoryId)] : []),
    ));
}

/** Get a single budget limit row; returns null if none exists. */
export async function getBudgetLimitForMonth(
  monthKey: string,
  accountId?: string | null,
  categoryId?: string | null,
): Promise<BudgetLimit | null> {
  const rows = await budgetLimitQuery(monthKey, accountId, categoryId);
  return rows?.[0] ?? null;
}

/** Set/upsert a budget limit for a month, scoped to an account and/or category. */
export async function setBudgetLimitForMonth(
  monthKey: string,
  amountMinor: number,
  currency: string,
  accountId: string | null = null,
  categoryId: string | null = null,
  rollover = false,
): Promise<void> {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new Error('Budget must be a positive amount.');
  }

  const now = Date.now();
  const scopeKey = `${monthKey}:${accountId ?? 'all'}:${categoryId ?? 'all'}`;

  await db
    .insert(budgetLimits)
    .values({
      id: `bl_${monthKey}${accountId ?? ''}${categoryId ?? ''}`,
      month: monthKey,
      accountId,
      categoryId,
      scopeKey,
      amountMinor,
      currency,
      rollover,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: budgetLimits.scopeKey,
      set: {
        amountMinor,
        currency,
        rollover,
        deletedAt: null,
        updatedAt: now,
      },
    });
}

/** Soft-delete a budget limit row. */
export async function softDeleteBudgetLimit(
  monthKey: string,
  accountId: string | null = null,
  categoryId: string | null = null,
): Promise<void> {
  const now = Date.now();
  await db
    .update(budgetLimits)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(
      eq(budgetLimits.month, monthKey),
      isNull(budgetLimits.deletedAt),
      accountId != null
        ? eq(budgetLimits.accountId, accountId)
        : isNull(budgetLimits.accountId),
      categoryId != null
        ? eq(budgetLimits.categoryId, categoryId)
        : isNull(budgetLimits.categoryId),
    ));
}

/** Monthly expense spend for a given account / category, includes ONLY expense-type transactions. */
export async function getExpenseSpend(monthKey: string, accountId?: string | null, categoryId?: string | null): Promise<number> {
  const rows = await db
    .select({
      totalMinor: sql<number>`SUM(CASE WHEN ${transactions.type} = 'expense' THEN ${transactions.amountMinor} ELSE 0 END)`.mapWith(Number),
    })
    .from(transactions)
    .where(
      and(
        isNull(transactions.deletedAt),
        gte(transactions.occurredOn, monthStart(monthKey)),
        lt(transactions.occurredOn, nextMonthStart(monthKey)),
        ...(accountId != null ? [eq(transactions.accountId, accountId)] : []),
        ...(categoryId != null ? [eq(transactions.categoryId, categoryId)] : []),
      ),
    );
  const [{ totalMinor = 0 }] = rows;
  return totalMinor;
}

/** @deprecated Use budgetLimitQuery / getBudgetLimitForMonth instead. */
export const budgetQuery = budgetLimitQuery;

/** @deprecated Use getBudgetLimitForMonth instead. */
export async function getBudgetForMonth(monthKey: string): Promise<BudgetLimit | null> {
  return getBudgetLimitForMonth(monthKey);
}

/** @deprecated Use setBudgetLimitForMonth instead. */
export async function setBudgetForMonth(
  monthKey: string,
  amountMinor: number,
  currency: string,
): Promise<void> {
  return setBudgetLimitForMonth(monthKey, amountMinor, currency);
}

/** @deprecated Use softDeleteBudgetLimit instead. */
export async function softDeleteBudgetForMonth(monthKey: string): Promise<void> {
  return softDeleteBudgetLimit(monthKey);
}
export async function migrateLegacyBudgets(): Promise<void> {
  const legacyRows = await db
    .select()
    .from(budgets)
    .where(isNull(budgets.deletedAt));

  const now = Date.now();
  for (const row of legacyRows) {
    const scopeKey = `${row.month}:all:all`;
    await db.insert(budgetLimits).values({
      id: `bl_${row.month}`,
      month: row.month,
      accountId: null,
      categoryId: null,
      scopeKey,
      amountMinor: row.amountMinor,
      currency: row.currency,
      rollover: false,
      createdAt: row.createdAt,
      updatedAt: now,
    });
  }
}