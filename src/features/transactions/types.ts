import type { Transaction } from '@/db/schema';

/** Every value allowed in `transactions.type`. */
export type LedgerTransactionType = Transaction['type'];

/** Types the manual add/edit form can create. */
export type EntryType = 'expense' | 'income';
