import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';

/**
 * Sync-readiness rules for every table:
 * - IDs are client-generated UUIDs (never AUTOINCREMENT).
 * - Deletes are soft (`deleted_at`), so a delete can be replicated.
 * - `updated_at` is epoch ms and changes on every write.
 * All reads must filter `deleted_at IS NULL`.
 */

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

export const transactions = sqliteTable(
  'transactions',
  {
    id: text('id').primaryKey(),
    type: text('type', { enum: ['expense', 'income'] })
      .notNull()
      .default('expense'),
    /** Integer minor units (cents). Never store money as a float. */
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull(),
    categoryId: text('category_id').references(() => categories.id),
    /** Local calendar date the user picked: YYYY-MM-DD. */
    occurredOn: text('occurred_on').notNull(),
    note: text('note'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (table) => [
    index('transactions_occurred_on_idx').on(table.occurredOn),
    index('transactions_category_id_idx').on(table.categoryId),
    check('transactions_amount_positive', sql`${table.amountMinor} > 0`),
    check(
      'transactions_type_valid',
      sql`${table.type} IN ('expense', 'income')`,
    ),
  ],
);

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

export type Category = typeof categories.$inferSelect;
export type Transaction = typeof transactions.$inferSelect;
export type Budget = typeof budgets.$inferSelect;
export type Setting = typeof settings.$inferSelect;
