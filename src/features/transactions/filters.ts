import type { LedgerTransactionType } from '@/features/transactions/types';

export type TransactionSort =
  | 'date_desc'
  | 'date_asc'
  | 'amount_desc'
  | 'amount_asc';

export interface TransactionFilters {
  /** Month key ("YYYY-MM"), or null/undefined to search across all months. */
  monthKey?: string | null;
  /** Substring matched against note, category, or account names. */
  search?: string;
  /** Selected category IDs; empty or omitted means all categories. */
  categoryIds?: string[];
  /** Selected account IDs; empty or omitted means all accounts. */
  accountIds?: string[];
  /** Transaction types to include. Defaults to `['expense']`. */
  types?: LedgerTransactionType[];
  /** Sort order for results. Defaults to `'date_desc'`. */
  sortBy?: TransactionSort;
}

export const SORT_OPTIONS: readonly { value: TransactionSort; label: string }[] = [
  { value: 'date_desc', label: 'Newest' },
  { value: 'date_asc', label: 'Oldest' },
  { value: 'amount_desc', label: 'Highest' },
  { value: 'amount_asc', label: 'Lowest' },
];

/** The type filter offered on the Transactions tab. */
export type TypeFilter = 'all' | 'expense' | 'income' | 'transfer';

export const TYPE_FILTERS: readonly { value: TypeFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'expense', label: 'Expenses' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfers' },
];

export function typesForFilter(filter: TypeFilter): LedgerTransactionType[] {
  switch (filter) {
    case 'expense':
      return ['expense'];
    case 'income':
      return ['income'];
    case 'transfer':
      return ['transfer'];
    case 'all':
    default:
      return ['expense', 'income', 'transfer', 'investment'];
  }
}

/** Escapes SQLite LIKE wildcards (`%`, `_`, `\`) for literal substring matching. */
export function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&');
}

/** Returns true when any search, category, account, type, scope, or sort filter is active. */
export function hasActiveFilters(filters: {
  search: string;
  categoryIds: string[];
  accountIds?: string[];
  typeFilter?: TypeFilter;
  allMonths: boolean;
  sortBy: TransactionSort;
}): boolean {
  return (
    filters.search.trim().length > 0 ||
    filters.categoryIds.length > 0 ||
    (filters.accountIds?.length ?? 0) > 0 ||
    (filters.typeFilter != null && filters.typeFilter !== 'all') ||
    filters.allMonths ||
    filters.sortBy !== 'date_desc'
  );
}
