import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

/**
 * Sync-readiness rules for every table:
 * - IDs are client-generated UUIDs (never AUTOINCREMENT).
 * - Deletes are soft (`deleted_at`), so a delete can be replicated.
 * - `updated_at` is epoch ms and changes on every write.
 * All reads must filter `deleted_at IS NULL`.
 *
 * Money is always stored as integer minor units.
 */

/**
 * Default account created by migration 0001 so existing transactions keep a
 * valid owner. Every write sets `account_id` explicitly; the column default
 * only exists to make the column-addition migration safe.
 */
export const DEFAULT_ACCOUNT_ID = 'acc_main';

export const accounts = sqliteTable(
  'accounts',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    /** bank | cash | credit_card | wallet | investment | loan */
    type: text('type', {
      enum: ['bank', 'cash', 'credit_card', 'wallet', 'investment', 'loan'],
    })
      .notNull()
      .default('bank'),
    /** True for credit cards and loans: liabilities subtract from net worth. */
    isLiability: integer('is_liability', { mode: 'boolean' })
      .notNull()
      .default(false),
    institution: text('institution'),
    currency: text('currency').notNull().default('INR'),
    openingBalanceMinor: integer('opening_balance_minor')
      .notNull()
      .default(0),
    /** Optional "YYYY-MM-DD" date from which openingBalanceMinor applies. */
    openingBalanceDate: text('opening_balance_date'),
    /** Optional credit limit for cards, in minor units. */
    creditLimitMinor: integer('credit_limit_minor'),
    icon: text('icon').notNull().default('🏦'),
    color: text('color').notNull().default('#2563EB'),
    sortOrder: integer('sort_order').notNull().default(0),
    archived: integer('archived', { mode: 'boolean' })
      .notNull()
      .default(false),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (table) => [
    index('accounts_sort_order_idx').on(table.sortOrder),
    check(
      'accounts_type_valid',
      sql`${table.type} IN ('bank', 'cash', 'credit_card', 'wallet', 'investment', 'loan')`,
    ),
  ],
);

export const accountOpeningBalances = sqliteTable(
  'account_opening_balances',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id),
    /** Calendar month key "YYYY-MM". */
    month: text('month').notNull(),
    amountMinor: integer('amount_minor').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (table) => [
    uniqueIndex('account_opening_balances_account_month_idx').on(
      table.accountId,
      table.month,
    ),
  ],
);

export const categories = sqliteTable('categories', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  emoji: text('emoji').notNull().default('🏷️'),
  color: text('color').notNull().default('#64748B'),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
  deletedAt: integer('deleted_at'),
});

export const statementTemplates = sqliteTable(
  'statement_templates',
  {
    id: text('id').primaryKey(),
    /** Null means the template applies to any account with the same layout. */
    accountId: text('account_id').references(() => accounts.id),
    name: text('name').notNull(),
    fingerprint: text('fingerprint').notNull(),
    /** JSON: column id -> PdfColumnRole, plus detected cluster centers. */
    mapping: text('mapping').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (table) => [
    index('statement_templates_account_idx').on(table.accountId),
    index('statement_templates_fingerprint_idx').on(table.fingerprint),
  ],
);

export const statementImports = sqliteTable(
  'statement_imports',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id),
    fileName: text('file_name').notNull(),
    format: text('format', { enum: ['csv', 'excel', 'pdf'] }).notNull(),
    templateId: text('template_id').references(() => statementTemplates.id),
    pageCount: integer('page_count'),
    rowCount: integer('row_count').notNull().default(0),
    importedCount: integer('imported_count').notNull().default(0),
    skippedCount: integer('skipped_count').notNull().default(0),
    /** JSON diagnostics. Never contains descriptions or amounts. */
    diagnostics: text('diagnostics'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (table) => [
    index('statement_imports_account_idx').on(table.accountId),
    index('statement_imports_created_idx').on(table.createdAt),
  ],
);

export const transactions = sqliteTable(
  'transactions',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id')
      .notNull()
      .default(DEFAULT_ACCOUNT_ID)
      .references(() => accounts.id),
    /** expense | income | transfer | investment | adjustment */
    type: text('type', {
      enum: ['expense', 'income', 'transfer', 'investment', 'adjustment'],
    })
      .notNull()
      .default('expense'),
    /** Integer minor units (cents). Never store money as a float. */
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull(),
    categoryId: text('category_id').references(() => categories.id),
    /**
     * For transfers: the destination account. A transfer is one row:
     * money leaves `accountId` and arrives in `transferAccountId`.
     */
    transferAccountId: text('transfer_account_id').references(
      () => accounts.id,
    ),
    /** Cheque/UTR/reference number from the statement. */
    refNumber: text('ref_number'),
    /** Which import produced this row (for undo / history). */
    statementImportId: text('statement_import_id').references(
      () => statementImports.id,
    ),
    /** Duplicate-detection key: account + date + amount + normalised text. */
    fingerprint: text('fingerprint'),
    status: text('status', { enum: ['cleared', 'pending'] })
      .notNull()
      .default('cleared'),
    /** Local calendar date the user picked: YYYY-MM-DD. */
    occurredOn: text('occurred_on').notNull(),
    note: text('note'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (table) => [
    index('transactions_occurred_on_idx').on(table.occurredOn),
    index('transactions_account_idx').on(table.accountId),
    index('transactions_category_id_idx').on(table.categoryId),
    index('transactions_transfer_account_idx').on(table.transferAccountId),
    index('transactions_fingerprint_idx').on(table.fingerprint),
    check('transactions_amount_positive', sql`${table.amountMinor} > 0`),
    check(
      'transactions_type_valid',
      sql`${table.type} IN ('expense', 'income', 'transfer', 'investment', 'adjustment')`,
    ),
  ],
);

/**
 * Budget limits. `accountId = null` means all accounts, `categoryId = null`
 * means the overall monthly limit. `scopeKey` gives SQLite a single unique
 * column so duplicates are impossible despite nullable parts.
 */
export const budgetLimits = sqliteTable(
  'budget_limits',
  {
    id: text('id').primaryKey(),
    /** Month key: YYYY-MM. */
    month: text('month').notNull(),
    accountId: text('account_id').references(() => accounts.id),
    categoryId: text('category_id').references(() => categories.id),
    /** e.g. "2026-12:all:all" or "2026-12:acc_main:cat_food". */
    scopeKey: text('scope_key').notNull(),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull(),
    rollover: integer('rollover', { mode: 'boolean' })
      .notNull()
      .default(false),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (table) => [
    uniqueIndex('budget_limits_scope_idx').on(table.scopeKey),
    index('budget_limits_month_idx').on(table.month),
    check('budget_limits_amount_positive', sql`${table.amountMinor} > 0`),
  ],
);

export const savingsGoals = sqliteTable(
  'savings_goals',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    targetMinor: integer('target_minor').notNull(),
    currency: text('currency').notNull(),
    /** Optional account the goal is saved in. */
    accountId: text('account_id').references(() => accounts.id),
    targetDate: text('target_date'),
    /** The emergency fund is highlighted with months-of-coverage math. */
    isEmergency: integer('is_emergency', { mode: 'boolean' })
      .notNull()
      .default(false),
    emoji: text('emoji').notNull().default('🎯'),
    color: text('color').notNull().default('#0EA5E9'),
    status: text('status', { enum: ['active', 'achieved', 'archived'] })
      .notNull()
      .default('active'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (table) => [index('savings_goals_status_idx').on(table.status)],
);

export const goalContributions = sqliteTable(
  'goal_contributions',
  {
    id: text('id').primaryKey(),
    goalId: text('goal_id')
      .notNull()
      .references(() => savingsGoals.id),
    amountMinor: integer('amount_minor').notNull(),
    occurredOn: text('occurred_on').notNull(),
    note: text('note'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (table) => [index('goal_contributions_goal_idx').on(table.goalId)],
);

/** Legacy single monthly budget, superseded by `budget_limits`. */
export const budgets = sqliteTable('budgets', {
  /** Month key: YYYY-MM. One budget per month for a single-user app. */
  month: text('month').primaryKey(),
  amountMinor: integer('amount_minor').notNull(),
  currency: text('currency').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
  deletedAt: integer('deleted_at'),
});

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export type Account = typeof accounts.$inferSelect;
export type AccountOpeningBalance =
  typeof accountOpeningBalances.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type Transaction = typeof transactions.$inferSelect;
export type BudgetLimit = typeof budgetLimits.$inferSelect;
export type SavingsGoal = typeof savingsGoals.$inferSelect;
export type GoalContribution = typeof goalContributions.$inferSelect;
export type StatementTemplate = typeof statementTemplates.$inferSelect;
export type StatementImport = typeof statementImports.$inferSelect;
export type Budget = typeof budgets.$inferSelect;
export type Setting = typeof settings.$inferSelect;
