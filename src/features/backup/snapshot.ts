import type {
  Account,
  AccountOpeningBalance,
  Budget,
  BudgetLimit,
  Category,
  GoalContribution,
  SavingsGoal,
  Setting,
  StatementImport,
  StatementTemplate,
  Transaction,
} from '@/db/schema';
import { isCurrencyCode } from '@/lib/constants';

export const BACKUP_FORMAT = 'expense-tracker-backup';
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;

/** Preferences that travel with financial data. Device-only settings never do. */
export const PORTABLE_SETTING_KEYS = ['currency'] as const;

export interface BackupData {
  accounts: Account[];
  accountOpeningBalances: AccountOpeningBalance[];
  categories: Category[];
  statementTemplates: StatementTemplate[];
  statementImports: StatementImport[];
  transactions: Transaction[];
  budgetLimits: BudgetLimit[];
  savingsGoals: SavingsGoal[];
  goalContributions: GoalContribution[];
  budgets: Budget[];
  settings: Setting[];
}

export interface BackupSnapshot {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  appVersion: string;
  data: BackupData;
}

export interface BackupSummary {
  accounts: number;
  categories: number;
  transactions: number;
  budgetLimits: number;
  budgets: number;
  savingsGoals: number;
  goalContributions: number;
  statementImports: number;
  statementTemplates: number;
  settings: number;
}

export class BackupValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupValidationError';
  }
}

const ACCOUNT_TYPES = [
  'bank',
  'cash',
  'credit_card',
  'wallet',
  'investment',
  'loan',
] as const;
const TRANSACTION_TYPES = [
  'expense',
  'income',
  'transfer',
  'investment',
  'adjustment',
] as const;
const TRANSACTION_STATUSES = ['cleared', 'pending'] as const;
const STATEMENT_FORMATS = ['csv', 'excel', 'pdf'] as const;
const GOAL_STATUSES = ['active', 'achieved', 'archived'] as const;

/** UTF-8 byte length without relying on Node's Buffer or TextEncoder. */
export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (
      code >= 0xd800 &&
      code <= 0xdbff &&
      index + 1 < value.length
    ) {
      const next = value.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        index += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

export function serializeBackupSnapshot(snapshot: BackupSnapshot): string {
  return JSON.stringify(snapshot);
}

export function parseBackupJson(raw: string): BackupSnapshot {
  if (utf8ByteLength(raw) > MAX_BACKUP_BYTES) {
    throw new BackupValidationError(
      'Backup file is too large (maximum 10 MB).',
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw new BackupValidationError('Backup file is not valid JSON.');
  }
  return validateBackupSnapshot(parsed);
}

export function summarizeBackup(snapshot: BackupSnapshot): BackupSummary {
  return {
    accounts: snapshot.data.accounts.length,
    categories: snapshot.data.categories.length,
    transactions: snapshot.data.transactions.length,
    budgetLimits: snapshot.data.budgetLimits.length,
    budgets: snapshot.data.budgets.length,
    savingsGoals: snapshot.data.savingsGoals.length,
    goalContributions: snapshot.data.goalContributions.length,
    statementImports: snapshot.data.statementImports.length,
    statementTemplates: snapshot.data.statementTemplates.length,
    settings: snapshot.data.settings.length,
  };
}

function fail(path: string, message: string): never {
  throw new BackupValidationError(`${path}: ${message}`);
}

function asRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(path, 'must be an object.');
  }
  return value as Record<string, unknown>;
}

function asArray(
  record: Record<string, unknown>,
  key: string,
  path: string,
): unknown[] {
  const value = record[key];
  if (!Array.isArray(value)) {
    fail(`${path}.${key}`, 'must be an array.');
  }
  return value;
}

interface TextOptions {
  allowEmpty?: boolean;
  maxLength?: number;
}

function textField(
  record: Record<string, unknown>,
  key: string,
  path: string,
  options: TextOptions = {},
): string {
  const value = record[key];
  const { allowEmpty = false, maxLength = 1_000_000 } = options;
  if (typeof value !== 'string') {
    fail(`${path}.${key}`, 'must be text.');
  }
  if (!allowEmpty && value.length === 0) {
    fail(`${path}.${key}`, 'must not be empty.');
  }
  if (value.length > maxLength) {
    fail(`${path}.${key}`, 'is too long.');
  }
  return value;
}

function nullableTextField(
  record: Record<string, unknown>,
  key: string,
  path: string,
  options: TextOptions = {},
): string | null {
  if (record[key] === null) {
    return null;
  }
  return textField(record, key, path, options);
}

function booleanField(
  record: Record<string, unknown>,
  key: string,
  path: string,
): boolean {
  const value = record[key];
  if (typeof value !== 'boolean') {
    fail(`${path}.${key}`, 'must be true or false.');
  }
  return value;
}

interface IntegerOptions {
  min?: number;
}

function integerField(
  record: Record<string, unknown>,
  key: string,
  path: string,
  options: IntegerOptions = {},
): number {
  const value = record[key];
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value)
  ) {
    fail(`${path}.${key}`, 'must be a whole number.');
  }
  if (options.min !== undefined && value < options.min) {
    fail(`${path}.${key}`, `must be at least ${options.min}.`);
  }
  return value;
}

function nullableIntegerField(
  record: Record<string, unknown>,
  key: string,
  path: string,
  options: IntegerOptions = {},
): number | null {
  if (record[key] === null) {
    return null;
  }
  return integerField(record, key, path, options);
}

function enumField<T extends string>(
  record: Record<string, unknown>,
  key: string,
  path: string,
  allowed: readonly T[],
): T {
  const value = record[key];
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    fail(`${path}.${key}`, `must be one of: ${allowed.join(', ')}.`);
  }
  return value as T;
}

function currencyField(
  record: Record<string, unknown>,
  key: string,
  path: string,
): string {
  const value = textField(record, key, path, { maxLength: 12 });
  if (!isCurrencyCode(value)) {
    fail(`${path}.${key}`, 'must be a supported currency code.');
  }
  return value;
}

function monthField(
  record: Record<string, unknown>,
  key: string,
  path: string,
): string {
  const value = textField(record, key, path, { maxLength: 7 });
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
    fail(`${path}.${key}`, 'must be a YYYY-MM month key.');
  }
  return value;
}

function isValidDateKey(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 9999 || month < 1 || month > 12) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function dateKeyField(
  record: Record<string, unknown>,
  key: string,
  path: string,
): string {
  const value = textField(record, key, path, { maxLength: 10 });
  if (!isValidDateKey(value)) {
    fail(`${path}.${key}`, 'must be a valid YYYY-MM-DD date.');
  }
  return value;
}

function nullableDateKeyField(
  record: Record<string, unknown>,
  key: string,
  path: string,
): string | null {
  if (record[key] === null) {
    return null;
  }
  return dateKeyField(record, key, path);
}

function idField(record: Record<string, unknown>, path: string): string {
  return textField(record, 'id', path, { maxLength: 200 });
}

function timestampField(
  record: Record<string, unknown>,
  key: string,
  path: string,
): number {
  return integerField(record, key, path, { min: 0 });
}

function deletedAtField(
  record: Record<string, unknown>,
  path: string,
): number | null {
  return nullableIntegerField(record, 'deletedAt', path, { min: 0 });
}

function assertNoDuplicates(
  keys: string[],
  path: string,
  label: string,
): void {
  const seen = new Set<string>();
  for (const key of keys) {
    if (seen.has(key)) {
      fail(path, `contains duplicate ${label}: ${JSON.stringify(key)}.`);
    }
    seen.add(key);
  }
}

function validateData(value: unknown): BackupData {
  const data = asRecord(value, 'backup.data');

  const accounts: Account[] = asArray(data, 'accounts', 'backup.data').map(
    (item, index) => {
      const path = `backup.data.accounts[${index}]`;
      const row = asRecord(item, path);
      return {
        id: idField(row, path),
        name: textField(row, 'name', path, { maxLength: 200 }),
        type: enumField(row, 'type', path, ACCOUNT_TYPES),
        isLiability: booleanField(row, 'isLiability', path),
        institution: nullableTextField(row, 'institution', path, {
          maxLength: 200,
        }),
        currency: currencyField(row, 'currency', path),
        openingBalanceMinor: integerField(row, 'openingBalanceMinor', path),
        openingBalanceDate: nullableDateKeyField(
          row,
          'openingBalanceDate',
          path,
        ),
        creditLimitMinor: nullableIntegerField(
          row,
          'creditLimitMinor',
          path,
        ),
        icon: textField(row, 'icon', path, { maxLength: 64 }),
        color: textField(row, 'color', path, { maxLength: 32 }),
        sortOrder: integerField(row, 'sortOrder', path),
        archived: booleanField(row, 'archived', path),
        createdAt: timestampField(row, 'createdAt', path),
        updatedAt: timestampField(row, 'updatedAt', path),
        deletedAt: deletedAtField(row, path),
      };
    },
  );

  const accountOpeningBalances: AccountOpeningBalance[] = asArray(
    data,
    'accountOpeningBalances',
    'backup.data',
  ).map((item, index) => {
    const path = `backup.data.accountOpeningBalances[${index}]`;
    const row = asRecord(item, path);
    return {
      id: idField(row, path),
      accountId: textField(row, 'accountId', path, { maxLength: 200 }),
      month: monthField(row, 'month', path),
      amountMinor: integerField(row, 'amountMinor', path),
      createdAt: timestampField(row, 'createdAt', path),
      updatedAt: timestampField(row, 'updatedAt', path),
      deletedAt: deletedAtField(row, path),
    };
  });

  const categories: Category[] = asArray(
    data,
    'categories',
    'backup.data',
  ).map((item, index) => {
    const path = `backup.data.categories[${index}]`;
    const row = asRecord(item, path);
    return {
      id: idField(row, path),
      name: textField(row, 'name', path, { maxLength: 200 }),
      emoji: textField(row, 'emoji', path, { maxLength: 64 }),
      color: textField(row, 'color', path, { maxLength: 32 }),
      sortOrder: integerField(row, 'sortOrder', path),
      createdAt: timestampField(row, 'createdAt', path),
      updatedAt: timestampField(row, 'updatedAt', path),
      deletedAt: deletedAtField(row, path),
    };
  });

  const statementTemplates: StatementTemplate[] = asArray(
    data,
    'statementTemplates',
    'backup.data',
  ).map((item, index) => {
    const path = `backup.data.statementTemplates[${index}]`;
    const row = asRecord(item, path);
    const mapping = textField(row, 'mapping', path, {
      maxLength: 500_000,
    });
    try {
      JSON.parse(mapping);
    } catch {
      fail(`${path}.mapping`, 'must be valid JSON.');
    }
    return {
      id: idField(row, path),
      accountId: nullableTextField(row, 'accountId', path, {
        maxLength: 200,
      }),
      name: textField(row, 'name', path, { maxLength: 200 }),
      fingerprint: textField(row, 'fingerprint', path, {
        maxLength: 500,
      }),
      mapping,
      createdAt: timestampField(row, 'createdAt', path),
      updatedAt: timestampField(row, 'updatedAt', path),
      deletedAt: deletedAtField(row, path),
    };
  });

  const statementImports: StatementImport[] = asArray(
    data,
    'statementImports',
    'backup.data',
  ).map((item, index) => {
    const path = `backup.data.statementImports[${index}]`;
    const row = asRecord(item, path);
    return {
      id: idField(row, path),
      accountId: textField(row, 'accountId', path, { maxLength: 200 }),
      fileName: textField(row, 'fileName', path, { maxLength: 500 }),
      format: enumField(row, 'format', path, STATEMENT_FORMATS),
      templateId: nullableTextField(row, 'templateId', path, {
        maxLength: 200,
      }),
      pageCount: nullableIntegerField(row, 'pageCount', path, { min: 0 }),
      rowCount: integerField(row, 'rowCount', path, { min: 0 }),
      importedCount: integerField(row, 'importedCount', path, { min: 0 }),
      skippedCount: integerField(row, 'skippedCount', path, { min: 0 }),
      diagnostics: nullableTextField(row, 'diagnostics', path, {
        allowEmpty: true,
        maxLength: 500_000,
      }),
      createdAt: timestampField(row, 'createdAt', path),
      updatedAt: timestampField(row, 'updatedAt', path),
      deletedAt: deletedAtField(row, path),
    };
  });

  const transactions: Transaction[] = asArray(
    data,
    'transactions',
    'backup.data',
  ).map((item, index) => {
    const path = `backup.data.transactions[${index}]`;
    const row = asRecord(item, path);
    return {
      id: idField(row, path),
      accountId: textField(row, 'accountId', path, { maxLength: 200 }),
      type: enumField(row, 'type', path, TRANSACTION_TYPES),
      amountMinor: integerField(row, 'amountMinor', path, { min: 1 }),
      currency: currencyField(row, 'currency', path),
      categoryId: nullableTextField(row, 'categoryId', path, {
        maxLength: 200,
      }),
      transferAccountId: nullableTextField(row, 'transferAccountId', path, {
        maxLength: 200,
      }),
      refNumber: nullableTextField(row, 'refNumber', path, {
        maxLength: 500,
      }),
      statementImportId: nullableTextField(row, 'statementImportId', path, {
        maxLength: 200,
      }),
      fingerprint: nullableTextField(row, 'fingerprint', path, {
        maxLength: 1000,
      }),
      status: enumField(row, 'status', path, TRANSACTION_STATUSES),
      occurredOn: dateKeyField(row, 'occurredOn', path),
      note: nullableTextField(row, 'note', path, {
        allowEmpty: true,
        maxLength: 100_000,
      }),
      createdAt: timestampField(row, 'createdAt', path),
      updatedAt: timestampField(row, 'updatedAt', path),
      deletedAt: deletedAtField(row, path),
    };
  });

  const budgetLimits: BudgetLimit[] = asArray(
    data,
    'budgetLimits',
    'backup.data',
  ).map((item, index) => {
    const path = `backup.data.budgetLimits[${index}]`;
    const row = asRecord(item, path);
    return {
      id: idField(row, path),
      month: monthField(row, 'month', path),
      accountId: nullableTextField(row, 'accountId', path, {
        maxLength: 200,
      }),
      categoryId: nullableTextField(row, 'categoryId', path, {
        maxLength: 200,
      }),
      scopeKey: textField(row, 'scopeKey', path, { maxLength: 500 }),
      amountMinor: integerField(row, 'amountMinor', path, { min: 1 }),
      currency: currencyField(row, 'currency', path),
      rollover: booleanField(row, 'rollover', path),
      createdAt: timestampField(row, 'createdAt', path),
      updatedAt: timestampField(row, 'updatedAt', path),
      deletedAt: deletedAtField(row, path),
    };
  });

  const savingsGoals: SavingsGoal[] = asArray(
    data,
    'savingsGoals',
    'backup.data',
  ).map((item, index) => {
    const path = `backup.data.savingsGoals[${index}]`;
    const row = asRecord(item, path);
    return {
      id: idField(row, path),
      name: textField(row, 'name', path, { maxLength: 200 }),
      targetMinor: integerField(row, 'targetMinor', path),
      currency: currencyField(row, 'currency', path),
      accountId: nullableTextField(row, 'accountId', path, {
        maxLength: 200,
      }),
      targetDate: nullableDateKeyField(row, 'targetDate', path),
      isEmergency: booleanField(row, 'isEmergency', path),
      emoji: textField(row, 'emoji', path, { maxLength: 64 }),
      color: textField(row, 'color', path, { maxLength: 32 }),
      status: enumField(row, 'status', path, GOAL_STATUSES),
      createdAt: timestampField(row, 'createdAt', path),
      updatedAt: timestampField(row, 'updatedAt', path),
      deletedAt: deletedAtField(row, path),
    };
  });

  const goalContributions: GoalContribution[] = asArray(
    data,
    'goalContributions',
    'backup.data',
  ).map((item, index) => {
    const path = `backup.data.goalContributions[${index}]`;
    const row = asRecord(item, path);
    return {
      id: idField(row, path),
      goalId: textField(row, 'goalId', path, { maxLength: 200 }),
      amountMinor: integerField(row, 'amountMinor', path),
      occurredOn: dateKeyField(row, 'occurredOn', path),
      note: nullableTextField(row, 'note', path, {
        allowEmpty: true,
        maxLength: 100_000,
      }),
      createdAt: timestampField(row, 'createdAt', path),
      updatedAt: timestampField(row, 'updatedAt', path),
      deletedAt: deletedAtField(row, path),
    };
  });

  const budgets: Budget[] = asArray(data, 'budgets', 'backup.data').map(
    (item, index) => {
      const path = `backup.data.budgets[${index}]`;
      const row = asRecord(item, path);
      return {
        month: monthField(row, 'month', path),
        amountMinor: integerField(row, 'amountMinor', path),
        currency: currencyField(row, 'currency', path),
        createdAt: timestampField(row, 'createdAt', path),
        updatedAt: timestampField(row, 'updatedAt', path),
        deletedAt: deletedAtField(row, path),
      };
    },
  );

  const settings: Setting[] = asArray(data, 'settings', 'backup.data').map(
    (item, index) => {
      const path = `backup.data.settings[${index}]`;
      const row = asRecord(item, path);
      const key = enumField(row, 'key', path, PORTABLE_SETTING_KEYS);
      const settingValue = textField(row, 'value', path, {
        allowEmpty: false,
        maxLength: 1000,
      });
      if (key === 'currency' && !isCurrencyCode(settingValue)) {
        fail(`${path}.value`, 'must be a supported currency code.');
      }
      return { key, value: settingValue };
    },
  );

  assertNoDuplicates(
    accounts.map((row) => row.id),
    'backup.data.accounts',
    'account id',
  );
  assertNoDuplicates(
    accountOpeningBalances.map((row) => row.id),
    'backup.data.accountOpeningBalances',
    'opening balance id',
  );
  assertNoDuplicates(
    accountOpeningBalances.map((row) => `${row.accountId}\u0000${row.month}`),
    'backup.data.accountOpeningBalances',
    'account/month pair',
  );
  assertNoDuplicates(
    categories.map((row) => row.id),
    'backup.data.categories',
    'category id',
  );
  assertNoDuplicates(
    statementTemplates.map((row) => row.id),
    'backup.data.statementTemplates',
    'template id',
  );
  assertNoDuplicates(
    statementImports.map((row) => row.id),
    'backup.data.statementImports',
    'import id',
  );
  assertNoDuplicates(
    transactions.map((row) => row.id),
    'backup.data.transactions',
    'transaction id',
  );
  assertNoDuplicates(
    budgetLimits.map((row) => row.id),
    'backup.data.budgetLimits',
    'budget limit id',
  );
  assertNoDuplicates(
    budgetLimits.map((row) => row.scopeKey),
    'backup.data.budgetLimits',
    'scope key',
  );
  assertNoDuplicates(
    savingsGoals.map((row) => row.id),
    'backup.data.savingsGoals',
    'goal id',
  );
  assertNoDuplicates(
    goalContributions.map((row) => row.id),
    'backup.data.goalContributions',
    'contribution id',
  );
  assertNoDuplicates(
    budgets.map((row) => row.month),
    'backup.data.budgets',
    'month',
  );
  assertNoDuplicates(
    settings.map((row) => row.key),
    'backup.data.settings',
    'setting key',
  );

  const accountIds = new Set(accounts.map((row) => row.id));
  const categoryIds = new Set(categories.map((row) => row.id));
  const templateIds = new Set(statementTemplates.map((row) => row.id));
  const importIds = new Set(statementImports.map((row) => row.id));
  const goalIds = new Set(savingsGoals.map((row) => row.id));

  accountOpeningBalances.forEach((row, index) => {
    if (!accountIds.has(row.accountId)) {
      fail(
        `backup.data.accountOpeningBalances[${index}].accountId`,
        'references a missing account.',
      );
    }
  });
  statementTemplates.forEach((row, index) => {
    if (row.accountId !== null && !accountIds.has(row.accountId)) {
      fail(
        `backup.data.statementTemplates[${index}].accountId`,
        'references a missing account.',
      );
    }
  });
  statementImports.forEach((row, index) => {
    if (!accountIds.has(row.accountId)) {
      fail(
        `backup.data.statementImports[${index}].accountId`,
        'references a missing account.',
      );
    }
    if (row.templateId !== null && !templateIds.has(row.templateId)) {
      fail(
        `backup.data.statementImports[${index}].templateId`,
        'references a missing statement template.',
      );
    }
  });
  transactions.forEach((row, index) => {
    if (!accountIds.has(row.accountId)) {
      fail(
        `backup.data.transactions[${index}].accountId`,
        'references a missing account.',
      );
    }
    if (row.categoryId !== null && !categoryIds.has(row.categoryId)) {
      fail(
        `backup.data.transactions[${index}].categoryId`,
        'references a missing category.',
      );
    }
    if (
      row.transferAccountId !== null &&
      !accountIds.has(row.transferAccountId)
    ) {
      fail(
        `backup.data.transactions[${index}].transferAccountId`,
        'references a missing account.',
      );
    }
    if (
      row.statementImportId !== null &&
      !importIds.has(row.statementImportId)
    ) {
      fail(
        `backup.data.transactions[${index}].statementImportId`,
        'references a missing statement import.',
      );
    }
  });
  budgetLimits.forEach((row, index) => {
    if (row.accountId !== null && !accountIds.has(row.accountId)) {
      fail(
        `backup.data.budgetLimits[${index}].accountId`,
        'references a missing account.',
      );
    }
    if (row.categoryId !== null && !categoryIds.has(row.categoryId)) {
      fail(
        `backup.data.budgetLimits[${index}].categoryId`,
        'references a missing category.',
      );
    }
  });
  savingsGoals.forEach((row, index) => {
    if (row.accountId !== null && !accountIds.has(row.accountId)) {
      fail(
        `backup.data.savingsGoals[${index}].accountId`,
        'references a missing account.',
      );
    }
  });
  goalContributions.forEach((row, index) => {
    if (!goalIds.has(row.goalId)) {
      fail(
        `backup.data.goalContributions[${index}].goalId`,
        'references a missing savings goal.',
      );
    }
  });

  return {
    accounts,
    accountOpeningBalances,
    categories,
    statementTemplates,
    statementImports,
    transactions,
    budgetLimits,
    savingsGoals,
    goalContributions,
    budgets,
    settings,
  };
}

export function validateBackupSnapshot(value: unknown): BackupSnapshot {
  const root = asRecord(value, 'backup');
  if (root.format !== BACKUP_FORMAT) {
    fail('backup.format', 'is not an Expense Tracker backup.');
  }
  if (root.version !== BACKUP_VERSION) {
    fail(
      'backup.version',
      `is not supported by this version of the app (expected ${BACKUP_VERSION}).`,
    );
  }
  const exportedAt = textField(root, 'exportedAt', 'backup', {
    maxLength: 64,
  });
  if (Number.isNaN(Date.parse(exportedAt))) {
    fail('backup.exportedAt', 'must be an ISO date-time string.');
  }
  const appVersion = textField(root, 'appVersion', 'backup', {
    maxLength: 64,
  });
  const data = validateData(root.data);
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt,
    appVersion,
    data,
  };
}
