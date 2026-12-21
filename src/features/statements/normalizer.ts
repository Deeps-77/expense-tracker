import type { Category } from '@/db/schema';
import { StatementCategorizer } from '@/features/statements/categorizer';
import type {
  ExtractedExpense,
  ParsedStatement,
  RawStatementRow,
  StatementFormat,
} from '@/features/statements/types';
import {
  isCurrencyCode,
  MINOR_UNITS_PER_UNIT,
  type CurrencyCode,
} from '@/lib/constants';
import { toDateKey } from '@/lib/dates';

const MAX_AMOUNT_MINOR = 99_999_999_999;

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function buildValidDateKey(
  year: number,
  month: number,
  day: number,
): { dateKey: string; monthKey: string } | null {
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const probe = new Date(year, month - 1, day);
  if (
    probe.getFullYear() !== year ||
    probe.getMonth() !== month - 1 ||
    probe.getDate() !== day
  ) {
    return null;
  }
  const dateKey = toDateKey(probe);
  return { dateKey, monthKey: dateKey.slice(0, 7) };
}

function expandTwoDigitYear(yy: number): number {
  return yy >= 70 ? 1900 + yy : 2000 + yy;
}

/**
 * Parses common bank/card statement date formats into a local calendar
 * `"YYYY-MM-DD"` key and `"YYYY-MM"` month key.
 */
export function parseStatementDate(
  raw: string | number | null | undefined,
): { dateKey: string; monthKey: string } | null {
  if (raw == null) {
    return null;
  }

  // Excel serial date number (days since 1899-12-30).
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 90000) {
    const utcMs = Math.round((raw - 25569) * 86400 * 1000);
    const utcDate = new Date(utcMs);
    return buildValidDateKey(
      utcDate.getUTCFullYear(),
      utcDate.getUTCMonth() + 1,
      utcDate.getUTCDate(),
    );
  }

  const text = String(raw).trim();
  if (!text) {
    return null;
  }

  // ISO: YYYY-MM-DD or YYYY/MM/DD (optionally followed by time).
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/.exec(text);
  if (isoMatch) {
    return buildValidDateKey(
      Number(isoMatch[1]),
      Number(isoMatch[2]),
      Number(isoMatch[3]),
    );
  }

  // Numeric: DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, or MM/DD/YYYY (2 or 4 digit year).
  const numMatch = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:\s.*)?$/.exec(text);
  if (numMatch) {
    const first = Number(numMatch[1]);
    const second = Number(numMatch[2]);
    const rawYear = Number(numMatch[3]);
    const year = numMatch[3].length === 2 ? expandTwoDigitYear(rawYear) : rawYear;

    if (first > 12) {
      return buildValidDateKey(year, second, first);
    }
    if (second > 12) {
      return buildValidDateKey(year, first, second);
    }
    // Default to DD/MM/YYYY for ambiguous dates (standard on bank statements).
    return buildValidDateKey(year, second, first);
  }

  // Named month: "12 Dec 2026", "12-Dec-26", "12 Dec, 2026".
  const dmyNameMatch =
    /^(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s,-]+(\d{2,4})(?:\s.*)?$/.exec(text);
  if (dmyNameMatch) {
    const day = Number(dmyNameMatch[1]);
    const month = MONTHS[dmyNameMatch[2].toLowerCase()];
    const rawYear = Number(dmyNameMatch[3]);
    const year =
      dmyNameMatch[3].length === 2 ? expandTwoDigitYear(rawYear) : rawYear;
    if (month) {
      return buildValidDateKey(year, month, day);
    }
  }

  // Named month first: "Dec 12, 2026" or "Dec 12 2026".
  const mdyNameMatch =
    /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{2,4})(?:\s.*)?$/.exec(text);
  if (mdyNameMatch) {
    const month = MONTHS[mdyNameMatch[1].toLowerCase()];
    const day = Number(mdyNameMatch[2]);
    const rawYear = Number(mdyNameMatch[3]);
    const year =
      mdyNameMatch[3].length === 2 ? expandTwoDigitYear(rawYear) : rawYear;
    if (month) {
      return buildValidDateKey(year, month, day);
    }
  }

  return null;
}

export interface ParsedStatementAmount {
  amountMinor: number;
  isNegative: boolean;
  isCreditMarker: boolean;
  isDebitMarker: boolean;
  detectedCurrency?: CurrencyCode;
}

/**
 * Detects a trailing Dr/Cr marker, spaced ("500.00 CR") or attached to the
 * digits ("500.00CR"). A following letter (as in "CREDIT") does not count.
 */
function amountDirectionMarker(text: string): 'credit' | 'debit' | null {
  const match = /(?:^|[^A-Za-z])(CR|DR)(?:[^A-Za-z]|$)/i.exec(text);
  if (!match) return null;
  return match[1].toUpperCase() === 'CR' ? 'credit' : 'debit';
}

function detectCurrency(text: string): CurrencyCode | undefined {
  if (text.includes('₹') || /\bINR\b/i.test(text) || /\bRS\.?\b/i.test(text)) {
    return 'INR';
  }
  if (text.includes('€') || /\bEUR\b/i.test(text)) {
    return 'EUR';
  }
  if (text.includes('£') || /\bGBP\b/i.test(text)) {
    return 'GBP';
  }
  if (text.includes('$') || /\bUSD\b/i.test(text)) {
    return 'USD';
  }
  return undefined;
}

/**
 * Parses statement amount strings/numbers into integer minor units.
 */
export function parseStatementAmount(
  raw: string | number | null | undefined,
): ParsedStatementAmount | null {
  if (raw == null) {
    return null;
  }

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw === 0) {
      return null;
    }
    const isNegative = raw < 0;
    const amountMinor = Math.round(Math.abs(raw) * MINOR_UNITS_PER_UNIT);
    if (amountMinor <= 0 || amountMinor > MAX_AMOUNT_MINOR) {
      return null;
    }
    return {
      amountMinor,
      isNegative,
      isCreditMarker: false,
      isDebitMarker: false,
    };
  }

  const original = raw.trim();
  if (!original || original === '-' || original === '--') {
    return null;
  }

  const detectedCurrency = detectCurrency(original);
  const directionMarker = amountDirectionMarker(original);
  const isCreditMarker = directionMarker === 'credit';
  const isDebitMarker = directionMarker === 'debit';
  const isParenthesized = /^\(.*\)$/.test(original);

  let cleaned = original
    .replace(/\b(INR|USD|EUR|GBP|RS\.?|DR|CR)\b/gi, '')
    // Attached trailing marker, e.g. "50000.00CR" / "450.00DR".
    .replace(/(\d)(?:DR|CR)\s*\)?\s*$/i, '$1')
    .replace(/[₹$€£,\s()]/g, '');

  let isNegative = isParenthesized;
  if (cleaned.startsWith('-')) {
    isNegative = true;
    cleaned = cleaned.slice(1);
  } else if (cleaned.startsWith('+')) {
    cleaned = cleaned.slice(1);
  }

  if (!/^\d+(\.\d{1,4})?$/.test(cleaned)) {
    return null;
  }

  const [whole, fraction = ''] = cleaned.split('.');
  const paddedFraction = fraction.slice(0, 2).padEnd(2, '0');
  const amountMinor = Number(whole) * MINOR_UNITS_PER_UNIT + Number(paddedFraction);

  if (
    !Number.isSafeInteger(amountMinor) ||
    amountMinor <= 0 ||
    amountMinor > MAX_AMOUNT_MINOR
  ) {
    return null;
  }

  return {
    amountMinor,
    isNegative,
    isCreditMarker,
    isDebitMarker,
    detectedCurrency,
  };
}

interface ColumnMap {
  date: number;
  description: number;
  amount: number;
  debit: number;
  credit: number;
  type: number;
  category: number;
  currency: number;
}

const DATE_HEADERS = [
  'date',
  'txn date',
  'transaction date',
  'value date',
  'posted date',
  'occurred on',
];
const DESC_HEADERS = [
  'description',
  'narration',
  'particulars',
  'merchant',
  'payee',
  'details',
  'memo',
  'note',
  'remarks',
  'transaction',
];
const AMOUNT_HEADERS = ['amount', 'amt', 'value', 'total'];
const DEBIT_HEADERS = ['debit', 'withdrawal', 'withdrawals', 'dr', 'spent', 'expense'];
const CREDIT_HEADERS = ['credit', 'deposit', 'deposits', 'cr'];
const TYPE_HEADERS = ['type', 'dr/cr', 'drcr', 'txn type', 'transaction type'];
const CATEGORY_HEADERS = ['category', 'categories', 'tag', 'group'];
const CURRENCY_HEADERS = ['currency', 'ccy', 'curr'];

function matchHeader(cell: string, candidates: readonly string[]): boolean {
  const normalized = cell.trim().toLowerCase().replace(/[_-]+/g, ' ');
  return candidates.some((c) => {
    if (normalized === c) {
      return true;
    }
    if (c.length <= 3) {
      return normalized.split(/\s+/).includes(c);
    }
    return normalized.includes(c);
  });
}

function detectColumns(headerRow: (string | number | null | undefined)[]): ColumnMap | null {
  const map: ColumnMap = {
    date: -1,
    description: -1,
    amount: -1,
    debit: -1,
    credit: -1,
    type: -1,
    category: -1,
    currency: -1,
  };

  headerRow.forEach((cell, idx) => {
    const text = String(cell ?? '').trim();
    if (!text) return;

    if (map.date === -1 && matchHeader(text, DATE_HEADERS)) {
      map.date = idx;
    } else if (map.debit === -1 && matchHeader(text, DEBIT_HEADERS)) {
      map.debit = idx;
    } else if (map.credit === -1 && matchHeader(text, CREDIT_HEADERS)) {
      map.credit = idx;
    } else if (map.amount === -1 && matchHeader(text, AMOUNT_HEADERS)) {
      map.amount = idx;
    } else if (map.category === -1 && matchHeader(text, CATEGORY_HEADERS)) {
      map.category = idx;
    } else if (map.type === -1 && matchHeader(text, TYPE_HEADERS)) {
      map.type = idx;
    } else if (map.currency === -1 && matchHeader(text, CURRENCY_HEADERS)) {
      map.currency = idx;
    } else if (map.description === -1 && matchHeader(text, DESC_HEADERS)) {
      map.description = idx;
    }
  });

  if (
    map.date === -1 ||
    (map.amount === -1 && map.debit === -1 && map.credit === -1)
  ) {
    return null;
  }

  return map;
}

/**
 * Converts a 2D table (from CSV or Excel) into `RawStatementRow[]` by
 * locating the header row within the first 15 rows.
 */
export function extractRowsFromTable(
  table: (string | number | null | undefined)[][],
): RawStatementRow[] {
  let headerIndex = -1;
  let columns: ColumnMap | null = null;

  const limit = Math.min(table.length, 15);
  for (let i = 0; i < limit; i++) {
    const detected = detectColumns(table[i] ?? []);
    if (detected) {
      headerIndex = i;
      columns = detected;
      break;
    }
  }

  if (headerIndex === -1 || !columns) {
    return [];
  }

  const rows: RawStatementRow[] = [];
  for (let i = headerIndex + 1; i < table.length; i++) {
    const row = table[i];
    if (!row || row.every((cell) => cell == null || String(cell).trim() === '')) {
      continue;
    }

    const dateRaw = row[columns.date];
    if (dateRaw == null || String(dateRaw).trim() === '') {
      continue;
    }

    const description =
      columns.description !== -1
        ? String(row[columns.description] ?? '').trim()
        : '';

    rows.push({
      dateRaw:
        typeof dateRaw === 'number' ? dateRaw : String(dateRaw).trim(),
      description,
      amountRaw:
        columns.amount !== -1 ? (row[columns.amount] ?? undefined) : undefined,
      debitRaw:
        columns.debit !== -1 ? (row[columns.debit] ?? undefined) : undefined,
      creditRaw:
        columns.credit !== -1 ? (row[columns.credit] ?? undefined) : undefined,
      typeRaw:
        columns.type !== -1
          ? String(row[columns.type] ?? '').trim()
          : undefined,
      categoryRaw:
        columns.category !== -1
          ? String(row[columns.category] ?? '').trim()
          : undefined,
      currencyRaw:
        columns.currency !== -1
          ? String(row[columns.currency] ?? '').trim()
          : undefined,
    });
  }

  return rows;
}

function resolveRowAmount(
  row: RawStatementRow,
  hasMixedSignedAmounts: boolean,
): {
  amountMinor: number;
  detectedCurrency?: CurrencyCode;
  type: 'expense' | 'income';
} | null {
  const typeLower = row.typeRaw?.trim().toLowerCase() ?? '';

  // Split Debit/Credit columns are authoritative: a value in the Credit
  // column is money in (income), never an expense. Checked before the
  // free-text type so a stray "debit" label (e.g. from a narration) cannot
  // flip a credit-column amount.
  if (row.debitRaw !== undefined || row.creditRaw !== undefined) {
    const debit = parseStatementAmount(row.debitRaw);
    if (debit && !debit.isCreditMarker) {
      return {
        amountMinor: debit.amountMinor,
        detectedCurrency: debit.detectedCurrency,
        type: 'expense',
      };
    }
    if (debit?.isCreditMarker) {
      return {
        amountMinor: debit.amountMinor,
        detectedCurrency: debit.detectedCurrency,
        type: 'income',
      };
    }
    const credit = parseStatementAmount(row.creditRaw);
    if (credit) {
      return {
        amountMinor: credit.amountMinor,
        detectedCurrency: credit.detectedCurrency,
        type: 'income',
      };
    }
    // Both columns blank/zero on this row: fall through to the amount.
  }

  const parsed = parseStatementAmount(row.amountRaw);
  if (!parsed) {
    return null;
  }

  // Explicit Dr/Cr suffix on the amount itself wins over every other hint.
  if (parsed.isCreditMarker) {
    return {
      amountMinor: parsed.amountMinor,
      detectedCurrency: parsed.detectedCurrency,
      type: 'income',
    };
  }
  if (parsed.isDebitMarker) {
    return {
      amountMinor: parsed.amountMinor,
      detectedCurrency: parsed.detectedCurrency,
      type: 'expense',
    };
  }

  // An explicit type column (Dr/Cr, Credit/Debit, …) comes next.
  if (
    typeLower === 'credit' ||
    typeLower === 'cr' ||
    typeLower === 'income' ||
    typeLower === 'deposit'
  ) {
    return {
      amountMinor: parsed.amountMinor,
      detectedCurrency: parsed.detectedCurrency,
      type: 'income',
    };
  }
  if (
    typeLower === 'debit' ||
    typeLower === 'dr' ||
    typeLower === 'expense' ||
    typeLower === 'withdrawal'
  ) {
    return {
      amountMinor: parsed.amountMinor,
      detectedCurrency: parsed.detectedCurrency,
      type: 'expense',
    };
  }

  // Signed single Amount column: negative (or parenthesised) is money out,
  // and a positive amount alongside negatives is money in.
  if (parsed.isNegative) {
    return {
      amountMinor: parsed.amountMinor,
      detectedCurrency: parsed.detectedCurrency,
      type: 'expense',
    };
  }
  if (hasMixedSignedAmounts) {
    return {
      amountMinor: parsed.amountMinor,
      detectedCurrency: parsed.detectedCurrency,
      type: 'income',
    };
  }

  return {
    amountMinor: parsed.amountMinor,
    detectedCurrency: parsed.detectedCurrency,
    type: 'expense',
  };
}

export function normalizeStatementRows(
  rows: readonly RawStatementRow[],
  format: StatementFormat,
  existingCategories: readonly Category[],
  defaultCurrency: CurrencyCode,
): ParsedStatement {
  // Detect whether a single Amount column mixes negative (debit) and positive (credit) values.
  let hasNegative = false;
  let hasPositive = false;
  for (const row of rows) {
    if (row.debitRaw !== undefined || row.creditRaw !== undefined) {
      continue;
    }
    const parsed = parseStatementAmount(row.amountRaw);
    if (!parsed) continue;
    if (parsed.isNegative) hasNegative = true;
    else hasPositive = true;
  }
  const hasMixedSignedAmounts = hasNegative && hasPositive;

  const categorizer = new StatementCategorizer(existingCategories);
  const expenses: ExtractedExpense[] = [];
  const monthSet = new Set<string>();
  let skippedRows = 0;

  rows.forEach((row, index) => {
    const dateInfo = parseStatementDate(row.dateRaw);
    const amountInfo = resolveRowAmount(row, hasMixedSignedAmounts);

    if (!dateInfo || !amountInfo) {
      skippedRows += 1;
      return;
    }

    const rowCurrencyCandidate = row.currencyRaw?.trim().toUpperCase();
    const currency: CurrencyCode = isCurrencyCode(rowCurrencyCandidate)
      ? rowCurrencyCandidate
      : (amountInfo.detectedCurrency ?? defaultCurrency);

    const resolution = categorizer.resolve(row.categoryRaw, row.description);
    monthSet.add(dateInfo.monthKey);

    expenses.push({
      tempId: `stmt_${index}_${dateInfo.dateKey}`,
      type: amountInfo.type,
      occurredOn: dateInfo.dateKey,
      monthKey: dateInfo.monthKey,
      amountMinor: amountInfo.amountMinor,
      currency,
      note: row.description.slice(0, 200),
      rawCategory: row.categoryRaw?.trim() || null,
      categoryId: resolution.categoryId,
      pendingCategoryKey: resolution.pendingCategoryKey,
      categoryName: resolution.categoryName,
      categoryEmoji: resolution.categoryEmoji,
      categoryColor: resolution.categoryColor,
      fellBackToOther: resolution.fellBackToOther,
      selected: true,
    });
  });

  const months = Array.from(monthSet).sort((a, b) => b.localeCompare(a));

  return {
    format,
    expenses,
    newCategories: categorizer.getNewCategories(),
    months,
    skippedRows,
  };
}
