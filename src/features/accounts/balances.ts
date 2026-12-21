/**
 * Net-worth math shared by the accounts list and the home overview.
 * Balances are signed minor units: liabilities (cards, loans) are negative.
 */

export interface AccountBalanceLike {
  currency: string;
  isLiability: boolean;
  balanceMinor: number;
}

export interface CurrencyNetWorth {
  currency: string;
  /** Sum of asset-account balances. */
  assetsMinor: number;
  /** Amount owed, as a positive number (credit balances make it negative). */
  liabilitiesMinor: number;
  /** Assets minus liabilities. */
  netMinor: number;
  accountCount: number;
}

/**
 * Groups balances by currency. Accounts do not convert between currencies, so
 * totals are never mixed; the caller shows one card per currency when the user
 * holds more than one.
 */
export function netWorthByCurrency(
  accounts: readonly AccountBalanceLike[],
): CurrencyNetWorth[] {
  const byCurrency = new Map<string, CurrencyNetWorth>();

  for (const account of accounts) {
    const entry = byCurrency.get(account.currency) ?? {
      currency: account.currency,
      assetsMinor: 0,
      liabilitiesMinor: 0,
      netMinor: 0,
      accountCount: 0,
    };

    if (account.isLiability) {
      entry.liabilitiesMinor -= account.balanceMinor;
    } else {
      entry.assetsMinor += account.balanceMinor;
    }
    entry.netMinor += account.balanceMinor;
    entry.accountCount += 1;
    byCurrency.set(account.currency, entry);
  }

  return Array.from(byCurrency.values()).sort((a, b) =>
    a.currency.localeCompare(b.currency),
  );
}

/** Total net worth for a single currency, or zero when it has no accounts. */
export function netWorthForCurrency(
  totals: readonly CurrencyNetWorth[],
  currency: string,
): number {
  return totals.find((total) => total.currency === currency)?.netMinor ?? 0;
}

export interface TrendAccountLike {
  id: string;
  currency: string;
  openingBalanceMinor: number;
  openingBalanceDate?: string | null;
}

export interface TrendTransactionLike {
  accountId: string;
  transferAccountId: string | null;
  type: string;
  amountMinor: number;
  occurredOn: string;
}

export interface NetWorthPoint {
  monthKey: string;
  currency: string;
  netMinor: number;
}

/**
 * Net worth at the end of each requested month, per currency.
 *
 * Starts from opening balances and folds in transactions month by month, so a
 * point for month M includes every transaction dated on or before the end of
 * M. A transfer is a single row: it subtracts from the source account and
 * adds to the destination. Month keys must be ascending `YYYY-MM` strings.
 */
export function netWorthTrend(
  accounts: readonly TrendAccountLike[],
  transactions: readonly TrendTransactionLike[],
  monthKeys: readonly string[],
): NetWorthPoint[] {
  const balanceByAccount = new Map<string, number>();
  for (const account of accounts) {
    balanceByAccount.set(account.id, account.openingBalanceMinor);
  }

  const sorted = [...transactions].sort((a, b) =>
    a.occurredOn.localeCompare(b.occurredOn),
  );

  const points: NetWorthPoint[] = [];
  let cursor = 0;
  for (const monthKey of monthKeys) {
    while (
      cursor < sorted.length &&
      sorted[cursor].occurredOn.slice(0, 7) <= monthKey
    ) {
      const tx = sorted[cursor];
      cursor += 1;
      const adds =
        tx.type === 'income' || tx.type === 'adjustment';
      if (balanceByAccount.has(tx.accountId)) {
        const current = balanceByAccount.get(tx.accountId) ?? 0;
        balanceByAccount.set(
          tx.accountId,
          adds ? current + tx.amountMinor : current - tx.amountMinor,
        );
      }
      if (tx.type === 'transfer' && tx.transferAccountId) {
        if (balanceByAccount.has(tx.transferAccountId)) {
          const current = balanceByAccount.get(tx.transferAccountId) ?? 0;
          balanceByAccount.set(
            tx.transferAccountId,
            current + tx.amountMinor,
          );
        }
      }
    }

    const byCurrency = new Map<string, number>();
    for (const account of accounts) {
      const openingMonth = account.openingBalanceDate?.slice(0, 7) ?? null;
      const beforeOpening = openingMonth != null && monthKey < openingMonth;
      const accountBalance = beforeOpening
        ? (balanceByAccount.get(account.id) ?? 0) - account.openingBalanceMinor
        : (balanceByAccount.get(account.id) ?? 0);
      byCurrency.set(
        account.currency,
        (byCurrency.get(account.currency) ?? 0) + accountBalance,
      );
    }
    for (const [currency, netMinor] of byCurrency) {
      points.push({ monthKey, currency, netMinor });
    }
  }

  return points;
}

export interface AccountSummaryInput extends TrendAccountLike {
  name: string;
  icon: string;
  isLiability: boolean;
  archived: boolean;
}

export interface AccountMonthlySummary {
  accountId: string;
  name: string;
  icon: string;
  currency: string;
  isLiability: boolean;
  archived: boolean;
  incomeMinor: number;
  expenseMinor: number;
  balanceMinor: number;
}

export interface MonthlyOpeningBalanceLike {
  accountId: string;
  month: string;
  amountMinor: number;
}

/**
 * Computes monthly income, expenses, and end-of-month balance independently
 * for each account (no cross-account or currency aggregation).
 */
export function accountMonthlySummaries(
  accounts: readonly AccountSummaryInput[],
  transactions: readonly TrendTransactionLike[],
  monthKey: string,
  openingBalances: readonly MonthlyOpeningBalanceLike[] = [],
): AccountMonthlySummary[] {
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const anchorByAccount = new Map<
    string,
    { month: string; amountMinor: number } | null
  >();
  const hasAnyMonthlyEntry = new Set<string>();

  for (const entry of openingBalances) {
    hasAnyMonthlyEntry.add(entry.accountId);
    if (entry.month > monthKey) {
      continue;
    }
    const existing = anchorByAccount.get(entry.accountId);
    if (!existing || entry.month > existing.month) {
      anchorByAccount.set(entry.accountId, {
        month: entry.month,
        amountMinor: entry.amountMinor,
      });
    }
  }

  const stateById = new Map<
    string,
    { incomeMinor: number; expenseMinor: number; balanceMinor: number }
  >();

  for (const account of accounts) {
    const anchor = anchorByAccount.get(account.id);
    let initialBalance = 0;
    if (anchor) {
      initialBalance = anchor.amountMinor;
    } else if (!hasAnyMonthlyEntry.has(account.id)) {
      const openingMonth = account.openingBalanceDate?.slice(0, 7) ?? null;
      const includeOpening = openingMonth == null || monthKey >= openingMonth;
      initialBalance = includeOpening ? account.openingBalanceMinor : 0;
    }
    stateById.set(account.id, {
      incomeMinor: 0,
      expenseMinor: 0,
      balanceMinor: initialBalance,
    });
  }

  const countsForAccountBalance = (
    account: AccountSummaryInput,
    txOccurredOn: string,
    txMonth: string,
  ): boolean => {
    const anchor = anchorByAccount.get(account.id);
    if (anchor) {
      return txMonth >= anchor.month;
    }
    if (hasAnyMonthlyEntry.has(account.id)) {
      return true;
    }
    const openingDate = account.openingBalanceDate;
    return (
      openingDate == null ||
      monthKey < openingDate.slice(0, 7) ||
      txOccurredOn >= openingDate
    );
  };

  for (const tx of transactions) {
    const txMonth = tx.occurredOn.slice(0, 7);
    if (txMonth > monthKey) {
      continue;
    }

    const sourceAccount = accountById.get(tx.accountId);
    const source = stateById.get(tx.accountId);
    if (source && sourceAccount) {
      if (countsForAccountBalance(sourceAccount, tx.occurredOn, txMonth)) {
        const adds = tx.type === 'income' || tx.type === 'adjustment';
        source.balanceMinor += adds ? tx.amountMinor : -tx.amountMinor;
      }
      if (txMonth === monthKey) {
        if (tx.type === 'income') {
          source.incomeMinor += tx.amountMinor;
        } else if (tx.type === 'expense') {
          source.expenseMinor += tx.amountMinor;
        }
      }
    }

    if (tx.type === 'transfer' && tx.transferAccountId) {
      const destAccount = accountById.get(tx.transferAccountId);
      const dest = stateById.get(tx.transferAccountId);
      if (dest && destAccount) {
        if (countsForAccountBalance(destAccount, tx.occurredOn, txMonth)) {
          dest.balanceMinor += tx.amountMinor;
        }
      }
    }
  }

  return accounts.map((account) => {
    const state = stateById.get(account.id) ?? {
      incomeMinor: 0,
      expenseMinor: 0,
      balanceMinor: account.openingBalanceMinor,
    };
    return {
      accountId: account.id,
      name: account.name,
      icon: account.icon,
      currency: account.currency,
      isLiability: account.isLiability,
      archived: account.archived,
      ...state,
    };
  });
}
