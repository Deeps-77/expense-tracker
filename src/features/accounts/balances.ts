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

/**
 * An explicit balance point for an account, keyed by the calendar month it
 * applies to (`YYYY-MM`). Its amount is the balance at the start of that
 * month; transactions dated in that month onwards are folded in on top.
 *
 * Accounts normally have one of these for their one-time opening balance.
 * Additional entries are optional corrections (for example, a closing balance
 * imported from a bank statement) and rebase later months automatically.
 */
export interface MonthlyOpeningBalanceLike {
  accountId: string;
  month: string;
  amountMinor: number;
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
 * Latest active opening/correction anchor at or before `monthKey` for each
 * account. Anchors in future months are ignored so a future correction never
 * blanks out balances for earlier months.
 */
function latestAnchorsForMonth(
  openingBalances: readonly MonthlyOpeningBalanceLike[],
  monthKey: string,
): Map<string, MonthlyOpeningBalanceLike> {
  const anchors = new Map<string, MonthlyOpeningBalanceLike>();
  for (const entry of openingBalances) {
    if (entry.month > monthKey) {
      continue;
    }
    const existing = anchors.get(entry.accountId);
    if (!existing || entry.month > existing.month) {
      anchors.set(entry.accountId, entry);
    }
  }
  return anchors;
}

interface AccountBalanceBasis {
  initialBalance: number;
  countsTransaction: (occurredOn: string, txMonth: string) => boolean;
}

/**
 * A month anchor (usually a one-time opening balance or a statement balance
 * correction) rebases the account at the start of its month. Without an
 * anchor, the account's one-time opening balance applies from its date (or
 * from the beginning when no date is set). Later months automatically carry
 * the previous month's closing balance forward because every transaction since
 * the basis is folded in.
 */
function accountBalanceBasis(
  account: TrendAccountLike,
  anchor: MonthlyOpeningBalanceLike | undefined,
  monthKey: string,
): AccountBalanceBasis {
  if (anchor) {
    return {
      initialBalance: anchor.amountMinor,
      countsTransaction: (_occurredOn, txMonth) => txMonth >= anchor.month,
    };
  }

  const openingDate = account.openingBalanceDate ?? null;
  if (!openingDate) {
    return {
      initialBalance: account.openingBalanceMinor,
      countsTransaction: () => true,
    };
  }

  const openingMonth = openingDate.slice(0, 7);
  if (monthKey < openingMonth) {
    return {
      initialBalance: 0,
      countsTransaction: () => true,
    };
  }

  return {
    initialBalance: account.openingBalanceMinor,
    countsTransaction: (occurredOn) => occurredOn >= openingDate,
  };
}

/**
 * End-of-month balance for every account using the anchor-aware basis above.
 * Transactions after `monthKey` are ignored, so earlier months remain stable
 * even when a later correction anchor exists.
 */
export function computeAccountBalancesForMonth(
  accounts: readonly TrendAccountLike[],
  transactions: readonly TrendTransactionLike[],
  monthKey: string,
  openingBalances: readonly MonthlyOpeningBalanceLike[] = [],
): Map<string, number> {
  const anchorByAccount = latestAnchorsForMonth(openingBalances, monthKey);
  const stateById = new Map<
    string,
    {
      balanceMinor: number;
      countsTransaction: AccountBalanceBasis['countsTransaction'];
    }
  >();

  for (const account of accounts) {
    const basis = accountBalanceBasis(
      account,
      anchorByAccount.get(account.id),
      monthKey,
    );
    stateById.set(account.id, {
      balanceMinor: basis.initialBalance,
      countsTransaction: basis.countsTransaction,
    });
  }

  for (const tx of transactions) {
    const txMonth = tx.occurredOn.slice(0, 7);
    if (txMonth > monthKey) {
      continue;
    }

    const source = stateById.get(tx.accountId);
    if (source && source.countsTransaction(tx.occurredOn, txMonth)) {
      const adds = tx.type === 'income' || tx.type === 'adjustment';
      source.balanceMinor += adds ? tx.amountMinor : -tx.amountMinor;
    }

    if (tx.type === 'transfer' && tx.transferAccountId) {
      const dest = stateById.get(tx.transferAccountId);
      if (dest && dest.countsTransaction(tx.occurredOn, txMonth)) {
        dest.balanceMinor += tx.amountMinor;
      }
    }
  }

  return new Map(
    Array.from(stateById.entries()).map(([id, state]) => [
      id,
      state.balanceMinor,
    ]),
  );
}

export interface AccountMonthActivity {
  accountId: string;
  monthKey: string;
  startingBalanceMinor: number;
  /** Signed activity: income increases the balance. */
  incomeMinor: number;
  /** Signed activity: expenses decrease the balance. */
  expenseMinor: number;
  /** Signed activity: transfers into this account increase the balance. */
  transfersInMinor: number;
  /** Signed activity: transfers out of this account decrease the balance. */
  transfersOutMinor: number;
  /** Signed activity: investment outflows decrease the balance. */
  investmentsMinor: number;
  /** Signed activity: ledger adjustments increase the balance. */
  adjustmentsMinor: number;
  /** Sum of the signed activity rows above. */
  netActivityMinor: number;
  endingBalanceMinor: number;
}

interface ActivityTotals {
  incomeMinor: number;
  expenseMinor: number;
  transfersInMinor: number;
  transfersOutMinor: number;
  investmentsMinor: number;
  adjustmentsMinor: number;
}

function emptyActivityTotals(): ActivityTotals {
  return {
    incomeMinor: 0,
    expenseMinor: 0,
    transfersInMinor: 0,
    transfersOutMinor: 0,
    investmentsMinor: 0,
    adjustmentsMinor: 0,
  };
}

function addTransactionToActivity(
  totals: ActivityTotals,
  accountId: string,
  tx: TrendTransactionLike,
): void {
  if (tx.accountId === accountId) {
    switch (tx.type) {
      case 'income':
        totals.incomeMinor += tx.amountMinor;
        break;
      case 'expense':
        totals.expenseMinor -= tx.amountMinor;
        break;
      case 'transfer':
        totals.transfersOutMinor -= tx.amountMinor;
        break;
      case 'investment':
        totals.investmentsMinor -= tx.amountMinor;
        break;
      case 'adjustment':
        totals.adjustmentsMinor += tx.amountMinor;
        break;
      default:
        // Match computeAccountBalancesForMonth: unknown outflows subtract.
        totals.investmentsMinor -= tx.amountMinor;
        break;
    }
  }

  if (tx.type === 'transfer' && tx.transferAccountId === accountId) {
    totals.transfersInMinor += tx.amountMinor;
  }
}

function netActivityOf(totals: ActivityTotals): number {
  return (
    totals.incomeMinor +
    totals.expenseMinor +
    totals.transfersInMinor +
    totals.transfersOutMinor +
    totals.investmentsMinor +
    totals.adjustmentsMinor
  );
}

/**
 * Signed activity for one account in one month. The starting balance is the
 * carried-forward month-start balance (or that month's anchor), so
 * `startingBalanceMinor + netActivityMinor === endingBalanceMinor`.
 * Transfers are split into outgoing and incoming legs for this account.
 */
export function accountMonthActivity(
  account: TrendAccountLike,
  transactions: readonly TrendTransactionLike[],
  monthKey: string,
  openingBalances: readonly MonthlyOpeningBalanceLike[] = [],
): AccountMonthActivity {
  const balances = computeAccountBalancesForMonth(
    [account],
    transactions,
    monthKey,
    openingBalances,
  );
  const endingBalanceMinor =
    balances.get(account.id) ?? account.openingBalanceMinor;
  const anchor = latestAnchorsForMonth(openingBalances, monthKey).get(
    account.id,
  );
  const basis = accountBalanceBasis(account, anchor, monthKey);
  const totals = emptyActivityTotals();

  for (const tx of transactions) {
    if (tx.occurredOn.slice(0, 7) !== monthKey) {
      continue;
    }
    if (!basis.countsTransaction(tx.occurredOn, monthKey)) {
      continue;
    }
    addTransactionToActivity(totals, account.id, tx);
  }

  const netActivityMinor = netActivityOf(totals);
  return {
    accountId: account.id,
    monthKey,
    startingBalanceMinor: endingBalanceMinor - netActivityMinor,
    ...totals,
    netActivityMinor,
    endingBalanceMinor,
  };
}

export interface AccountBalancePoint {
  monthKey: string;
  balanceMinor: number;
}

/**
 * Month-end balance history for a single account, using the same anchor-aware
 * carry-forward rules as the account list and net-worth trend.
 */
export function accountBalanceTrend(
  account: TrendAccountLike,
  transactions: readonly TrendTransactionLike[],
  monthKeys: readonly string[],
  openingBalances: readonly MonthlyOpeningBalanceLike[] = [],
): AccountBalancePoint[] {
  return monthKeys.map((monthKey) => {
    const balances = computeAccountBalancesForMonth(
      [account],
      transactions,
      monthKey,
      openingBalances,
    );
    return {
      monthKey,
      balanceMinor: balances.get(account.id) ?? 0,
    };
  });
}

export interface BalanceCorrectionPlan {
  accountId: string;
  monthKey: string;
  currency: string;
  currentBalanceMinor: number;
  targetBalanceMinor: number;
  /** target - current, shown as a preview in the correction sheet. */
  adjustmentMinor: number;
  /** Month-start anchor needed to make the month end at the target. */
  anchorAmountMinor: number;
}

/**
 * Plans a manual balance correction for `monthKey`. The new anchor is placed
 * at the start of that month, so earlier months stay untouched and all of that
 * month's activity is folded on top of it.
 */
export function planAccountBalanceCorrection(
  account: TrendAccountLike,
  transactions: readonly TrendTransactionLike[],
  monthKey: string,
  targetBalanceMinor: number,
  openingBalances: readonly MonthlyOpeningBalanceLike[] = [],
): BalanceCorrectionPlan {
  if (!Number.isSafeInteger(targetBalanceMinor)) {
    throw new Error('Enter a valid balance.');
  }

  const currentBalanceMinor =
    computeAccountBalancesForMonth(
      [account],
      transactions,
      monthKey,
      openingBalances,
    ).get(account.id) ?? account.openingBalanceMinor;

  const monthTotals = emptyActivityTotals();
  for (const tx of transactions) {
    if (tx.occurredOn.slice(0, 7) === monthKey) {
      addTransactionToActivity(monthTotals, account.id, tx);
    }
  }

  const anchorAmountMinor =
    targetBalanceMinor - netActivityOf(monthTotals);
  if (!Number.isSafeInteger(anchorAmountMinor)) {
    throw new Error('That balance is too large.');
  }

  return {
    accountId: account.id,
    monthKey,
    currency: account.currency,
    currentBalanceMinor,
    targetBalanceMinor,
    adjustmentMinor: targetBalanceMinor - currentBalanceMinor,
    anchorAmountMinor,
  };
}

/**
 * Net worth at the end of each requested month, per currency.
 *
 * Each point folds every transaction dated on or before the end of that month
 * on top of the latest opening/correction anchor for the account. A transfer
 * is a single row: it subtracts from the source account and adds to the
 * destination. Month keys must be ascending `YYYY-MM` strings.
 */
export function netWorthTrend(
  accounts: readonly TrendAccountLike[],
  transactions: readonly TrendTransactionLike[],
  monthKeys: readonly string[],
  openingBalances: readonly MonthlyOpeningBalanceLike[] = [],
): NetWorthPoint[] {
  const points: NetWorthPoint[] = [];

  for (const monthKey of monthKeys) {
    const balances = computeAccountBalancesForMonth(
      accounts,
      transactions,
      monthKey,
      openingBalances,
    );
    const byCurrency = new Map<string, number>();
    for (const account of accounts) {
      const accountBalance = balances.get(account.id) ?? 0;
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

/**
 * Computes monthly income, expenses, and end-of-month balance independently
 * for each account (no cross-account or currency aggregation). The balance is
 * the carried-forward running balance, not just that month's activity.
 */
export function accountMonthlySummaries(
  accounts: readonly AccountSummaryInput[],
  transactions: readonly TrendTransactionLike[],
  monthKey: string,
  openingBalances: readonly MonthlyOpeningBalanceLike[] = [],
): AccountMonthlySummary[] {
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const balances = computeAccountBalancesForMonth(
    accounts,
    transactions,
    monthKey,
    openingBalances,
  );
  const incomeByAccount = new Map<string, number>();
  const expenseByAccount = new Map<string, number>();

  for (const tx of transactions) {
    if (tx.occurredOn.slice(0, 7) !== monthKey) {
      continue;
    }
    if (!accountById.has(tx.accountId)) {
      continue;
    }
    if (tx.type === 'income') {
      incomeByAccount.set(
        tx.accountId,
        (incomeByAccount.get(tx.accountId) ?? 0) + tx.amountMinor,
      );
    } else if (tx.type === 'expense') {
      expenseByAccount.set(
        tx.accountId,
        (expenseByAccount.get(tx.accountId) ?? 0) + tx.amountMinor,
      );
    }
  }

  return accounts.map((account) => ({
    accountId: account.id,
    name: account.name,
    icon: account.icon,
    currency: account.currency,
    isLiability: account.isLiability,
    archived: account.archived,
    incomeMinor: incomeByAccount.get(account.id) ?? 0,
    expenseMinor: expenseByAccount.get(account.id) ?? 0,
    balanceMinor: balances.get(account.id) ?? account.openingBalanceMinor,
  }));
}
