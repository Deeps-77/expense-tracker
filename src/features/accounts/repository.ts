import {
  and,
  asc,
  count,
  eq,
  isNull,
  lt,
  max,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import { db } from '@/db/client';
import {
  accountOpeningBalances,
  accounts,
  transactions,
  type Account,
} from '@/db/schema';
import {
  planAccountBalanceCorrection,
  type BalanceCorrectionPlan,
} from '@/features/accounts/balances';
import { isCurrencyCode } from '@/lib/constants';
import {
  currentMonthKey,
  isMonthKey,
  nextMonthStart,
} from '@/lib/dates';

export type AccountType =
  | 'bank'
  | 'cash'
  | 'wallet'
  | 'credit_card'
  | 'investment'
  | 'loan';

export interface AccountTypeOption {
  value: AccountType;
  label: string;
  emoji: string;
  color: string;
  /** Credit cards and loans subtract from net worth. */
  liability: boolean;
  hint: string;
}

export const ACCOUNT_TYPES: readonly AccountTypeOption[] = [
  {
    value: 'bank',
    label: 'Bank',
    emoji: '🏦',
    color: '#2563EB',
    liability: false,
    hint: 'Savings or current account',
  },
  {
    value: 'cash',
    label: 'Cash',
    emoji: '💵',
    color: '#059669',
    liability: false,
    hint: 'Money in your wallet',
  },
  {
    value: 'wallet',
    label: 'Wallet',
    emoji: '📱',
    color: '#7C3AED',
    liability: false,
    hint: 'UPI or digital wallet',
  },
  {
    value: 'credit_card',
    label: 'Credit card',
    emoji: '💳',
    color: '#DC2626',
    liability: true,
    hint: 'What you owe on the card',
  },
  {
    value: 'investment',
    label: 'Investment',
    emoji: '📈',
    color: '#0EA5E9',
    liability: false,
    hint: 'Stocks, mutual funds, gold',
  },
  {
    value: 'loan',
    label: 'Loan',
    emoji: '🏠',
    color: '#D97706',
    liability: true,
    hint: 'Home, car, or personal loan',
  },
] as const;

export function accountTypeOption(type: AccountType): AccountTypeOption {
  return ACCOUNT_TYPES.find((option) => option.value === type) ?? ACCOUNT_TYPES[0];
}

export interface AccountInput {
  name: string;
  type: AccountType;
  institution?: string | null;
  currency: string;
  openingBalanceMinor: number;
  openingBalanceDate?: string | null;
  creditLimitMinor?: number | null;
}

/** A live-queryable single account lookup (archived accounts included). */
export function accountByIdQuery(id: string) {
  return db
    .select()
    .from(accounts)
    .where(and(eq(accounts.id, id), isNull(accounts.deletedAt)))
    .limit(1);
}

/** Accounts in display order, for pickers and settings screens. */
export function accountsQuery(
  options: { includeArchived?: boolean } = {},
) {
  const conditions: SQL[] = [isNull(accounts.deletedAt)];
  if (!options.includeArchived) {
    conditions.push(eq(accounts.archived, false));
  }

  return db
    .select()
    .from(accounts)
    .where(and(...conditions))
    .orderBy(asc(accounts.sortOrder), asc(accounts.name));
}

/**
 * Every account with its live balance in minor units.
 *
 * A transfer is a single row, so its amount is subtracted from the source
 * account and added to the destination account. Income and adjustments add,
 * expenses and investments subtract. The opening balance is the starting
 * point. Liability balances are signed (a card you owe 10,000 has -1,000,000),
 * which keeps net worth a plain sum.
 *
 * Archived accounts are excluded by default, but net worth asks for them:
 * hiding an old card must not make a debt disappear.
 */
export function accountBalancesQuery(
  options: { includeArchived?: boolean } = {},
) {
  const conditions: SQL[] = [isNull(accounts.deletedAt)];
  if (!options.includeArchived) {
    conditions.push(eq(accounts.archived, false));
  }
  const currentMonth = currentMonthKey();
  const anchorExists = sql`EXISTS (
    SELECT 1 FROM account_opening_balances aob
    WHERE aob.account_id = ${accounts.id}
      AND aob.deleted_at IS NULL
      AND aob.month <= ${currentMonth}
  )`;
  const latestAnchorMonth = sql`(
    SELECT aob.month FROM account_opening_balances aob
    WHERE aob.account_id = ${accounts.id}
      AND aob.deleted_at IS NULL
      AND aob.month <= ${currentMonth}
    ORDER BY aob.month DESC
    LIMIT 1
  )`;
  const latestAnchorAmount = sql`(
    SELECT aob.amount_minor FROM account_opening_balances aob
    WHERE aob.account_id = ${accounts.id}
      AND aob.deleted_at IS NULL
      AND aob.month <= ${currentMonth}
    ORDER BY aob.month DESC
    LIMIT 1
  )`;

  return db
    .select({
      id: accounts.id,
      name: accounts.name,
      type: accounts.type,
      isLiability: accounts.isLiability,
      institution: accounts.institution,
      currency: accounts.currency,
      openingBalanceMinor: accounts.openingBalanceMinor,
      creditLimitMinor: accounts.creditLimitMinor,
      icon: accounts.icon,
      color: accounts.color,
      sortOrder: accounts.sortOrder,
      archived: accounts.archived,
      balanceMinor: sql<number>`(
        CASE
          WHEN ${anchorExists} THEN ${latestAnchorAmount}
          WHEN ${accounts.openingBalanceDate} IS NOT NULL
            AND ${currentMonth} < substr(${accounts.openingBalanceDate}, 1, 7)
            THEN 0
          ELSE ${accounts.openingBalanceMinor}
        END
        + COALESCE((
          SELECT SUM(CASE
            WHEN t.account_id = ${accounts.id} AND t.type IN ('income', 'adjustment') THEN t.amount_minor
            WHEN t.account_id = ${accounts.id} THEN -t.amount_minor
            WHEN t.transfer_account_id = ${accounts.id} AND t.type = 'transfer' THEN t.amount_minor
            ELSE 0
          END)
          FROM transactions t
          WHERE t.deleted_at IS NULL
            AND (t.account_id = ${accounts.id} OR t.transfer_account_id = ${accounts.id})
            AND (
              CASE
                WHEN ${anchorExists}
                  THEN substr(t.occurred_on, 1, 7) >= ${latestAnchorMonth}
                WHEN ${accounts.openingBalanceDate} IS NOT NULL
                  AND ${currentMonth} >= substr(${accounts.openingBalanceDate}, 1, 7)
                  THEN t.occurred_on >= ${accounts.openingBalanceDate}
                ELSE 1
              END
            )
        ), 0)
      )`
        .mapWith(Number)
        .as('balance_minor'),
    })
    .from(accounts)
    .where(and(...conditions))
    .orderBy(asc(accounts.sortOrder), asc(accounts.name));
}

export type AccountWithBalance = Awaited<
  ReturnType<typeof accountBalancesQuery>
>[number];

export async function getAccountById(id: string): Promise<Account | null> {
  const [row] = await db
    .select()
    .from(accounts)
    .where(and(eq(accounts.id, id), isNull(accounts.deletedAt)))
    .limit(1);
  return row ?? null;
}

function validateInput(input: AccountInput): void {
  const name = input.name.trim();
  if (!name) {
    throw new Error('Give the account a name.');
  }
  if (name.length > 60) {
    throw new Error('Account names must be 60 characters or fewer.');
  }
  if (!isCurrencyCode(input.currency)) {
    throw new Error('Choose a supported currency.');
  }
  if (!Number.isSafeInteger(input.openingBalanceMinor)) {
    throw new Error('Enter a valid opening balance.');
  }
  if (
    input.creditLimitMinor != null &&
    (!Number.isSafeInteger(input.creditLimitMinor) ||
      input.creditLimitMinor <= 0)
  ) {
    throw new Error('Credit limit must be a positive amount.');
  }
}

export async function addAccount(input: AccountInput): Promise<string> {
  validateInput(input);

  const id = randomUUID();
  const now = Date.now();
  const [highest] = await db
    .select({ sortOrder: max(accounts.sortOrder) })
    .from(accounts);
  const type = accountTypeOption(input.type);

  await db.insert(accounts).values({
    id,
    name: input.name.trim(),
    type: input.type,
    isLiability: type.liability,
    institution: input.institution?.trim() || null,
    currency: input.currency,
    openingBalanceMinor: input.openingBalanceMinor,
    openingBalanceDate: input.openingBalanceDate ?? null,
    creditLimitMinor: input.creditLimitMinor ?? null,
    icon: type.emoji,
    color: type.color,
    sortOrder: (highest?.sortOrder ?? -1) + 1,
    createdAt: now,
    updatedAt: now,
  });

  return id;
}

export async function updateAccount(
  id: string,
  input: AccountInput,
): Promise<void> {
  validateInput(input);
  const type = accountTypeOption(input.type);

  const [existing] = await db
    .select({
      currency: accounts.currency,
      openingBalanceMinor: accounts.openingBalanceMinor,
      openingBalanceDate: accounts.openingBalanceDate,
    })
    .from(accounts)
    .where(and(eq(accounts.id, id), isNull(accounts.deletedAt)))
    .limit(1);

  if (!existing) {
    throw new Error('This account no longer exists.');
  }

  if (existing.currency !== input.currency) {
    const usageCount = await countAccountTransactions(id);
    if (usageCount > 0) {
      throw new Error(
        `This account already has ${existing.currency} transactions. Create a new account for a different currency.`,
      );
    }
  }

  const now = Date.now();
  const previousOpeningMonth = existing.openingBalanceDate?.slice(0, 7) ?? null;
  const nextOpeningMonth = input.openingBalanceDate?.slice(0, 7) ?? null;
  const openingChanged =
    previousOpeningMonth !== nextOpeningMonth ||
    existing.openingBalanceMinor !== input.openingBalanceMinor;

  await db
    .update(accounts)
    .set({
      name: input.name.trim(),
      type: input.type,
      isLiability: type.liability,
      institution: input.institution?.trim() || null,
      currency: input.currency,
      openingBalanceMinor: input.openingBalanceMinor,
      openingBalanceDate: input.openingBalanceDate ?? null,
      creditLimitMinor: input.creditLimitMinor ?? null,
      icon: type.emoji,
      color: type.color,
      updatedAt: now,
    })
    .where(and(eq(accounts.id, id), isNull(accounts.deletedAt)));

  // Older versions stored the initial opening balance as a monthly anchor too.
  // Clear that legacy anchor when the opening balance changes so the account
  // field (not the stale anchor) is authoritative. Statement corrections with
  // a different amount are left untouched.
  if (openingChanged && previousOpeningMonth) {
    await db
      .update(accountOpeningBalances)
      .set({ deletedAt: now, updatedAt: now })
      .where(
        and(
          eq(accountOpeningBalances.accountId, id),
          eq(accountOpeningBalances.month, previousOpeningMonth),
          eq(accountOpeningBalances.amountMinor, existing.openingBalanceMinor),
          isNull(accountOpeningBalances.deletedAt),
        ),
      );
  }
}

/**
 * Hides an account from pickers without deleting its history. Net worth still
 * includes archived balances. The last active account cannot be archived so
 * there is always somewhere to record a new transaction.
 */
export async function setAccountArchived(
  id: string,
  archived: boolean,
): Promise<void> {
  if (archived) {
    const [active] = await db
      .select({ accountCount: count() })
      .from(accounts)
      .where(and(isNull(accounts.deletedAt), eq(accounts.archived, false)));

    if ((active?.accountCount ?? 0) <= 1) {
      throw new Error('Keep at least one active account for new transactions.');
    }
  }

  await db
    .update(accounts)
    .set({ archived, updatedAt: Date.now() })
    .where(and(eq(accounts.id, id), isNull(accounts.deletedAt)));
}

/**
 * Soft-deletes an account. An account with history cannot be removed, because
 * that would orphan transactions; the UI asks the user to keep it instead.
 * The last remaining account is also protected so the app always has a home
 * for new transactions.
 */
export async function softDeleteAccount(id: string): Promise<void> {
  const [usage] = await db
    .select({ usageCount: count() })
    .from(transactions)
    .where(
      and(
        or(
          eq(transactions.accountId, id),
          eq(transactions.transferAccountId, id),
        ),
        isNull(transactions.deletedAt),
      ),
    );

  if ((usage?.usageCount ?? 0) > 0) {
    throw new Error(
      'This account has transactions. Delete or move them first, or keep the account.',
    );
  }

  const [remaining] = await db
    .select({ accountCount: count() })
    .from(accounts)
    .where(and(isNull(accounts.deletedAt), eq(accounts.archived, false)));

  if ((remaining?.accountCount ?? 0) <= 1) {
    throw new Error('Keep at least one account for new transactions.');
  }

  const now = Date.now();
  await db
    .update(accounts)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(accounts.id, id));
}

/** Number of non-deleted transactions attached to an account. */
export async function countAccountTransactions(id: string): Promise<number> {
  const [row] = await db
    .select({ usageCount: count() })
    .from(transactions)
    .where(
      and(
        or(
          eq(transactions.accountId, id),
          eq(transactions.transferAccountId, id),
        ),
        isNull(transactions.deletedAt),
      ),
    );
  return row?.usageCount ?? 0;
}

/**
 * Opening balance + currency for every account (archived included), the other
 * half of the net-worth trend fold.
 */
export function accountOpeningBalancesQuery(accountId?: string) {
  return db
    .select({
      id: accountOpeningBalances.id,
      accountId: accountOpeningBalances.accountId,
      month: accountOpeningBalances.month,
      amountMinor: accountOpeningBalances.amountMinor,
    })
    .from(accountOpeningBalances)
    .where(
      and(
        isNull(accountOpeningBalances.deletedAt),
        ...(accountId ? [eq(accountOpeningBalances.accountId, accountId)] : []),
      ),
    )
    .orderBy(asc(accountOpeningBalances.month));
}

export async function setAccountOpeningBalanceForMonth(
  accountId: string,
  monthKey: string,
  amountMinor: number,
): Promise<void> {
  if (!Number.isSafeInteger(amountMinor)) {
    throw new Error('Enter a valid opening balance.');
  }
  const now = Date.now();
  await db
    .insert(accountOpeningBalances)
    .values({
      id: `aob_${accountId}_${monthKey}`,
      accountId,
      month: monthKey,
      amountMinor,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [accountOpeningBalances.accountId, accountOpeningBalances.month],
      set: {
        amountMinor,
        deletedAt: null,
        updatedAt: now,
      },
    });
}

/**
 * Manually corrects an account's balance as of the end of `monthKey` by
 * writing a month-start anchor. Transactions, earlier months, and any later
 * anchors are untouched. The anchor's `updatedAt` is bumped past any earlier
 * write so undoing an older statement import never rolls back this manual
 * correction (even when the anchor amount happens to match the import).
 */
export async function correctAccountBalanceForMonth(
  accountId: string,
  monthKey: string,
  targetBalanceMinor: number,
): Promise<BalanceCorrectionPlan> {
  if (!isMonthKey(monthKey)) {
    throw new Error('Choose a valid month.');
  }
  if (!Number.isSafeInteger(targetBalanceMinor)) {
    throw new Error('Enter a valid balance.');
  }

  return db.transaction(async (tx) => {
    const [account] = await tx
      .select({
        id: accounts.id,
        currency: accounts.currency,
        openingBalanceMinor: accounts.openingBalanceMinor,
        openingBalanceDate: accounts.openingBalanceDate,
      })
      .from(accounts)
      .where(and(eq(accounts.id, accountId), isNull(accounts.deletedAt)))
      .limit(1);

    if (!account) {
      throw new Error('This account no longer exists.');
    }

    const anchors = await tx
      .select({
        accountId: accountOpeningBalances.accountId,
        month: accountOpeningBalances.month,
        amountMinor: accountOpeningBalances.amountMinor,
      })
      .from(accountOpeningBalances)
      .where(
        and(
          eq(accountOpeningBalances.accountId, accountId),
          isNull(accountOpeningBalances.deletedAt),
        ),
      );

    const txs = await tx
      .select({
        accountId: transactions.accountId,
        transferAccountId: transactions.transferAccountId,
        type: transactions.type,
        amountMinor: transactions.amountMinor,
        occurredOn: transactions.occurredOn,
      })
      .from(transactions)
      .where(
        and(
          isNull(transactions.deletedAt),
          or(
            eq(transactions.accountId, accountId),
            eq(transactions.transferAccountId, accountId),
          ),
          lt(transactions.occurredOn, nextMonthStart(monthKey)),
        ),
      );

    const plan = planAccountBalanceCorrection(
      account,
      txs,
      monthKey,
      targetBalanceMinor,
      anchors,
    );

    // Read even a soft-deleted row so a re-created anchor still gets a strictly
    // newer timestamp than the previous write.
    const [existing] = await tx
      .select({ updatedAt: accountOpeningBalances.updatedAt })
      .from(accountOpeningBalances)
      .where(
        and(
          eq(accountOpeningBalances.accountId, accountId),
          eq(accountOpeningBalances.month, monthKey),
        ),
      )
      .limit(1);
    const now = Math.max(Date.now(), (existing?.updatedAt ?? 0) + 1);

    await tx
      .insert(accountOpeningBalances)
      .values({
        id: `aob_${accountId}_${monthKey}`,
        accountId,
        month: monthKey,
        amountMinor: plan.anchorAmountMinor,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          accountOpeningBalances.accountId,
          accountOpeningBalances.month,
        ],
        set: {
          amountMinor: plan.anchorAmountMinor,
          deletedAt: null,
          updatedAt: now,
        },
      });

    return plan;
  });
}

export async function softDeleteAccountOpeningBalanceForMonth(
  accountId: string,
  monthKey: string,
): Promise<void> {
  const now = Date.now();
  await db
    .update(accountOpeningBalances)
    .set({ deletedAt: now, updatedAt: now })
    .where(
      and(
        eq(accountOpeningBalances.accountId, accountId),
        eq(accountOpeningBalances.month, monthKey),
        isNull(accountOpeningBalances.deletedAt),
      ),
    );
}

export function accountsForTrendQuery() {
  return db
    .select({
      id: accounts.id,
      name: accounts.name,
      icon: accounts.icon,
      currency: accounts.currency,
      isLiability: accounts.isLiability,
      archived: accounts.archived,
      openingBalanceMinor: accounts.openingBalanceMinor,
      openingBalanceDate: accounts.openingBalanceDate,
    })
    .from(accounts)
    .where(isNull(accounts.deletedAt))
    .orderBy(asc(accounts.sortOrder), asc(accounts.name));
}
