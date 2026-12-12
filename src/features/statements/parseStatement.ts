import type { Category } from '@/db/schema';
import { normalizeStatementRows } from '@/features/statements/normalizer';
import { parseCsvStatement } from '@/features/statements/parsers/csv';
import { parseExcelStatement } from '@/features/statements/parsers/excel';
import { parsePdfStatement } from '@/features/statements/parsers/pdf';
import type {
  ParsedStatement,
  StatementFormat,
} from '@/features/statements/types';
import type { CurrencyCode } from '@/lib/constants';

export interface StatementFileInput {
  name: string;
  mimeType?: string | null;
  textContent?: string;
  bytes?: Uint8Array;
}

export function detectStatementFormat(
  name: string,
  mimeType?: string | null,
): StatementFormat | null {
  const lowerName = name.toLowerCase();
  const lowerMime = mimeType?.toLowerCase() ?? '';

  if (lowerName.endsWith('.csv') || lowerMime.includes('csv')) {
    return 'csv';
  }
  if (
    lowerName.endsWith('.xlsx') ||
    lowerName.endsWith('.xls') ||
    lowerMime.includes('spreadsheet') ||
    lowerMime.includes('excel')
  ) {
    return 'excel';
  }
  if (lowerName.endsWith('.pdf') || lowerMime.includes('pdf')) {
    return 'pdf';
  }
  return null;
}

export function parseStatementFile(
  input: StatementFileInput,
  existingCategories: readonly Category[],
  defaultCurrency: CurrencyCode,
): ParsedStatement {
  const format = detectStatementFormat(input.name, input.mimeType);
  if (!format) {
    throw new Error(
      'Unsupported file format. Please upload a PDF, Excel (.xlsx/.xls), or CSV statement.',
    );
  }

  if (format === 'csv') {
    const text = input.textContent ?? '';
    const rows = parseCsvStatement(text);
    return normalizeStatementRows(
      rows,
      'csv',
      existingCategories,
      defaultCurrency,
    );
  }

  if (!input.bytes || input.bytes.length === 0) {
    throw new Error('The selected file is empty or could not be read.');
  }

  if (format === 'excel') {
    const rows = parseExcelStatement(input.bytes);
    return normalizeStatementRows(
      rows,
      'excel',
      existingCategories,
      defaultCurrency,
    );
  }

  const { rows, extractedLineCount } = parsePdfStatement(input.bytes);
  if (extractedLineCount === 0) {
    throw new Error(
      'No selectable text was found in this PDF. Scanned image PDFs cannot be parsed offline—try exporting a CSV or Excel statement instead.',
    );
  }

  return normalizeStatementRows(
    rows,
    'pdf',
    existingCategories,
    defaultCurrency,
  );
}
