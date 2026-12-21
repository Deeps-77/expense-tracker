import {
  and,
  asc,
  eq,
  gte,
  isNull,
  lt,
  type SQL,
} from 'drizzle-orm';

import { db } from '@/db/client';
import { categories, transactions } from '@/db/schema';
import { monthStart, nextMonthStart } from '@/lib/dates';

export type ExportTransactionType =
  | 'expense'
  | 'income'
  | 'transfer'
  | 'investment'
  | 'adjustment';

export interface ExportTransaction {
  occurredOn: string;
  type: ExportTransactionType;
  categoryName: string | null;
  amountMinor: number;
  currency: string;
  note: string | null;
}

/**
 * One-shot export query (not a live query). Includes expenses and income and
 * keeps deleted categories attached so historical labels survive export.
 */
export async function listTransactionsForExport(
  monthKey: string | null,
): Promise<ExportTransaction[]> {
  const conditions: SQL[] = [isNull(transactions.deletedAt)];

  if (monthKey) {
    conditions.push(gte(transactions.occurredOn, monthStart(monthKey)));
    conditions.push(
      lt(transactions.occurredOn, nextMonthStart(monthKey)),
    );
  }

  return db
    .select({
      occurredOn: transactions.occurredOn,
      type: transactions.type,
      categoryName: categories.name,
      amountMinor: transactions.amountMinor,
      currency: transactions.currency,
      note: transactions.note,
    })
    .from(transactions)
    .leftJoin(categories, eq(transactions.categoryId, categories.id))
    .where(and(...conditions))
    .orderBy(asc(transactions.occurredOn), asc(transactions.createdAt));
}
