import { and, desc, eq, gte, isNull, lt, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';

import { db } from '@/db/client';
import {
  accounts,
  budgetLimits,
  categories,
  transactions,
} from '@/db/schema';
import {
  netWorthByCurrency,
  type AccountBalanceLike,
} from '@/features/accounts/balances';
import { accountBalancesQuery } from '@/features/accounts/repository';
import { goalsQuery } from '@/features/goals/repository';
import { getCurrencySetting } from '@/features/settings/repository';
import { cashflowTrendQuery } from '@/features/transactions/repository';
import {
  currentMonthKey,
  monthStart,
  nextMonthStart,
  shiftMonthKey,
  todayKey,
} from '@/lib/dates';

import type { SpendingSnapshot } from './snapshot';

export interface SnapshotOptions {
  /** Number of recent months to include, ending with the current month. */
  months: number;
  /** Recent individual transactions to include; 0 omits them. */
  recentTransactionsLimit: number;
  /** When false, transaction notes are never included in the snapshot. */
  includeNotes: boolean;
}

/**
 * Loads a compact snapshot of the user's local finances for the chat model.
 * Aggregates are computed in SQL and pure helpers so the model only phrases
 * figures that are already exact. Multiple currencies stay separate.
 */
export async function loadSpendingSnapshot(
  options: SnapshotOptions,
): Promise<SpendingSnapshot> {
  const monthsCount = Math.max(1, Math.floor(options.months));
  const currentMonth = currentMonthKey();
  const monthKeys = Array.from({ length: monthsCount }, (_, index) =>
    shiftMonthKey(currentMonth, -(monthsCount - 1 - index)),
  );
  const firstMonth = monthKeys[0];
  const lastMonth = monthKeys[monthKeys.length - 1];
  const rangeStart = monthStart(firstMonth);
  const rangeEnd = nextMonthStart(lastMonth);

  const defaultCurrency = await getCurrencySetting();

  // Accounts with live balances, archived included so net worth stays whole.
  const accountRows = await accountBalancesQuery({ includeArchived: true });
  const accountBalances: AccountBalanceLike[] = accountRows.map((row) => ({
    currency: row.currency,
    isLiability: row.isLiability,
    balanceMinor: row.balanceMinor,
  }));

  const netWorth = netWorthByCurrency(accountBalances).map((entry) => ({
    currency: entry.currency,
    assetsMinor: entry.assetsMinor,
    liabilitiesMinor: entry.liabilitiesMinor,
    netMinor: entry.netMinor,
  }));

  // Monthly income/expense totals across the requested range.
  const cashflowRows = await cashflowTrendQuery(monthKeys);

  // Monthly expense totals per category and currency.
  const categoryRows = await db
    .select({
      monthKey: sql<string>`substr(${transactions.occurredOn}, 1, 7)`.as(
        'month_key',
      ),
      currency: transactions.currency,
      categoryName: categories.name,
      totalMinor: sql<number>`SUM(${transactions.amountMinor})`.mapWith(
        Number,
      ),
    })
    .from(transactions)
    .leftJoin(categories, eq(transactions.categoryId, categories.id))
    .where(
      and(
        isNull(transactions.deletedAt),
        eq(transactions.type, 'expense'),
        gte(transactions.occurredOn, rangeStart),
        lt(transactions.occurredOn, rangeEnd),
      ),
    )
    .groupBy(
      sql`substr(${transactions.occurredOn}, 1, 7)`,
      transactions.currency,
      transactions.categoryId,
      categories.name,
    );

  const months = monthKeys.map((monthKey) => {
    const currencySet = new Set<string>();
    for (const row of cashflowRows) {
      if (row.monthKey === monthKey) currencySet.add(row.currency);
    }
    for (const row of categoryRows) {
      if (row.monthKey === monthKey) currencySet.add(row.currency);
    }

    const currencies = Array.from(currencySet)
      .sort((a, b) => a.localeCompare(b))
      .map((currency) => {
        let incomeMinor = 0;
        let expenseMinor = 0;
        for (const row of cashflowRows) {
          if (row.monthKey !== monthKey || row.currency !== currency) continue;
          if (row.type === 'income') incomeMinor += row.totalMinor;
          else if (row.type === 'expense') expenseMinor += row.totalMinor;
        }

        const categorySpend = categoryRows
          .filter(
            (row) => row.monthKey === monthKey && row.currency === currency,
          )
          .map((row) => ({
            categoryName: row.categoryName ?? 'Uncategorized',
            amountMinor: row.totalMinor,
          }))
          .sort((a, b) => b.amountMinor - a.amountMinor);

        return {
          currency,
          incomeMinor,
          expenseMinor,
          categories: categorySpend,
        };
      });

    return { monthKey, currencies };
  });

  // Current-month budget limits joined with their scope names.
  const budgetRows = await db
    .select({
      month: budgetLimits.month,
      accountId: budgetLimits.accountId,
      accountName: accounts.name,
      categoryId: budgetLimits.categoryId,
      categoryName: categories.name,
      currency: budgetLimits.currency,
      amountMinor: budgetLimits.amountMinor,
      rollover: budgetLimits.rollover,
    })
    .from(budgetLimits)
    .leftJoin(accounts, eq(budgetLimits.accountId, accounts.id))
    .leftJoin(categories, eq(budgetLimits.categoryId, categories.id))
    .where(
      and(
        eq(budgetLimits.month, currentMonth),
        isNull(budgetLimits.deletedAt),
      ),
    );

  // Expenses for the current month split by account/category/currency so each
  // budget's spent amount matches its scope.
  const currentMonthExpenseRows = await db
    .select({
      accountId: transactions.accountId,
      categoryId: transactions.categoryId,
      currency: transactions.currency,
      totalMinor: sql<number>`SUM(${transactions.amountMinor})`.mapWith(
        Number,
      ),
    })
    .from(transactions)
    .where(
      and(
        isNull(transactions.deletedAt),
        eq(transactions.type, 'expense'),
        gte(transactions.occurredOn, monthStart(currentMonth)),
        lt(transactions.occurredOn, nextMonthStart(currentMonth)),
      ),
    )
    .groupBy(
      transactions.accountId,
      transactions.categoryId,
      transactions.currency,
    );

  const budgets = budgetRows.map((row) => {
    const spentMinor = currentMonthExpenseRows.reduce((sum, expense) => {
      if (expense.currency !== row.currency) return sum;
      if (row.accountId != null && expense.accountId !== row.accountId) {
        return sum;
      }
      if (row.categoryId != null && expense.categoryId !== row.categoryId) {
        return sum;
      }
      return sum + expense.totalMinor;
    }, 0);

    return {
      month: row.month,
      accountName: row.accountName ?? null,
      categoryName: row.categoryName ?? null,
      currency: row.currency,
      limitMinor: row.amountMinor,
      spentMinor,
      rollover: row.rollover,
    };
  });

  const goalRows = await goalsQuery();
  const goals = goalRows
    .filter((goal) => goal.status !== 'archived')
    .map((goal) => ({
      name: goal.name,
      currency: goal.currency,
      targetMinor: goal.targetMinor,
      savedMinor: goal.savedMinor,
      targetDate: goal.targetDate,
      isEmergency: goal.isEmergency,
      status: goal.status,
    }));

  let recentTransactions: SpendingSnapshot['recentTransactions'] = [];
  const recentLimit = Math.max(0, Math.floor(options.recentTransactionsLimit));
  if (recentLimit > 0) {
    const destinationAccounts = alias(accounts, 'destination_accounts');
    const recentRows = await db
      .select({
        occurredOn: transactions.occurredOn,
        type: transactions.type,
        amountMinor: transactions.amountMinor,
        currency: transactions.currency,
        categoryName: categories.name,
        accountName: accounts.name,
        transferAccountName: destinationAccounts.name,
        note: transactions.note,
      })
      .from(transactions)
      .leftJoin(categories, eq(transactions.categoryId, categories.id))
      .leftJoin(accounts, eq(transactions.accountId, accounts.id))
      .leftJoin(
        destinationAccounts,
        eq(transactions.transferAccountId, destinationAccounts.id),
      )
      .where(isNull(transactions.deletedAt))
      .orderBy(desc(transactions.occurredOn), desc(transactions.createdAt))
      .limit(recentLimit);

    recentTransactions = recentRows.map((row) => ({
      occurredOn: row.occurredOn,
      type: row.type,
      amountMinor: row.amountMinor,
      currency: row.currency,
      categoryName: row.categoryName ?? null,
      accountName: row.accountName ?? null,
      transferAccountName:
        row.type === 'transfer' ? (row.transferAccountName ?? null) : null,
      note: options.includeNotes ? (row.note ?? null) : null,
    }));
  }

  return {
    today: todayKey(),
    generatedAt: new Date().toISOString(),
    defaultCurrency,
    accounts: accountRows.map((row) => ({
      name: row.name,
      type: row.type,
      currency: row.currency,
      isLiability: row.isLiability,
      archived: row.archived,
      balanceMinor: row.balanceMinor,
    })),
    netWorth,
    months,
    budgets,
    goals,
    recentTransactions,
  };
}
