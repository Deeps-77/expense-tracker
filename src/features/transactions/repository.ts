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
import { randomUUID } from 'expo-crypto';

import { db } from '@/db/client';
import {
  categories,
  transactions,
  type Transaction,
} from '@/db/schema';
import {
  escapeLikePattern,
  type TransactionFilters,
  type TransactionSort,
} from '@/features/transactions/filters';
import { monthStart, nextMonthStart } from '@/lib/dates';

export interface NewTransactionInput {
  amountMinor: number;
  categoryId: string | null;
  occurredOn: string;
  note?: string | null;
  currency: string;
  type?: 'expense' | 'income';
}

export interface UpdateTransactionInput {
  amountMinor: number;
  categoryId: string | null;
  occurredOn: string;
  note?: string | null;
}

export async function addTransaction(
  input: NewTransactionInput,
): Promise<string> {
  const id = randomUUID();
  const now = Date.now();

  await db.insert(transactions).values({
    id,
    type: input.type ?? 'expense',
    amountMinor: input.amountMinor,
    currency: input.currency,
    categoryId: input.categoryId,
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
  await db
    .update(transactions)
    .set({
      amountMinor: input.amountMinor,
      categoryId: input.categoryId,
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

/**
 * Builds a live-queryable Drizzle select for expenses matching `filters`.
 * Screens pass this to `useLiveQuery` so SQL stays in the repository layer.
 */
export function transactionsQuery(filters: TransactionFilters = {}) {
  const conditions: SQL[] = [
    isNull(transactions.deletedAt),
    eq(transactions.type, 'expense'),
  ];

  if (filters.monthKey) {
    conditions.push(gte(transactions.occurredOn, monthStart(filters.monthKey)));
    conditions.push(
      lt(transactions.occurredOn, nextMonthStart(filters.monthKey)),
    );
  }

  if (filters.categoryIds && filters.categoryIds.length > 0) {
    conditions.push(inArray(transactions.categoryId, filters.categoryIds));
  }

  const trimmedSearch = filters.search?.trim();
  if (trimmedSearch) {
    const pattern = `%${escapeLikePattern(trimmedSearch)}%`;
    const searchMatch = or(
      sql`${transactions.note} LIKE ${pattern} ESCAPE '\\'`,
      sql`${categories.name} LIKE ${pattern} ESCAPE '\\'`,
    );
    if (searchMatch) {
      conditions.push(searchMatch);
    }
  }

  return db
    .select({
      id: transactions.id,
      amountMinor: transactions.amountMinor,
      currency: transactions.currency,
      occurredOn: transactions.occurredOn,
      note: transactions.note,
      categoryId: transactions.categoryId,
      categoryName: categories.name,
      categoryEmoji: categories.emoji,
      categoryColor: categories.color,
    })
    .from(transactions)
    .leftJoin(categories, eq(transactions.categoryId, categories.id))
    .where(and(...conditions))
    .orderBy(...orderByForSort(filters.sortBy));
}

export async function listTransactionsForMonth(monthKey: string) {
  return transactionsQuery({ monthKey });
}

export type TransactionListItem = Awaited<
  ReturnType<typeof listTransactionsForMonth>
>[number];
