import type { Category } from '@/db/schema';
import { StatementCategorizer } from '@/features/statements/categorizer';
import type {
  ExtractedExpense,
  ParsedStatement,
  RawStatementRow,
  StatementBalanceHints,
  StatementBalances,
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
    .replace(/\bRS\.?\s*/gi, '')
    .replace(/\b(INR|USD|EUR|GBP|DR|CR)\b/gi, '')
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

/**
 * Parses a signed statement balance into minor units. Unlike transaction
 * amounts, a balance may legitimately be zero. Parentheses, a leading minus,
 * or a DR marker make it negative; a CR marker makes it positive.
 */
export function parseBalanceMinor(
  raw: string | number | null | undefined,
): number | null {
  if (raw == null) {
    return null;
  }

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    const minor = Math.round(Math.abs(raw) * MINOR_UNITS_PER_UNIT);
    if (!Number.isSafeInteger(minor) || minor > MAX_AMOUNT_MINOR) {
      return null;
    }
    return raw < 0 ? -minor : minor;
  }

  const original = raw.trim();
  if (!original || original === '-' || original === '--') {
    return null;
  }

  const directionMarker = amountDirectionMarker(original);
  const isParenthesized = /^\(.*\)$/.test(original);

  let cleaned = original
    .replace(/\bRS\.?\s*/gi, '')
    .replace(/\b(INR|USD|EUR|GBP|DR|CR)\b/gi, '')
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
  const minor = Number(whole) * MINOR_UNITS_PER_UNIT + Number(paddedFraction);

  if (!Number.isSafeInteger(minor) || minor > MAX_AMOUNT_MINOR) {
    return null;
  }

  if (directionMarker === 'debit') {
    isNegative = true;
  } else if (directionMarker === 'credit') {
    isNegative = false;
  }

  return isNegative ? -minor : minor;
}

const PERIOD_DATE_TOKEN =
  '(?:\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}|\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}|\\d{1,2}[\\s-][A-Za-z]{3,9}[\\s,-]+\\d{2,4}|[A-Za-z]{3,9}\\s+\\d{1,2},?\\s+\\d{2,4})';

/** Extracts a statement period range from free text such as a header line. */
export function extractStatementPeriod(text: string): {
  periodStart: string | null;
  periodEnd: string | null;
} {
  const patterns = [
    new RegExp(
      `(?:statement\\s+)?period\\s*(?:from|:|-|–|—|to)?\\s*(${PERIOD_DATE_TOKEN})\\s*(?:to|through|-|–|—)\\s*(${PERIOD_DATE_TOKEN})`,
      'i',
    ),
    new RegExp(
      `\\bfrom\\s+(${PERIOD_DATE_TOKEN})\\s+(?:to|through|-|–|—)\\s+(${PERIOD_DATE_TOKEN})`,
      'i',
    ),
  ];

  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (!match) {
      continue;
    }
    const start = parseStatementDate(match[1]);
    const end = parseStatementDate(match[2]);
    if (!start || !end) {
      continue;
    }
    return start.dateKey <= end.dateKey
      ? { periodStart: start.dateKey, periodEnd: end.dateKey }
      : { periodStart: end.dateKey, periodEnd: start.dateKey };
  }

  return { periodStart: null, periodEnd: null };
}

interface ColumnMap {
  date: number;
  description: number;
  amount: number;
  debit: number;
  credit: number;
  balance: number;
  type: number;
  category: number;
  currency: number;
}

export interface StatementTableData {
  rows: RawStatementRow[];
  hints: StatementBalanceHints;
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
const BALANCE_HEADERS = [
  'balance',
  'running balance',
  'closing balance',
  'available balance',
  'closing bal',
  'running bal',
];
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
    balance: -1,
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
    } else if (map.balance === -1 && matchHeader(text, BALANCE_HEADERS)) {
      map.balance = idx;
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

function parseAmountFromLabelCell(text: string): number | null {
  const withoutDates = text.replace(new RegExp(PERIOD_DATE_TOKEN, 'gi'), ' ');
  const matches = withoutDates.match(
    /[-+]?\(?(?:₹|INR|RS\.?)?\s*\d[\d,]*(?:\.\d{1,2})?\)?(?:\s*(?:CR|DR))?/gi,
  );
  if (!matches || matches.length === 0) {
    return null;
  }
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const token = matches[i];
    // Require an amount-like cue so an account number or label year is not
    // mistaken for a balance.
    if (!/[.,₹$€£]|(?:INR|RS|CR|DR)/i.test(token)) {
      continue;
    }
    const parsed = parseBalanceMinor(token);
    if (parsed != null) {
      return parsed;
    }
  }
  return null;
}

function findRowAmountCandidate(
  row: readonly (string | number | null | undefined)[],
  preferredIndexes: readonly number[],
): number | null {
  for (const index of preferredIndexes) {
    if (index < 0 || index >= row.length) continue;
    const value = parseBalanceMinor(row[index]);
    if (value != null) {
      return value;
    }
  }
  for (const cell of row) {
    if (cell == null) continue;
    const text = String(cell).trim();
    if (!text || parseStatementDate(text)) {
      continue;
    }
    const value = parseBalanceMinor(cell);
    if (value != null) {
      return value;
    }
  }
  return null;
}

function isBalanceSummaryLabel(text: string): boolean {
  return /^(?:opening|closing)\s+balance\b|^(?:brought|carried)\s+forward\b|^balance\s+[bc]\/?f\b/i.test(
    text.trim(),
  );
}

function extractHintsFromTable(
  table: readonly (readonly (string | number | null | undefined)[])[],
  columns: ColumnMap | null,
): StatementBalanceHints {
  const hints: StatementBalanceHints = {};
  const allText = table
    .map((row) =>
      (row ?? [])
        .map((cell) => String(cell ?? '').trim())
        .filter(Boolean)
        .join(' '),
    )
    .filter(Boolean)
    .join('\n');

  const period = extractStatementPeriod(allText);
  if (period.periodStart) hints.periodStart = period.periodStart;
  if (period.periodEnd) hints.periodEnd = period.periodEnd;

  const preferredIndexes = columns
    ? [columns.balance, columns.amount, columns.debit, columns.credit]
    : [];

  for (const row of table) {
    if (!row || row.length === 0) continue;
    const rowText = row
      .map((cell) => String(cell ?? '').trim())
      .filter(Boolean)
      .join(' ');
    const isOpening =
      /\b(opening\s+balance|brought\s+forward|balance\s+b\/?f)\b/i.test(
        rowText,
      );
    const isClosing =
      /\b(closing\s+balance|carried\s+forward|balance\s+c\/?f)\b/i.test(
        rowText,
      );
    if (!isOpening && !isClosing) {
      continue;
    }

    // A dated transaction row is not a summary row unless its description is
    // itself a balance label (some exports date the opening/closing row).
    if (columns && columns.date !== -1) {
      const dateCell = row[columns.date];
      const descriptionCell =
        columns.description !== -1
          ? String(row[columns.description] ?? '')
          : '';
      if (
        dateCell != null &&
        String(dateCell).trim() !== '' &&
        parseStatementDate(dateCell) &&
        !isBalanceSummaryLabel(descriptionCell)
      ) {
        continue;
      }
    }

    let amount = findRowAmountCandidate(row, preferredIndexes);
    if (amount == null) {
      for (const cell of row) {
        if (cell == null) continue;
        const parsed = parseAmountFromLabelCell(String(cell));
        if (parsed != null) {
          amount = parsed;
          break;
        }
      }
    }
    if (amount == null) {
      continue;
    }

    if (isOpening && !isClosing && hints.openingBalanceMinor == null) {
      hints.openingBalanceMinor = amount;
    } else if (isClosing && !isOpening && hints.closingBalanceMinor == null) {
      hints.closingBalanceMinor = amount;
    }
  }

  return hints;
}

/**
 * Converts a 2D table (from CSV or Excel) into `RawStatementRow[]` plus any
 * statement-level balance/period hints found on summary rows.
 */
export function extractTableData(
  table: (string | number | null | undefined)[][],
): StatementTableData {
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
    return { hints: {}, rows: [] };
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
      balanceRaw:
        columns.balance !== -1
          ? (row[columns.balance] ?? undefined)
          : undefined,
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

  return { hints: extractHintsFromTable(table, columns), rows };
}

/** Backwards-compatible rows-only table extractor. */
export function extractRowsFromTable(
  table: (string | number | null | undefined)[][],
): RawStatementRow[] {
  return extractTableData(table).rows;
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

interface ParsedBalanceRow {
  occurredOn: string;
  type: 'expense' | 'income';
  amountMinor: number;
  balanceMinor: number | null;
}

function signedDelta(row: Pick<ParsedBalanceRow, 'type' | 'amountMinor'>): number {
  return row.type === 'income' ? row.amountMinor : -row.amountMinor;
}

/**
 * Rolls a chronological sequence forward from its first running balance.
 * Returns the implied opening balance only when every running balance
 * reconciles exactly; otherwise null.
 */
function consistentOpening(rows: readonly ParsedBalanceRow[]): number | null {
  if (rows.length === 0 || rows[0].balanceMinor == null) {
    return null;
  }
  let running = rows[0].balanceMinor - signedDelta(rows[0]);
  const opening = running;
  for (const row of rows) {
    running += signedDelta(row);
    if (row.balanceMinor !== running) {
      return null;
    }
  }
  return opening;
}

function deriveBalancesFromRunning(
  rows: readonly ParsedBalanceRow[],
): { opening: number | null; closing: number | null } {
  const withBalance = rows.filter(
    (row): row is ParsedBalanceRow & { balanceMinor: number } =>
      row.balanceMinor != null,
  );
  if (withBalance.length === 0) {
    return { closing: null, opening: null };
  }

  const chronologicalByDate =
    withBalance[0].occurredOn <= withBalance[withBalance.length - 1].occurredOn
      ? withBalance
      : [...withBalance].reverse();

  const candidates = [
    chronologicalByDate,
    [...chronologicalByDate].reverse(),
  ];
  for (const candidate of candidates) {
    const opening = consistentOpening(candidate);
    if (opening != null) {
      return {
        closing: candidate[candidate.length - 1].balanceMinor,
        opening,
      };
    }
  }

  // Balances do not fully reconcile (for example, a row was skipped). Fall
  // back to the first/last row in chronological order as a best effort.
  const sorted = [...withBalance].sort((a, b) =>
    a.occurredOn.localeCompare(b.occurredOn),
  );
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  return {
    closing: last.balanceMinor,
    opening: first.balanceMinor - signedDelta(first),
  };
}

export function normalizeStatementRows(
  rows: readonly RawStatementRow[],
  format: StatementFormat,
  existingCategories: readonly Category[],
  defaultCurrency: CurrencyCode,
  hints: StatementBalanceHints = {},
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
  const parsedRows: ParsedBalanceRow[] = [];
  const monthSet = new Set<string>();
  let skippedRows = 0;

  rows.forEach((row, index) => {
    if (isBalanceSummaryLabel(row.description)) {
      skippedRows += 1;
      return;
    }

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
    parsedRows.push({
      occurredOn: dateInfo.dateKey,
      type: amountInfo.type,
      amountMinor: amountInfo.amountMinor,
      balanceMinor: parseBalanceMinor(row.balanceRaw),
    });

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

  const hintStart = hints.periodStart
    ? (parseStatementDate(hints.periodStart)?.dateKey ?? null)
    : null;
  const hintEnd = hints.periodEnd
    ? (parseStatementDate(hints.periodEnd)?.dateKey ?? null)
    : null;
  const sortedDates = parsedRows
    .map((row) => row.occurredOn)
    .sort((a, b) => a.localeCompare(b));
  const earliestTxn = sortedDates[0] ?? null;
  const latestTxn = sortedDates[sortedDates.length - 1] ?? null;
  // Reject a period hint that conflicts with the transaction dates (for
  // example an ambiguous month-first header date in a day-first statement).
  let periodStart = hintStart ?? earliestTxn;
  let periodEnd = hintEnd ?? latestTxn;
  if (periodStart && earliestTxn && periodStart > earliestTxn) {
    periodStart = earliestTxn;
  }
  if (periodEnd && latestTxn && periodEnd < latestTxn) {
    periodEnd = latestTxn;
  }
  if (periodStart && periodEnd && periodStart > periodEnd) {
    periodStart = earliestTxn;
    periodEnd = latestTxn;
  }

  const running = deriveBalancesFromRunning(parsedRows);
  const hintOpening =
    typeof hints.openingBalanceMinor === 'number' &&
    Number.isSafeInteger(hints.openingBalanceMinor)
      ? hints.openingBalanceMinor
      : null;
  const hintClosing =
    typeof hints.closingBalanceMinor === 'number' &&
    Number.isSafeInteger(hints.closingBalanceMinor)
      ? hints.closingBalanceMinor
      : null;
  const openingBalanceMinor = hintOpening ?? running.opening;
  const closingBalanceMinor = hintClosing ?? running.closing;

  const balances: StatementBalances | undefined =
    openingBalanceMinor != null || closingBalanceMinor != null
      ? {
          periodStart,
          periodEnd,
          openingBalanceMinor,
          closingBalanceMinor,
        }
      : undefined;

  return {
    format,
    expenses,
    newCategories: categorizer.getNewCategories(),
    months,
    skippedRows,
    ...(balances ? { balances } : {}),
  };
}
