import { and, count, desc, eq, inArray, isNull, max } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import { db } from '@/db/client';
import {
  accountOpeningBalances,
  accounts,
  categories,
  statementImports,
  transactions,
} from '@/db/schema';
import {
  isAppliedCorrectionUnchanged,
  parseAppliedBalanceCorrections,
  type AppliedBalanceCorrection,
} from '@/features/statements/balanceCorrections';
import type {
  ExtractedExpense,
  NewCategorySpec,
  ParsedStatement,
  StatementBalanceAnchor,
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
  /**
   * Optional statement-derived balance anchors to apply alongside the import.
   * Only written when at least one new entry is imported.
   */
  balanceAnchors?: readonly StatementBalanceAnchor[];
}

export interface ImportStatementResult {
  importedCount: number;
  expenseCount: number;
  incomeCount: number;
  createdCategoriesCount: number;
  /** Selected rows already present in this account. */
  duplicateCount: number;
  importId: string;
  /** Statement balance anchors written by this import. */
  appliedBalanceCount: number;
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
      appliedBalanceCount: 0,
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

    // Corrections are opt-in, and only applied when this import actually adds
    // entries; re-importing only duplicates must not rewrite balances.
    const anchorsToApply =
      toInsert.length > 0 ? (options.balanceAnchors ?? []) : [];
    const appliedCorrections: AppliedBalanceCorrection[] = [];

    if (anchorsToApply.length > 0) {
      const existingAnchors = await tx
        .select({
          month: accountOpeningBalances.month,
          amountMinor: accountOpeningBalances.amountMinor,
          deletedAt: accountOpeningBalances.deletedAt,
        })
        .from(accountOpeningBalances)
        .where(
          and(
            eq(accountOpeningBalances.accountId, options.accountId),
            inArray(
              accountOpeningBalances.month,
              anchorsToApply.map((anchor) => anchor.month),
            ),
          ),
        );
      const existingByMonth = new Map(
        existingAnchors.map((row) => [row.month, row]),
      );

      for (const anchor of anchorsToApply) {
        const existing = existingByMonth.get(anchor.month);
        appliedCorrections.push({
          month: anchor.month,
          appliedAmountMinor: anchor.amountMinor,
          hadExisting: existing != null,
          previousAmountMinor: existing?.amountMinor ?? null,
          previousDeletedAt: existing?.deletedAt ?? null,
        });

        await tx
          .insert(accountOpeningBalances)
          .values({
            id: `aob_${options.accountId}_${anchor.month}`,
            accountId: options.accountId,
            month: anchor.month,
            amountMinor: anchor.amountMinor,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [
              accountOpeningBalances.accountId,
              accountOpeningBalances.month,
            ],
            set: {
              amountMinor: anchor.amountMinor,
              deletedAt: null,
              updatedAt: now,
            },
          });
      }
    }

    const diagnosticsPayload =
      options.diagnostics || appliedCorrections.length > 0
        ? JSON.stringify({
            ...(options.diagnostics ?? {}),
            ...(appliedCorrections.length > 0
              ? { balanceCorrections: appliedCorrections }
              : {}),
          })
        : null;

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
      diagnostics: diagnosticsPayload,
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
      appliedBalanceCount: appliedCorrections.length,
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
      diagnostics: statementImports.diagnostics,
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
      .select({
        id: statementImports.id,
        accountId: statementImports.accountId,
        diagnostics: statementImports.diagnostics,
        createdAt: statementImports.createdAt,
      })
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

    const corrections = parseAppliedBalanceCorrections(row.diagnostics);
    if (corrections.length > 0) {
      const currentAnchors = await tx
        .select({
          month: accountOpeningBalances.month,
          amountMinor: accountOpeningBalances.amountMinor,
          deletedAt: accountOpeningBalances.deletedAt,
          updatedAt: accountOpeningBalances.updatedAt,
        })
        .from(accountOpeningBalances)
        .where(
          and(
            eq(accountOpeningBalances.accountId, row.accountId),
            inArray(
              accountOpeningBalances.month,
              corrections.map((correction) => correction.month),
            ),
          ),
        );
      const currentByMonth = new Map(
        currentAnchors.map((anchor) => [anchor.month, anchor]),
      );

      for (const correction of corrections) {
        const current = currentByMonth.get(correction.month);
        // Leave anything the user edited or replaced after the import alone,
        // including a manual correction with the same anchor amount.
        if (
          !isAppliedCorrectionUnchanged(correction, current, row.createdAt)
        ) {
          continue;
        }
        if (correction.hadExisting) {
          await tx
            .update(accountOpeningBalances)
            .set({
              amountMinor:
                correction.previousAmountMinor ?? correction.appliedAmountMinor,
              deletedAt: correction.previousDeletedAt,
              updatedAt: now,
            })
            .where(
              and(
                eq(accountOpeningBalances.accountId, row.accountId),
                eq(accountOpeningBalances.month, correction.month),
              ),
            );
        } else {
          await tx
            .delete(accountOpeningBalances)
            .where(
              and(
                eq(accountOpeningBalances.accountId, row.accountId),
                eq(accountOpeningBalances.month, correction.month),
              ),
            );
        }
      }
    }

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
