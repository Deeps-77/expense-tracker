import Constants from 'expo-constants';
import { inArray } from 'drizzle-orm';

import { db } from '@/db/client';
import {
  accountOpeningBalances,
  accounts,
  budgetLimits,
  budgets,
  categories,
  goalContributions,
  savingsGoals,
  settings,
  statementImports,
  statementTemplates,
  transactions,
} from '@/db/schema';
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  PORTABLE_SETTING_KEYS,
  serializeBackupSnapshot,
  validateBackupSnapshot,
  type BackupData,
  type BackupSnapshot,
} from './snapshot';

/**
 * Reads every financial table, including soft-deleted rows. Only portable
 * preferences are read from `settings`; device-only settings (reminders, LLM
 * config/API keys, chat config, legacy local state) stay on the device.
 */
export function readBackupData(): BackupData {
  return {
    accounts: db.select().from(accounts).all(),
    accountOpeningBalances: db.select().from(accountOpeningBalances).all(),
    categories: db.select().from(categories).all(),
    statementTemplates: db.select().from(statementTemplates).all(),
    statementImports: db.select().from(statementImports).all(),
    transactions: db.select().from(transactions).all(),
    budgetLimits: db.select().from(budgetLimits).all(),
    savingsGoals: db.select().from(savingsGoals).all(),
    goalContributions: db.select().from(goalContributions).all(),
    budgets: db.select().from(budgets).all(),
    settings: db
      .select()
      .from(settings)
      .where(inArray(settings.key, [...PORTABLE_SETTING_KEYS]))
      .all(),
  };
}

export function createBackupSnapshot(): BackupSnapshot {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    appVersion: Constants.expoConfig?.version ?? '1.0.0',
    data: readBackupData(),
  };
}

export function serializeCurrentBackup(): string {
  return serializeBackupSnapshot(createBackupSnapshot());
}

const INSERT_CHUNK_SIZE = 50;

/**
 * Replaces all financial data and portable settings with the snapshot in one
 * synchronous SQLite transaction. Validation happens before anything is
 * deleted, and the foreign-key order keeps every reference valid throughout.
 * Non-portable settings and SecureStore values (PIN, Google auth) are untouched.
 */
export function applyBackupSnapshot(input: BackupSnapshot): void {
  const snapshot = validateBackupSnapshot(input);
  const data = snapshot.data;

  db.transaction((tx) => {
    // Children before parents.
    tx.delete(goalContributions).run();
    tx.delete(savingsGoals).run();
    tx.delete(transactions).run();
    tx.delete(budgetLimits).run();
    tx.delete(statementImports).run();
    tx.delete(statementTemplates).run();
    tx.delete(accountOpeningBalances).run();
    tx.delete(budgets).run();
    tx.delete(categories).run();
    tx.delete(accounts).run();
    tx.delete(settings)
      .where(inArray(settings.key, [...PORTABLE_SETTING_KEYS]))
      .run();

    const insertChunks = <T>(
      rows: T[],
      insert: (chunk: T[]) => void,
    ): void => {
      for (let index = 0; index < rows.length; index += INSERT_CHUNK_SIZE) {
        insert(rows.slice(index, index + INSERT_CHUNK_SIZE));
      }
    };

    // Parents before children, keeping original IDs, amounts, timestamps and
    // soft-delete tombstones exactly as stored in the backup.
    insertChunks(data.accounts, (chunk) => {
      tx.insert(accounts).values(chunk).run();
    });
    insertChunks(data.categories, (chunk) => {
      tx.insert(categories).values(chunk).run();
    });
    insertChunks(data.statementTemplates, (chunk) => {
      tx.insert(statementTemplates).values(chunk).run();
    });
    insertChunks(data.statementImports, (chunk) => {
      tx.insert(statementImports).values(chunk).run();
    });
    insertChunks(data.accountOpeningBalances, (chunk) => {
      tx.insert(accountOpeningBalances).values(chunk).run();
    });
    insertChunks(data.transactions, (chunk) => {
      tx.insert(transactions).values(chunk).run();
    });
    insertChunks(data.budgetLimits, (chunk) => {
      tx.insert(budgetLimits).values(chunk).run();
    });
    insertChunks(data.savingsGoals, (chunk) => {
      tx.insert(savingsGoals).values(chunk).run();
    });
    insertChunks(data.goalContributions, (chunk) => {
      tx.insert(goalContributions).values(chunk).run();
    });
    insertChunks(data.budgets, (chunk) => {
      tx.insert(budgets).values(chunk).run();
    });
    insertChunks(data.settings, (chunk) => {
      tx.insert(settings).values(chunk).run();
    });
  });
}
