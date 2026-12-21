import { formatMoneyMinor } from '@/lib/money';

/**
 * On-device financial snapshot sent to the model as grounding context.
 * Totals are exact integer minor units; formatting to major units happens
 * only in `buildSpendingContext`.
 */

export interface SnapshotAccount {
  name: string;
  type: string;
  currency: string;
  isLiability: boolean;
  archived: boolean;
  balanceMinor: number;
}

export interface SnapshotNetWorth {
  currency: string;
  assetsMinor: number;
  /** Amount owed, as a positive number. */
  liabilitiesMinor: number;
  netMinor: number;
}

export interface SnapshotCategorySpend {
  categoryName: string;
  amountMinor: number;
}

export interface SnapshotCurrencyMonth {
  currency: string;
  incomeMinor: number;
  expenseMinor: number;
  /** Expense categories, largest first. */
  categories: SnapshotCategorySpend[];
}

export interface SnapshotMonth {
  monthKey: string;
  currencies: SnapshotCurrencyMonth[];
}

export interface SnapshotBudget {
  month: string;
  accountName: string | null;
  categoryName: string | null;
  currency: string;
  limitMinor: number;
  spentMinor: number;
  rollover: boolean;
}

export interface SnapshotGoal {
  name: string;
  currency: string;
  targetMinor: number;
  savedMinor: number;
  targetDate: string | null;
  isEmergency: boolean;
  status: string;
}

export interface SnapshotTransaction {
  occurredOn: string;
  type: string;
  amountMinor: number;
  currency: string;
  categoryName: string | null;
  accountName: string | null;
  transferAccountName: string | null;
  note: string | null;
}

export interface SpendingSnapshot {
  today: string;
  generatedAt: string;
  defaultCurrency: string;
  accounts: SnapshotAccount[];
  netWorth: SnapshotNetWorth[];
  months: SnapshotMonth[];
  budgets: SnapshotBudget[];
  goals: SnapshotGoal[];
  recentTransactions: SnapshotTransaction[];
}

function money(amountMinor: number, currency: string): string {
  return formatMoneyMinor(amountMinor, currency);
}

function percent(part: number, whole: number): string {
  if (whole <= 0) return '0%';
  return `${Math.round((part / whole) * 100)}%`;
}

function sharePercent(part: number, whole: number): string {
  if (whole <= 0) return '0.0%';
  return `${((part / whole) * 100).toFixed(1)}%`;
}

function cleanNote(note: string): string {
  // Notes are untrusted free text: collapse whitespace and cap length so they
  // stay single-line data.
  const singleLine = note.replace(/\s+/g, ' ').trim();
  return singleLine.length > 240
    ? `${singleLine.slice(0, 237)}...`
    : singleLine;
}

function accountsSection(accounts: readonly SnapshotAccount[]): string[] {
  if (accounts.length === 0) return ['(no accounts recorded)'];
  return accounts.map((account) => {
    const flags = [account.type, account.currency];
    if (account.isLiability) flags.push('liability');
    if (account.archived) flags.push('archived');
    return `- ${account.name} [${flags.join(' · ')}]: ${money(account.balanceMinor, account.currency)}`;
  });
}

function netWorthSection(netWorth: readonly SnapshotNetWorth[]): string[] {
  if (netWorth.length === 0) return ['(no accounts recorded)'];
  return netWorth.map(
    (entry) =>
      `- ${entry.currency}: assets ${money(entry.assetsMinor, entry.currency)} · liabilities owed ${money(entry.liabilitiesMinor, entry.currency)} · net worth ${money(entry.netMinor, entry.currency)}`,
  );
}

function cashflowSection(months: readonly SnapshotMonth[]): string[] {
  if (months.length === 0) return ['(no months requested)'];
  const lines: string[] = [];
  for (const month of months) {
    if (month.currencies.length === 0) {
      lines.push(`- ${month.monthKey}: no income or expenses recorded.`);
      continue;
    }
    for (const entry of month.currencies) {
      const netMinor = entry.incomeMinor - entry.expenseMinor;
      lines.push(
        `- ${month.monthKey} (${entry.currency}): income ${money(entry.incomeMinor, entry.currency)} · expenses ${money(entry.expenseMinor, entry.currency)} · net ${money(netMinor, entry.currency)}`,
      );
    }
  }
  return lines;
}

function categorySection(months: readonly SnapshotMonth[]): string[] {
  const lines: string[] = [];
  for (const month of months) {
    for (const entry of month.currencies) {
      if (entry.categories.length === 0) continue;
      lines.push(
        `### ${month.monthKey} · ${entry.currency} (total expenses ${money(entry.expenseMinor, entry.currency)})`,
      );
      for (const category of entry.categories) {
        lines.push(
          `- ${category.categoryName}: ${money(category.amountMinor, entry.currency)} (${sharePercent(category.amountMinor, entry.expenseMinor)} of expenses)`,
        );
      }
    }
  }
  return lines.length > 0
    ? lines
    : ['(no expenses recorded in this period)'];
}

function budgetSection(budgets: readonly SnapshotBudget[]): string[] {
  if (budgets.length === 0) return ['(no budgets set for this month)'];
  return budgets.map((budget) => {
    const scope = [
      budget.accountName ?? 'all accounts',
      budget.categoryName ?? 'all categories',
    ].join(' · ');
    const remainingMinor = budget.limitMinor - budget.spentMinor;
    const used = percent(budget.spentMinor, budget.limitMinor);
    return `- ${budget.month} · ${scope} (${budget.currency}): limit ${money(budget.limitMinor, budget.currency)} · spent ${money(budget.spentMinor, budget.currency)} · remaining ${money(remainingMinor, budget.currency)} · ${used} used · rollover ${budget.rollover ? 'on' : 'off'}`;
  });
}

function goalsSection(goals: readonly SnapshotGoal[]): string[] {
  if (goals.length === 0) return ['(no savings goals set)'];
  return goals.map((goal) => {
    const parts = [
      `${goal.name} (${goal.currency}): saved ${money(goal.savedMinor, goal.currency)} of ${money(goal.targetMinor, goal.currency)} (${percent(goal.savedMinor, goal.targetMinor)})`,
    ];
    if (goal.isEmergency) parts.push('emergency fund');
    if (goal.targetDate) parts.push(`target date ${goal.targetDate}`);
    if (goal.status !== 'active') parts.push(`status ${goal.status}`);
    return `- ${parts.join(' · ')}`;
  });
}

function transactionSection(
  recentTransactions: readonly SnapshotTransaction[],
): string[] {
  if (recentTransactions.length === 0) return ['(no transactions recorded)'];
  return recentTransactions.map((tx) => {
    const parts = [
      tx.occurredOn,
      tx.type,
      `${money(tx.amountMinor, tx.currency)} (${tx.currency})`,
      tx.categoryName ?? 'uncategorized',
      tx.accountName ?? 'unknown account',
    ];
    let line = `- ${parts.join(' · ')}`;
    if (tx.type === 'transfer' && tx.transferAccountName) {
      line += ` -> ${tx.transferAccountName}`;
    }
    if (tx.note) {
      line += ` · note: ${JSON.stringify(cleanNote(tx.note))}`;
    }
    return line;
  });
}

/**
 * Renders the snapshot as compact plain-text grounding context for the model.
 * Amounts are pre-computed in major units so the model never has to convert
 * minor units, and different currencies are kept on separate lines.
 */
export function buildSpendingContext(snapshot: SpendingSnapshot): string {
  const lines: string[] = [
    `Today is ${snapshot.today}. Snapshot generated ${snapshot.generatedAt}.`,
    `Default display currency: ${snapshot.defaultCurrency}. Currencies are never converted or combined — keep each currency separate.`,
    '',
    '## Accounts (current balances; liabilities are negative)',
    ...accountsSection(snapshot.accounts),
    '',
    '## Net worth by currency (all accounts, including archived)',
    ...netWorthSection(snapshot.netWorth),
    '',
    '## Monthly cashflow (oldest to newest)',
    ...cashflowSection(snapshot.months),
    '',
    '## Spending by category (expenses only)',
    ...categorySection(snapshot.months),
    '',
    '## Budgets for the current month',
    ...budgetSection(snapshot.budgets),
    '',
    '## Savings goals',
    ...goalsSection(snapshot.goals),
    '',
    '## Recent transactions (newest first)',
    ...transactionSection(snapshot.recentTransactions),
  ];

  return lines.join('\n');
}
