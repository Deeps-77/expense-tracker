import { and, desc, eq, gte, isNull, lt } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import { db } from '@/db/client';
import { categories, transactions } from '@/db/schema';
import { monthStart, nextMonthStart } from '@/lib/dates';

export interface NewTransactionInput {
  amountMinor: number;
  categoryId: string | null;
  occurredOn: string;
  note?: string | null;
  currency: string;
  type?: 'expense' | 'income';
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

export async function softDeleteTransaction(id: string): Promise<void> {
  const now = Date.now();
  await db
    .update(transactions)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(transactions.id, id));
}

export async function listTransactionsForMonth(monthKey: string) {
  return db
    .select({
      id: transactions.id,
      amountMinor: transactions.amountMinor,
      currency: transactions.currency,
      occurredOn: transactions.occurredOn,
      note: transactions.note,
      categoryName: categories.name,
      categoryEmoji: categories.emoji,
      categoryColor: categories.color,
    })
    .from(transactions)
    .leftJoin(categories, eq(transactions.categoryId, categories.id))
    .where(
      and(
        isNull(transactions.deletedAt),
        eq(transactions.type, 'expense'),
        gte(transactions.occurredOn, monthStart(monthKey)),
        lt(transactions.occurredOn, nextMonthStart(monthKey)),
      ),
    )
    .orderBy(desc(transactions.occurredOn), desc(transactions.createdAt));
}

export type TransactionListItem = Awaited<
  ReturnType<typeof listTransactionsForMonth>
>[number];
