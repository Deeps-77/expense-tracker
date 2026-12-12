export type TransactionSort =
  | 'date_desc'
  | 'date_asc'
  | 'amount_desc'
  | 'amount_asc';

export interface TransactionFilters {
  /** Month key ("YYYY-MM"), or null/undefined to search across all months. */
  monthKey?: string | null;
  /** Substring matched against transaction note or category name. */
  search?: string;
  /** Selected category IDs; empty or omitted means all categories. */
  categoryIds?: string[];
  /** Sort order for results. Defaults to `'date_desc'`. */
  sortBy?: TransactionSort;
}

export const SORT_OPTIONS: readonly { value: TransactionSort; label: string }[] = [
  { value: 'date_desc', label: 'Newest' },
  { value: 'date_asc', label: 'Oldest' },
  { value: 'amount_desc', label: 'Highest' },
  { value: 'amount_asc', label: 'Lowest' },
];

/** Escapes SQLite LIKE wildcards (`%`, `_`, `\`) for literal substring matching. */
export function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&');
}

/** Returns true when any search, category, all-months, or non-default sort filter is active. */
export function hasActiveFilters(filters: {
  search: string;
  categoryIds: string[];
  allMonths: boolean;
  sortBy: TransactionSort;
}): boolean {
  return (
    filters.search.trim().length > 0 ||
    filters.categoryIds.length > 0 ||
    filters.allMonths ||
    filters.sortBy !== 'date_desc'
  );
}
