import { MINOR_UNITS_PER_UNIT } from '@/lib/constants';

export type CsvTransactionType =
  | 'expense'
  | 'income'
  | 'transfer'
  | 'investment'
  | 'adjustment';

/** The transaction fields written to the CSV, newest-agnostic order supplied. */
export interface CsvTransaction {
  occurredOn: string;
  type: CsvTransactionType;
  categoryName: string | null;
  amountMinor: number;
  currency: string;
  note: string | null;
}

export const CSV_HEADER = [
  'Date',
  'Type',
  'Category',
  'Amount',
  'Currency',
  'Note',
] as const;

/** Escapes a value per RFC 4180 (quotes, commas, CR, LF). */
export function escapeCsvValue(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/** Converts integer minor units to a plain decimal string: 1234 → "12.34". */
export function formatMinorForCsv(amountMinor: number): string {
  const sign = amountMinor < 0 ? '-' : '';
  const absolute = Math.abs(amountMinor);
  const whole = Math.floor(absolute / MINOR_UNITS_PER_UNIT);
  const fraction = String(absolute % MINOR_UNITS_PER_UNIT).padStart(2, '0');
  return `${sign}${whole}.${fraction}`;
}

/**
 * Builds a spreadsheet-friendly CSV. CRLF line endings and quoted notes keep
 * commas/quotes/newlines intact when the file is opened in Excel or Sheets.
 * The caller may prepend a UTF-8 BOM for Excel on Windows.
 */
export function transactionsToCsv(
  rows: readonly CsvTransaction[],
): string {
  const lines = [CSV_HEADER.join(',')];

  for (const row of rows) {
    lines.push(
      [
        row.occurredOn,
        row.type,
        row.categoryName ?? 'Uncategorized',
        formatMinorForCsv(row.amountMinor),
        row.currency,
        row.note ?? '',
      ]
        .map(escapeCsvValue)
        .join(','),
    );
  }

  return `${lines.join('\r\n')}\r\n`;
}
