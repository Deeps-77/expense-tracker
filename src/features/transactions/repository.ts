import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { randomUUID } from 'expo-crypto';

import { db } from '@/db/client';
import {
  accounts,
  categories,
  transactions,
  type Transaction,
} from '@/db/schema';
import {
  escapeLikePattern,
  type TransactionFilters,
  type TransactionSort,
} from '@/features/transactions/filters';
import type {
  EntryType,
  LedgerTransactionType,
} from '@/features/transactions/types';
import { monthStart, nextMonthStart } from '@/lib/dates';

export type { EntryType, LedgerTransactionType };

export interface NewTransactionInput {
  accountId: string;
  amountMinor: number;
  categoryId: string | null;
  occurredOn: string;
  note?: string | null;
  type?: EntryType;
  status?: 'cleared' | 'pending';
  refNumber?: string | null;
  statementImportId?: string | null;
  fingerprint?: string | null;
}

export interface UpdateTransactionInput {
  accountId: string;
  amountMinor: number;
  categoryId: string | null;
  occurredOn: string;
  note?: string | null;
  type?: EntryType;
}

export interface TransferInput {
  fromAccountId: string;
  toAccountId: string;
  amountMinor: number;
  occurredOn: string;
  note?: string | null;
}

async function resolveAccountCurrency(
  accountId: string,
  options: { allowArchived?: boolean } = {},
): Promise<{ currency: string; archived: boolean }> {
  const [account] = await db
    .select({
      currency: accounts.currency,
      archived: accounts.archived,
    })
    .from(accounts)
    .where(and(eq(accounts.id, accountId), isNull(accounts.deletedAt)))
    .limit(1);

  if (!account) {
    throw new Error('Choose an account first.');
  }
  if (account.archived && !options.allowArchived) {
    throw new Error('This account is archived. Unarchive it to add entries.');
  }
  return account;
}

function assertAmount(amountMinor: number): void {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new Error('Enter an amount greater than zero.');
  }
}

export async function addTransaction(
  input: NewTransactionInput,
): Promise<string> {
  assertAmount(input.amountMinor);
  const account = await resolveAccountCurrency(input.accountId);
  const id = randomUUID();
  const now = Date.now();

  await db.insert(transactions).values({
    id,
    accountId: input.accountId,
    type: input.type ?? 'expense',
    amountMinor: input.amountMinor,
    currency: account.currency,
    categoryId: input.categoryId,
    status: input.status ?? 'cleared',
    refNumber: input.refNumber?.trim() || null,
    statementImportId: input.statementImportId ?? null,
    fingerprint: input.fingerprint ?? null,
    occurredOn: input.occurredOn,
    note: input.note?.trim() || null,
    createdAt: now,
    updatedAt: now,
  });

  return id;
}

export async function updateTransaction(
  id: string,
  input: UpdateTransactionInput,
): Promise<void> {
  assertAmount(input.amountMinor);
  const account = await resolveAccountCurrency(input.accountId, {
    allowArchived: true,
  });

  await db
    .update(transactions)
    .set({
      accountId: input.accountId,
      type: input.type,
      currency: account.currency,
      amountMinor: input.amountMinor,
      categoryId: input.categoryId,
      occurredOn: input.occurredOn,
      note: input.note?.trim() || null,
      updatedAt: Date.now(),
    })
    .where(eq(transactions.id, id));
}

/**
 * Records a transfer as a single row. The source account loses the amount and
 * the destination gains it, which also keeps the two balances consistent by
 * construction. Both accounts must use the same currency.
 */
export async function addTransfer(input: TransferInput): Promise<string> {
  assertAmount(input.amountMinor);
  if (input.fromAccountId === input.toAccountId) {
    throw new Error('Choose two different accounts.');
  }

  const from = await resolveAccountCurrency(input.fromAccountId);
  const to = await resolveAccountCurrency(input.toAccountId);
  if (from.currency !== to.currency) {
    throw new Error(
      'Transfers need both accounts in the same currency. Currency conversion is not supported yet.',
    );
  }

  const id = randomUUID();
  const now = Date.now();

  await db.insert(transactions).values({
    id,
    accountId: input.fromAccountId,
    transferAccountId: input.toAccountId,
    type: 'transfer',
    amountMinor: input.amountMinor,
    currency: from.currency,
    categoryId: null,
    occurredOn: input.occurredOn,
    note: input.note?.trim() || null,
    createdAt: now,
    updatedAt: now,
  });

  return id;
}

export async function updateTransfer(
  id: string,
  input: TransferInput,
): Promise<void> {
  assertAmount(input.amountMinor);
  if (input.fromAccountId === input.toAccountId) {
    throw new Error('Choose two different accounts.');
  }
  const from = await resolveAccountCurrency(input.fromAccountId, {
    allowArchived: true,
  });
  const to = await resolveAccountCurrency(input.toAccountId, {
    allowArchived: true,
  });
  if (from.currency !== to.currency) {
    throw new Error(
      'Transfers need both accounts in the same currency. Currency conversion is not supported yet.',
    );
  }

  await db
    .update(transactions)
    .set({
      accountId: input.fromAccountId,
      transferAccountId: input.toAccountId,
      amountMinor: input.amountMinor,
      currency: from.currency,
      occurredOn: input.occurredOn,
      note: input.note?.trim() || null,
      updatedAt: Date.now(),
    })
    .where(eq(transactions.id, id));
}

export async function softDeleteTransaction(id: string): Promise<void> {
  const now = Date.now();
  await db
    .update(transactions)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(transactions.id, id));
}

export async function getTransactionById(
  id: string,
): Promise<Transaction | null> {
  const [row] = await db
    .select()
    .from(transactions)
    .where(and(eq(transactions.id, id), isNull(transactions.deletedAt)))
    .limit(1);

  return row ?? null;
}

function orderByForSort(sortBy: TransactionSort = 'date_desc') {
  switch (sortBy) {
    case 'date_asc':
      return [asc(transactions.occurredOn), asc(transactions.createdAt)];
    case 'amount_desc':
      return [
        desc(transactions.amountMinor),
        desc(transactions.occurredOn),
        desc(transactions.createdAt),
      ];
    case 'amount_asc':
      return [
        asc(transactions.amountMinor),
        desc(transactions.occurredOn),
        desc(transactions.createdAt),
      ];
    case 'date_desc':
    default:
      return [desc(transactions.occurredOn), desc(transactions.createdAt)];
  }
}

const destinationAccounts = alias(accounts, 'destination_accounts');

/**
 * Builds a live-queryable Drizzle select for the ledger. Screens pass this to
 * `useLiveQuery`. The default type is `expense`, which keeps existing callers
 * (Insights) unchanged; the Transactions tab asks for every type explicitly.
 */
export function transactionsQuery(filters: TransactionFilters = {}) {
  const types = filters.types ?? ['expense'];
  const conditions: SQL[] = [isNull(transactions.deletedAt)];

  if (types.length > 0) {
    conditions.push(inArray(transactions.type, types));
  }

  if (filters.monthKey) {
    conditions.push(gte(transactions.occurredOn, monthStart(filters.monthKey)));
    conditions.push(
      lt(transactions.occurredOn, nextMonthStart(filters.monthKey)),
    );
  }

  if (filters.categoryIds && filters.categoryIds.length > 0) {
    conditions.push(inArray(transactions.categoryId, filters.categoryIds));
  }

  if (filters.accountIds && filters.accountIds.length > 0) {
    // A transfer belongs to both sides: show it in the source account's ledger
    // and in the destination account's ledger.
    const accountMatch = or(
      inArray(transactions.accountId, filters.accountIds),
      and(
        eq(transactions.type, 'transfer'),
        inArray(transactions.transferAccountId, filters.accountIds),
      ),
    );
    if (accountMatch) {
      conditions.push(accountMatch);
    }
  }

  const trimmedSearch = filters.search?.trim();
  if (trimmedSearch) {
    const pattern = `%${escapeLikePattern(trimmedSearch)}%`;
    const searchMatch = or(
      sql`${transactions.note} LIKE ${pattern} ESCAPE '\\'`,
      sql`${categories.name} LIKE ${pattern} ESCAPE '\\'`,
      sql`${accounts.name} LIKE ${pattern} ESCAPE '\\'`,
      sql`${destinationAccounts.name} LIKE ${pattern} ESCAPE '\\'`,
    );
    if (searchMatch) {
      conditions.push(searchMatch);
    }
  }

  return db
    .select({
      id: transactions.id,
      type: transactions.type,
      amountMinor: transactions.amountMinor,
      currency: transactions.currency,
      occurredOn: transactions.occurredOn,
      note: transactions.note,
      status: transactions.status,
      categoryId: transactions.categoryId,
      categoryName: categories.name,
      categoryEmoji: categories.emoji,
      categoryColor: categories.color,
      accountId: transactions.accountId,
      accountName: accounts.name,
      accountIcon: accounts.icon,
      accountColor: accounts.color,
      transferAccountId: transactions.transferAccountId,
      transferAccountName: destinationAccounts.name,
      transferAccountIcon: destinationAccounts.icon,
      transferAccountColor: destinationAccounts.color,
    })
    .from(transactions)
    .leftJoin(categories, eq(transactions.categoryId, categories.id))
    .leftJoin(accounts, eq(transactions.accountId, accounts.id))
    .leftJoin(
      destinationAccounts,
      eq(transactions.transferAccountId, destinationAccounts.id),
    )
    .where(and(...conditions))
    .orderBy(...orderByForSort(filters.sortBy));
}

export async function listTransactionsForMonth(monthKey: string) {
  return transactionsQuery({ monthKey });
}

export type TransactionListItem = Awaited<
  ReturnType<typeof listTransactionsForMonth>
>[number];

/** Newest entries of every type, for the home overview. */
export function recentTransactionsQuery(limit = 6) {
  return transactionsQuery({
    types: ['expense', 'income', 'transfer', 'investment'],
    sortBy: 'date_desc',
  }).limit(limit);
}

export interface CashflowRow {
  currency: string;
  type: LedgerTransactionType;
  totalMinor: number;
}

/** Income and expense totals for a month, grouped by currency. */
export function monthCashflowQuery(monthKey: string) {
  return db
    .select({
      currency: transactions.currency,
      type: transactions.type,
      totalMinor: sql<number>`SUM(${transactions.amountMinor})`.mapWith(Number),
    })
    .from(transactions)
    .where(
      and(
        isNull(transactions.deletedAt),
        inArray(transactions.type, ['expense', 'income']),
        gte(transactions.occurredOn, monthStart(monthKey)),
        lt(transactions.occurredOn, nextMonthStart(monthKey)),
      ),
    )
    .groupBy(transactions.currency, transactions.type);
}

export interface CashflowTrendRow {
  monthKey: string;
  currency: string;
  type: LedgerTransactionType;
  totalMinor: number;
}

/**
 * Income and expense totals across a range of months, grouped by month and
 * currency, for the insights trend chart. `monthKeys` must be non-empty and
 * ascending; the range covers the first through the last month.
 */
export function cashflowTrendQuery(monthKeys: readonly string[]) {
  const first = monthKeys[0];
  const last = monthKeys[monthKeys.length - 1];
  return db
    .select({
      monthKey: sql<string>`substr(${transactions.occurredOn}, 1, 7)`.as('month_key'),
      currency: transactions.currency,
      type: transactions.type,
      totalMinor: sql<number>`SUM(${transactions.amountMinor})`.mapWith(Number),
    })
    .from(transactions)
    .where(
      and(
        isNull(transactions.deletedAt),
        inArray(transactions.type, ['expense', 'income']),
        gte(transactions.occurredOn, monthStart(first)),
        lt(transactions.occurredOn, nextMonthStart(last)),
      ),
    )
    .groupBy(sql`substr(${transactions.occurredOn}, 1, 7)`, transactions.currency, transactions.type);
}

/**
 * Every non-deleted transaction before a date, in date order, with just the
 * fields balance folding needs. Used for the net-worth trend.
 */
export function transactionsForTrendQuery(beforeDate: string) {
  return db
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
        lt(transactions.occurredOn, beforeDate),
      ),
    )
    .orderBy(asc(transactions.occurredOn));
}
