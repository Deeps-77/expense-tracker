import { max } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import { db } from '@/db/client';
import { categories, transactions } from '@/db/schema';
import type {
  ExtractedExpense,
  NewCategorySpec,
} from '@/features/statements/types';

export interface ImportStatementResult {
  importedCount: number;
  createdCategoriesCount: number;
}

/**
 * Persists selected extracted expenses and any newly required categories in a
 * single SQLite transaction so partial imports cannot happen.
 */
export async function importStatementExpenses(
  expenses: readonly ExtractedExpense[],
  newCategories: readonly NewCategorySpec[],
): Promise<ImportStatementResult> {
  const selected = expenses.filter((item) => item.selected);
  if (selected.length === 0) {
    return { importedCount: 0, createdCategoriesCount: 0 };
  }

  // Only create new categories that are actually referenced by selected rows.
  const neededNewKeys = new Set(
    selected
      .map((item) => item.pendingCategoryKey)
      .filter((key): key is string => Boolean(key)),
  );
  const categoriesToCreate = newCategories.filter((cat) =>
    neededNewKeys.has(cat.tempKey),
  );

  return db.transaction(async (tx) => {
    const now = Date.now();
    const keyToCategoryId = new Map<string, string>();

    if (categoriesToCreate.length > 0) {
      const [highest] = await tx
        .select({ sortOrder: max(categories.sortOrder) })
        .from(categories);
      let nextOrder = (highest?.sortOrder ?? -1) + 1;

      for (const spec of categoriesToCreate) {
        const id = randomUUID();
        await tx.insert(categories).values({
          id,
          name: spec.name.trim(),
          emoji: spec.emoji,
          color: spec.color,
          sortOrder: nextOrder++,
          createdAt: now,
          updatedAt: now,
        });
        keyToCategoryId.set(spec.tempKey, id);
      }
    }

    await tx.insert(transactions).values(
      selected.map((item) => {
        const resolvedCategoryId =
          item.categoryId ??
          (item.pendingCategoryKey
            ? (keyToCategoryId.get(item.pendingCategoryKey) ?? null)
            : null);

        return {
          id: randomUUID(),
          type: 'expense' as const,
          amountMinor: item.amountMinor,
          currency: item.currency,
          categoryId: resolvedCategoryId,
          occurredOn: item.occurredOn,
          note: item.note.trim() || null,
          createdAt: now,
          updatedAt: now,
        };
      }),
    );

    return {
      importedCount: selected.length,
      createdCategoriesCount: categoriesToCreate.length,
    };
  });
}
