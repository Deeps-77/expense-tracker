import { and, count, desc, eq, inArray, isNull, max } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import { db } from '@/db/client';
import {
  accounts,
  categories,
  statementImports,
  transactions,
} from '@/db/schema';
import type {
  ExtractedExpense,
  NewCategorySpec,
  ParsedStatement,
} from '@/features/statements/types';
import { transactionFingerprint } from '@/features/statements/fingerprint';

export interface ImportStatementOptions {
  accountId: string;
  fileName: string;
  format: ParsedStatement['format'];
  /** Template that produced the mapping, when one was applied or saved. */
  templateId?: string | null;
  /** Total rows the parser produced, before selection. */
  rowCount: number;
  /** Rows the parser skipped as invalid. */
  parserSkippedRows?: number;
  diagnostics?: ParsedStatement['pdfDiagnostics'];
}

export interface ImportStatementResult {
  importedCount: number;
  expenseCount: number;
  incomeCount: number;
  createdCategoriesCount: number;
  /** Selected rows already present in this account. */
  duplicateCount: number;
  importId: string;
}

/**
 * Persists selected extracted expenses, any newly required categories, and an
 * import-history row in a single SQLite transaction.
 *
 * Imported rows store a fingerprint (date + amount + normalised text). Re-
 * importing the same statement skips rows that are already in the account.
 * The account's currency is authoritative; a statement never mixes currencies
 * inside one account.
 */
export async function importStatementExpenses(
  expenses: readonly ExtractedExpense[],
  newCategories: readonly NewCategorySpec[],
  options: ImportStatementOptions,
): Promise<ImportStatementResult> {
  const selected = expenses.filter((item) => item.selected);
  const [account] = await db
    .select({ currency: accounts.currency })
    .from(accounts)
    .where(and(eq(accounts.id, options.accountId), eq(accounts.archived, false)))
    .limit(1);

  if (!account) {
    throw new Error('Choose an account before importing.');
  }

  if (selected.length === 0) {
    return {
      importedCount: 0,
      expenseCount: 0,
      incomeCount: 0,
      createdCategoriesCount: 0,
      duplicateCount: 0,
      importId: '',
    };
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

  const fingerprinted = selected.map((item) => ({
    item,
    fingerprint: transactionFingerprint(
      item.occurredOn,
      item.amountMinor,
      item.note,
      item.type,
    ),
  }));

  const dateKeys = Array.from(
    new Set(fingerprinted.map((entry) => entry.item.occurredOn)),
  );

  const existing = await db
    .select({ fingerprint: transactions.fingerprint })
    .from(transactions)
    .where(
      and(
        eq(transactions.accountId, options.accountId),
        isNull(transactions.deletedAt),
        inArray(transactions.occurredOn, dateKeys),
        inArray(
          transactions.fingerprint,
          fingerprinted.map((entry) => entry.fingerprint),
        ),
      ),
    );

  const existingFingerprints = new Set(
    existing
      .map((row) => row.fingerprint)
      .filter((value): value is string => Boolean(value)),
  );

  const seen = new Set<string>();
  const toInsert = fingerprinted.filter(({ fingerprint }) => {
    if (existingFingerprints.has(fingerprint) || seen.has(fingerprint)) {
      return false;
    }
    seen.add(fingerprint);
    return true;
  });

  const duplicateCount = fingerprinted.length - toInsert.length;

  return db.transaction(async (tx) => {
    const now = Date.now();
    const importId = randomUUID();

    await tx.insert(statementImports).values({
      id: importId,
      accountId: options.accountId,
      fileName: options.fileName,
      format: options.format,
      templateId: options.templateId ?? null,
      pageCount: options.diagnostics?.pageCount ?? null,
      rowCount: options.rowCount,
      importedCount: toInsert.length,
      skippedCount: duplicateCount + (options.parserSkippedRows ?? 0),
      diagnostics: options.diagnostics
        ? JSON.stringify(options.diagnostics)
        : null,
      createdAt: now,
      updatedAt: now,
    });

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

    if (toInsert.length > 0) {
      await tx.insert(transactions).values(
        toInsert.map(({ item, fingerprint }) => {
          const resolvedCategoryId =
            item.categoryId ??
            (item.pendingCategoryKey
              ? (keyToCategoryId.get(item.pendingCategoryKey) ?? null)
              : null);

          return {
            id: randomUUID(),
            accountId: options.accountId,
            type: item.type === 'income' ? ('income' as const) : ('expense' as const),
            amountMinor: item.amountMinor,
            currency: account.currency,
            categoryId: resolvedCategoryId,
            statementImportId: importId,
            fingerprint,
            status: 'cleared' as const,
            occurredOn: item.occurredOn,
            note: item.note.trim() || null,
            createdAt: now,
            updatedAt: now,
          };
        }),
      );
    }

    return {
      importedCount: toInsert.length,
      expenseCount: toInsert.filter(({ item }) => item.type === 'expense').length,
      incomeCount: toInsert.filter(({ item }) => item.type === 'income').length,
      createdCategoriesCount: categoriesToCreate.length,
      duplicateCount,
      importId,
    };
  });
}

/** Recent imports with their destination account, newest first. */
export function statementImportsQuery(limit = 50) {
  return db
    .select({
      id: statementImports.id,
      accountId: statementImports.accountId,
      accountName: accounts.name,
      accountIcon: accounts.icon,
      accountColor: accounts.color,
      fileName: statementImports.fileName,
      format: statementImports.format,
      pageCount: statementImports.pageCount,
      rowCount: statementImports.rowCount,
      importedCount: statementImports.importedCount,
      skippedCount: statementImports.skippedCount,
      createdAt: statementImports.createdAt,
    })
    .from(statementImports)
    .leftJoin(accounts, eq(statementImports.accountId, accounts.id))
    .where(isNull(statementImports.deletedAt))
    .orderBy(desc(statementImports.createdAt))
    .limit(limit);
}

export type StatementImportListItem = Awaited<
  ReturnType<typeof statementImportsQuery>
>[number];

/**
 * Reverses an import: soft-deletes the entries it created and marks the history
 * row as undone. Entries are matched by `statement_import_id`, so rows the user
 * edited after import are removed too; the confirmation in the UI says so.
 *
 * Returns how many entries were removed.
 */
export async function undoStatementImport(
  importId: string,
): Promise<number> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ id: statementImports.id, accountId: statementImports.accountId })
      .from(statementImports)
      .where(
        and(
          eq(statementImports.id, importId),
          isNull(statementImports.deletedAt),
        ),
      )
      .limit(1);

    if (!row) {
      throw new Error('This import has already been undone.');
    }

    const [usage] = await tx
      .select({ entryCount: count() })
      .from(transactions)
      .where(
        and(
          eq(transactions.statementImportId, importId),
          isNull(transactions.deletedAt),
        ),
      );
    const entryCount = usage?.entryCount ?? 0;
    const now = Date.now();

    if (entryCount > 0) {
      await tx
        .update(transactions)
        .set({ deletedAt: now, updatedAt: now })
        .where(
          and(
            eq(transactions.statementImportId, importId),
            isNull(transactions.deletedAt),
          ),
        );
    }

    await tx
      .update(statementImports)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(statementImports.id, importId));

    return entryCount;
  });
}
