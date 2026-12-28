import {
  parseStatementDate,
} from '@/features/statements/normalizer';
import type {
  PdfParseDiagnostics,
  RawStatementRow,
  StatementBalanceHints,
} from '@/features/statements/types';

import {
  buildPdfLines,
  extractPdfStatementHints,
  parsePositionedPages,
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
  const staged: {
    amountRaw: string;
    dateRaw: string;
    description: string;
    balanceRaw?: string;
  }[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    // Summary rows are captured as balance hints, never as transactions.
    if (
      /\b(?:opening|closing)\s+balance\b|\b(?:brought|carried)\s+forward\b/i.test(
        trimmed,
      )
    ) {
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
    const balanceRaw =
      amountMatches.length >= 2
        ? amountMatches[amountMatches.length - 1][0].trim()
        : undefined;

    const firstAmountIndex = amountMatches[0].index ?? rest.length;
    const description = rest.slice(0, firstAmountIndex).trim();

    staged.push({
      amountRaw: chosen[0].trim(),
      balanceRaw,
      dateRaw,
      description: description || 'PDF statement item',
    });
  }

  // Direction rules, in priority order: the chosen amount's own Dr/Cr
  // marker (spaced or attached — a "CR" elsewhere in the narration, e.g.
  // "CREDIT CARD PAYMENT", must not count), then an explicit +/- sign, then
  // the signed-column convention (negatives alongside positives are debits,
  // positives are credits). Anything else defaults to debit.
  const hasNegative = staged.some((row) =>
    /^-|^-?\(/.test(row.amountRaw.replace(/[₹$€£]/g, '').trim()),
  );
  const hasPositive = staged.some((row) => {
    const token = row.amountRaw.replace(/[₹$€£]/g, '').trim();
    return /^\d/.test(token);
  });
  const hasMixedSignedAmounts = hasNegative && hasPositive;

  return staged.map((row) => {
    const marker = /(?:^|[^A-Za-z])(CR|DR)(?:[^A-Za-z]|$)/i.exec(row.amountRaw);
    const token = row.amountRaw.replace(/[₹$€£]/g, '').trim();
    let typeRaw = 'debit';
    if (marker?.[1].toUpperCase() === 'CR') {
      typeRaw = 'credit';
    } else if (marker?.[1].toUpperCase() === 'DR') {
      typeRaw = 'debit';
    } else if (token.startsWith('-') || token.startsWith('(')) {
      typeRaw = 'debit';
    } else if (token.startsWith('+')) {
      typeRaw = 'credit';
    } else if (hasMixedSignedAmounts) {
      typeRaw = 'credit';
    }
    return { ...row, typeRaw };
  });
}

export function parsePdfPages(pages: readonly PdfTextPage[]): {
  rows: RawStatementRow[];
  extractedLineCount: number;
  diagnostics: PdfParseDiagnostics;
  hints: StatementBalanceHints;
} {
  const lines = pages
    .flatMap((page) => buildPdfLines(page.items))
    .map((line) => line.text)
    .filter((text) => text.trim().length > 0);
  const hints = extractPdfStatementHints(pages);

  const positioned = parsePositionedPages(pages);
  if (positioned.rows !== null && positioned.rows.length > 0) {
    return {
      diagnostics: positioned.diagnostics,
      extractedLineCount: lines.length,
      hints,
      rows: positioned.rows,
    };
  }

  const fallbackRows = parsePdfTextLines(lines);
  return {
    diagnostics: {
      ...positioned.diagnostics,
      reasons: [
        ...positioned.diagnostics.reasons,
        ...(fallbackRows.length > 0
          ? ['Used the plain-text line fallback to extract rows.']
          : []),
      ],
    },
    extractedLineCount: lines.length,
    hints,
    rows: fallbackRows,
  };
}

export type { PdfParseDiagnostics } from '@/features/statements/types';
export type { PdfTextItem, PdfTextPage } from './pdfLayout';
