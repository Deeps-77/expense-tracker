import type { CurrencyCode } from '@/lib/constants';

export type StatementFormat = 'csv' | 'excel' | 'pdf';

export interface RawStatementRow {
  dateRaw: string | number;
  description: string;
  amountRaw?: string | number;
  debitRaw?: string | number;
  creditRaw?: string | number;
  typeRaw?: string;
  categoryRaw?: string;
  currencyRaw?: string;
}

export interface NewCategorySpec {
  tempKey: string;
  name: string;
  emoji: string;
  color: string;
}

export type ExtractedEntryType = 'expense' | 'income';

export interface ExtractedExpense {
  tempId: string;
  /** Debit (money out) imports as an expense; credit (money in) as income. */
  type: ExtractedEntryType;
  occurredOn: string;
  monthKey: string;
  amountMinor: number;
  currency: CurrencyCode;
  note: string;
  rawCategory: string | null;
  /** Existing category ID, or null if mapped to a pending new category. */
  categoryId: string | null;
  /** Set when `categoryId` is null and a new category will be created. */
  pendingCategoryKey: string | null;
  categoryName: string;
  categoryEmoji: string;
  categoryColor: string;
  /** True when category could not be extracted and fell back to "Other". */
  fellBackToOther: boolean;
  selected: boolean;
}

export interface PdfParseDiagnostics {
  pageCount: number;
  lineCount: number;
  dateLineCount: number;
  amountLineCount: number;
  headerFound: boolean;
  inferredColumns: boolean;
  headerKinds: string[];
  headerLabels: string[];
  rowCandidateCount: number;
  confidence: number;
  balanceMatchRate: number | null;
  reasons: string[];
}

export interface ParsedStatement {
  format: StatementFormat;
  expenses: ExtractedExpense[];
  newCategories: NewCategorySpec[];
  months: string[];
  skippedRows: number;
  /** PDF-only extraction diagnostics; safe to show/copy (no transaction data). */
  pdfDiagnostics?: PdfParseDiagnostics;
}
