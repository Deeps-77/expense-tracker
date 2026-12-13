import {
  parseStatementDate,
} from '@/features/statements/normalizer';
import type { RawStatementRow } from '@/features/statements/types';

import {
  buildPdfLines,
  extractRowsFromPositionedPages,
  type PdfTextPage,
} from './pdfLayout';

const DATE_SEARCH_REGEX =
  /(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[\s-][A-Za-z]{3,9}[\s,-]+\d{2,4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{2,4})\b/;

const AMOUNT_TOKEN_REGEX =
  /(?:[₹$€£]\s*)?(?:-|\+)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?(?:\s*(?:DR|CR))?/gi;

/**
 * Line-based fallback for PDFs whose text does not expose a table header or
 * usable column coordinates.
 */
export function parsePdfTextLines(lines: readonly string[]): RawStatementRow[] {
  const rows: RawStatementRow[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }

    const dateMatch = DATE_SEARCH_REGEX.exec(trimmed);
    if (!dateMatch) {
      continue;
    }

    const dateRaw = dateMatch[1];
    if (!parseStatementDate(dateRaw)) {
      continue;
    }

    const rest = trimmed.slice(dateMatch.index + dateMatch[0].length).trim();
    if (!rest) {
      continue;
    }

    const amountMatches = Array.from(rest.matchAll(AMOUNT_TOKEN_REGEX)).filter(
      (match) => {
        const token = match[0].trim();
        // Require a decimal point, currency symbol, or DR/CR marker so plain
        // IDs and years are not treated as amounts.
        return /[.,₹$€£]|\b(?:DR|CR)\b/i.test(token);
      },
    );

    if (amountMatches.length === 0) {
      continue;
    }

    // A trailing running balance is the last amount; the transaction amount is
    // immediately before it.
    const chosen =
      amountMatches.length >= 2
        ? amountMatches[amountMatches.length - 2]
        : amountMatches[amountMatches.length - 1];

    const firstAmountIndex = amountMatches[0].index ?? rest.length;
    const description = rest.slice(0, firstAmountIndex).trim();
    const amountRaw = chosen[0].trim();
    const isCredit = /\bCR\b/i.test(amountRaw) || /\bCR\b/i.test(rest);

    rows.push({
      amountRaw,
      dateRaw,
      description: description || 'PDF statement item',
      typeRaw: isCredit ? 'credit' : 'debit',
    });
  }

  return rows;
}

export function parsePdfPages(pages: readonly PdfTextPage[]): {
  rows: RawStatementRow[];
  extractedLineCount: number;
} {
  const lines = pages
    .flatMap((page) => buildPdfLines(page.items))
    .map((line) => line.text)
    .filter((text) => text.trim().length > 0);

  const positionedRows = extractRowsFromPositionedPages(pages);
  if (positionedRows !== null && positionedRows.length > 0) {
    return { extractedLineCount: lines.length, rows: positionedRows };
  }

  return {
    extractedLineCount: lines.length,
    rows: parsePdfTextLines(lines),
  };
}

export type { PdfTextItem, PdfTextPage } from './pdfLayout';
