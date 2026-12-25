import {
  extractStatementPeriod,
  parseBalanceMinor,
  parseStatementDate,
} from '@/features/statements/normalizer';
import type {
  PdfParseDiagnostics,
  RawStatementRow,
  StatementBalanceHints,
} from '@/features/statements/types';

export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfTextPage {
  items: readonly PdfTextItem[];
}

export interface PdfLineCell {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfLine {
  y: number;
  cells: PdfLineCell[];
  text: string;
}

export interface PdfHeaderAnchors {
  serial?: number;
  date?: number;
  valueDate?: number;
  cheque?: number;
  description?: number;
  debit?: number;
  credit?: number;
  amount?: number;
  balance?: number;
  type?: number;
  combinedAmount?: number;
}

export interface PdfHeader {
  anchors: PdfHeaderAnchors;
  bottomY: number;
  score: number;
  /** Recognised header cell texts, left-to-right (for diagnostics). */
  labels?: string[];
}

interface DateCell {
  cell: PdfLineCell;
  raw: string;
  dateKey: string;
  monthKey: string;
  index: number;
  length: number;
}

interface AmountCell {
  cell: PdfLineCell;
  right: number;
}

interface RowCandidate {
  dateRaw: string;
  dateKey: string;
  monthKey: string;
  description: string;
  transaction: AmountCell;
  balance: AmountCell | null;
  line: PdfLine;
  anchors: PdfHeaderAnchors;
}

export type HeaderKind =
  | 'serial'
  | 'date'
  | 'valueDate'
  | 'cheque'
  | 'description'
  | 'debit'
  | 'credit'
  | 'amount'
  | 'balance'
  | 'type'
  | 'combinedAmount';

const LINE_Y_TOLERANCE = 2.5;
const HEADER_WINDOW_HEIGHT = 42;
const HEADER_WINDOW_MAX_LINES = 6;

const DATE_TOKEN_REGEX =
  /(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[\s-][A-Za-z]{3,9}[\s,-]+\d{2,4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{2,4})\b/;

const AMOUNT_CELL_REGEX =
  /^(?:₹|INR|RS\.?|USD|EUR|GBP|\$|€|£)?\s*[-+]?\(?(?:\d{1,3}(?:,\d{2,3})*|\d+)(?:\.\d{1,2})?\)?\s*\(?(?:DR|CR)?\)?$/i;

function normalizeText(text: string): string {
  return text.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function normalizeLabel(text: string): string {
  return normalizeText(text).toLowerCase().replace(/[.:]/g, '');
}

export function classifyHeaderCell(text: string): HeaderKind | null {
  const rawLabel = normalizeLabel(text);
  if (!rawLabel || rawLabel.length > 60) {
    return null;
  }

  // "Amount (Dr/Cr)", "Dr/Cr", "Debit/Credit" — a single signed column.
  const squashed = rawLabel.replace(/\s+/g, '');
  if (
    /^(dr\/cr|drcr|debit\/credit|debit&credit)$/.test(squashed) ||
    (/^(amount|amt|value)$/.test(rawLabel.replace(/\([^)]*\)/g, '').trim()) &&
      /(dr\s*\/\s*cr|drcr)/.test(rawLabel))
  ) {
    return 'combinedAmount';
  }

  // Drop currency/unit parentheticals ("(In Rs.)", "(INR)") and trailing
  // unit words so the remaining tokens are the actual column name.
  let label = rawLabel
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s+(in rs|inr|rs|rupees)$/, '')
    .trim();
  if (!label) {
    return null;
  }

  // Expand common bank abbreviations to canonical words.
  const TOKEN_EXPANSIONS: Record<string, string> = {
    amt: 'amount',
    bal: 'balance',
    chq: 'cheque',
    dt: 'date',
    no: 'no',
    nos: 'no',
    nbr: 'number',
    num: 'number',
    tran: 'transaction',
    txn: 'transaction',
  };
  const tokens = label
    .split(' ')
    .map((token) => TOKEN_EXPANSIONS[token] ?? token)
    .filter(Boolean);
  label = tokens.join(' ');

  const has = (...words: string[]) =>
    words.some((word) => tokens.includes(word));
  // True when every token belongs to the allowed vocabulary, which keeps
  // data cells that merely contain a keyword (e.g. a narration mentioning
  // "credit") from being mistaken for headers.
  const onlyTokens = (allowed: readonly string[]) =>
    tokens.length <= 5 && tokens.every((token) => allowed.includes(token));

  // Value date is a distinct column from transaction date.
  if (has('value') && has('date') && onlyTokens(['value', 'date'])) {
    return 'valueDate';
  }
  if (
    has('date') &&
    onlyTokens([
      'date',
      'transaction',
      'txn',
      'posting',
      'posted',
      'booking',
      'effective',
    ])
  ) {
    return 'date';
  }
  if (
    has('withdrawal', 'withdrawals', 'debit', 'debits', 'deducted') &&
    onlyTokens(['withdrawal', 'withdrawals', 'debit', 'debits', 'deducted', 'amount', 'dr'])
  ) {
    return 'debit';
  }
  if (
    has('deposit', 'deposits', 'credit', 'credits') &&
    onlyTokens(['deposit', 'deposits', 'credit', 'credits', 'amount', 'cr'])
  ) {
    return 'credit';
  }
  if (
    has('balance') &&
    onlyTokens([
      'balance',
      'amount',
      'running',
      'available',
      'closing',
      'opening',
      'current',
    ])
  ) {
    return 'balance';
  }
  if (
    has(
      'remark',
      'remarks',
      'narration',
      'narrative',
      'description',
      'particulars',
      'detail',
      'details',
      'merchant',
      'memo',
      'note',
      'notes',
      'payee',
    ) &&
    onlyTokens([
      'remark',
      'remarks',
      'narration',
      'narrative',
      'description',
      'particulars',
      'detail',
      'details',
      'merchant',
      'memo',
      'note',
      'notes',
      'payee',
      'transaction',
    ])
  ) {
    return 'description';
  }
  if (
    has('cheque', 'check') &&
    onlyTokens(['cheque', 'check', 'no', 'number', 'reference', 'instrument'])
  ) {
    return 'cheque';
  }
  if (
    has('reference', 'ref', 'utr') &&
    onlyTokens(['reference', 'ref', 'utr', 'no', 'number', 'cheque', 'check'])
  ) {
    return 'cheque';
  }
  if (has('type') && onlyTokens(['type', 'transaction', 'txn', 'dr', 'cr'])) {
    return 'type';
  }
  if (
    label === 'dr' ||
    label === 'cr' ||
    label === 'd' ||
    label === 'c'
  ) {
    return 'type';
  }
  if (
    has('amount', 'value', 'total') &&
    onlyTokens(['amount', 'value', 'total', 'transaction'])
  ) {
    return 'amount';
  }
  if (
    onlyTokens(['s', 'no', 'sr', 'serial', 'number', '#']) &&
    has('s', 'sr', 'serial', '#')
  ) {
    return 'serial';
  }
  return null;
}

function mergeLineItems(items: readonly PdfTextItem[]): PdfLineCell[] {
  const sorted = [...items].sort((a, b) => a.x - b.x || b.y - a.y);
  const cells: PdfLineCell[] = [];

  for (const item of sorted) {
    const text = normalizeText(item.str);
    if (!text) {
      continue;
    }

    const previous = cells[cells.length - 1];
    if (!previous) {
      cells.push({
        height: item.height,
        text,
        width: item.width,
        x: item.x,
        y: item.y,
      });
      continue;
    }

    const previousRight = previous.x + previous.width;
    const gap = item.x - previousRight;
    const fontSize = Math.max(previous.height, item.height, 1);

    // PDF text extractors often split a single table cell (or even a number)
    // into several text items. Merge only very small gaps so distinct columns
    // stay separate.
    if (gap <= Math.max(1, fontSize * 0.35) && gap > -fontSize) {
      const needsSpace =
        gap > fontSize * 0.12 &&
        !/\s$/.test(previous.text) &&
        !/^\s/.test(text);
      previous.text = normalizeText(
        `${previous.text}${needsSpace ? ' ' : ''}${text}`,
      );
      previous.width =
        Math.max(previous.x + previous.width, item.x + item.width) -
        previous.x;
      previous.height = Math.max(previous.height, item.height);
      continue;
    }

    cells.push({
      height: item.height,
      text,
      width: item.width,
      x: item.x,
      y: item.y,
    });
  }

  return cells;
}

/**
 * Groups positioned PDF text items into visual lines and merges fragments that
 * belong to the same table cell.
 */
export function buildPdfLines(items: readonly PdfTextItem[]): PdfLine[] {
  const groups: { sumY: number; count: number; items: PdfTextItem[] }[] = [];

  for (const item of items) {
    if (
      !Number.isFinite(item.x) ||
      !Number.isFinite(item.y) ||
      !Number.isFinite(item.width) ||
      !item.str ||
      !item.str.trim()
    ) {
      continue;
    }

    let target: (typeof groups)[number] | undefined;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const group of groups) {
      const distance = Math.abs(group.sumY / group.count - item.y);
      if (distance <= LINE_Y_TOLERANCE && distance < bestDistance) {
        target = group;
        bestDistance = distance;
      }
    }

    if (target) {
      target.items.push(item);
      target.sumY += item.y;
      target.count += 1;
    } else {
      groups.push({ count: 1, items: [item], sumY: item.y });
    }
  }

  return groups
    .sort((a, b) => b.sumY / b.count - a.sumY / a.count)
    .map((group) => {
      const cells = mergeLineItems(group.items);
      return {
        cells,
        text: cells.map((cell) => cell.text).join('  '),
        y: group.sumY / group.count,
      };
    })
    .filter((line) => line.cells.length > 0);
}

export function findDateMatch(text: string): {
  raw: string;
  index: number;
  length: number;
  dateKey: string;
  monthKey: string;
} | null {
  const normalized = normalizeText(text);
  const match = DATE_TOKEN_REGEX.exec(normalized);
  if (!match) {
    return null;
  }
  const parsed = parseStatementDate(match[1]);
  if (!parsed) {
    return null;
  }
  return {
    dateKey: parsed.dateKey,
    index: match.index,
    length: match[0].length,
    monthKey: parsed.monthKey,
    raw: match[1],
  };
}

function lineHasDateValue(line: PdfLine): boolean {
  return line.cells.some((cell) => findDateMatch(cell.text) != null);
}

function findDateCell(
  line: PdfLine,
  anchors: PdfHeaderAnchors,
): DateCell | null {
  const candidates: DateCell[] = [];

  for (const cell of line.cells) {
    const match = findDateMatch(cell.text);
    if (!match) {
      continue;
    }
    candidates.push({
      cell,
      dateKey: match.dateKey,
      index: match.index,
      length: match.length,
      monthKey: match.monthKey,
      raw: match.raw,
    });
  }

  if (!candidates.length) {
    return null;
  }

  candidates.sort((a, b) => {
    const preferred = anchors.date ?? anchors.valueDate;
    if (preferred != null) {
      return (
        Math.abs(a.cell.x - preferred) - Math.abs(b.cell.x - preferred)
      );
    }
    return a.cell.x - b.cell.x;
  });

  return candidates[0];
}

export function toAmountCell(cell: PdfLineCell): AmountCell | null {
  const text = normalizeText(cell.text);
  if (!AMOUNT_CELL_REGEX.test(text) || findDateMatch(text)) {
    return null;
  }
  return { cell, right: cell.x + cell.width };
}

function findAmountCells(
  line: PdfLine,
  anchors: PdfHeaderAnchors,
): AmountCell[] {
  const amounts: AmountCell[] = [];

  for (const cell of line.cells) {
    if (classifyHeaderCell(cell.text)) {
      continue;
    }

    const amount = toAmountCell(cell);
    if (!amount) {
      continue;
    }

    // Serial and cheque/reference numbers are plain integers sitting in
    // their own anchored columns; never treat them as amounts. (No blanket
    // "left of the description column" rule: some banks put amount columns
    // before a wide narration column.)
    const hasDecimalOrCurrency = /[.,₹$€£]/.test(cell.text);
    if (
      anchors.cheque != null &&
      Math.abs(cell.x - anchors.cheque) < 12 &&
      !hasDecimalOrCurrency
    ) {
      continue;
    }
    if (
      anchors.serial != null &&
      Math.abs(cell.x - anchors.serial) < 12 &&
      !hasDecimalOrCurrency
    ) {
      continue;
    }
    if (anchors.description == null) {
      const dateAnchor = anchors.date ?? anchors.valueDate;
      if (dateAnchor != null && cell.x < dateAnchor + 10) {
        continue;
      }
    }

    amounts.push(amount);
  }

  return amounts.sort((a, b) => a.cell.x - b.cell.x);
}

function findTypeCell(
  line: PdfLine,
  anchors: PdfHeaderAnchors,
): string | null {
  if (anchors.type == null) {
    return null;
  }
  for (const cell of line.cells) {
    const text = normalizeText(cell.text);
    if (
      /^(dr|cr|debit|credit|d|c)$/i.test(text) &&
      Math.abs(cell.x - anchors.type) <= 30
    ) {
      return text;
    }
  }
  return null;
}

function collectDescription(
  line: PdfLine,
  anchors: PdfHeaderAnchors,
  dateCell: DateCell,
  amounts: readonly AmountCell[],
  typeCell: string | null,
): string {
  const parts: string[] = [];
  // Descriptions normally sit left of the amount columns. If the layout
  // puts the description anchor to the right of the amounts, don't clip it.
  const minAmountX =
    amounts.length > 0
      ? Math.min(...amounts.map((amount) => amount.cell.x))
      : Number.POSITIVE_INFINITY;
  const rightBoundary =
    anchors.description != null && anchors.description > minAmountX
      ? Number.POSITIVE_INFINITY
      : minAmountX - 1;
  const leftBoundary =
    anchors.description != null
      ? anchors.description - 8
      : dateCell.cell.x + dateCell.cell.width + 3;

  const remainder = normalizeText(
    dateCell.cell.text.slice(dateCell.index + dateCell.length),
  );
  if (remainder) {
    parts.push(remainder);
  }

  for (const cell of line.cells) {
    if (cell === dateCell.cell) {
      continue;
    }
    if (amounts.some((amount) => amount.cell === cell)) {
      continue;
    }
    if (typeCell != null && normalizeText(cell.text) === typeCell) {
      continue;
    }
    if (findDateMatch(cell.text)) {
      continue;
    }
    if (
      anchors.cheque != null &&
      Math.abs(cell.x - anchors.cheque) < 12 &&
      /^\d[\d\s-]*$/.test(normalizeText(cell.text))
    ) {
      continue;
    }
    if (
      anchors.serial != null &&
      Math.abs(cell.x - anchors.serial) < 12 &&
      /^\d+$/.test(normalizeText(cell.text))
    ) {
      continue;
    }
    if (cell.x + cell.width <= leftBoundary || cell.x >= rightBoundary) {
      continue;
    }
    parts.push(cell.text);
  }

  return normalizeText(parts.join(' '));
}

function collectContinuationText(
  line: PdfLine,
  anchors: PdfHeaderAnchors,
): string {
  const leftBoundary =
    anchors.description ?? (anchors.date ?? anchors.valueDate ?? 0) + 40;
  const rightCandidates = [
    anchors.debit,
    anchors.credit,
    anchors.balance,
    anchors.amount,
  ].filter((value): value is number => value != null);
  const rightBoundary =
    rightCandidates.length > 0
      ? Math.min(...rightCandidates) - 1
      : Number.POSITIVE_INFINITY;
  const parts: string[] = [];

  for (const cell of line.cells) {
    const text = normalizeText(cell.text);
    if (!text || classifyHeaderCell(text) || findDateMatch(text)) {
      continue;
    }
    if (toAmountCell(cell)) {
      continue;
    }
    if (cell.x + cell.width <= leftBoundary - 8 || cell.x >= rightBoundary) {
      continue;
    }
    parts.push(text);
  }

  return normalizeText(parts.join(' '));
}

function looksLikePageNoise(text: string): boolean {
  return (
    /^page\s+\d+/i.test(text) ||
    /\b(computer generated|generated on|statement summary|statement period)\b/i.test(
      text,
    ) ||
    /\b(opening|closing)\s+balance\b/i.test(text) ||
    /\b(brought|carried)\s+forward\b/i.test(text) ||
    /^total\b/i.test(text)
  );
}

function detectPageHeader(lines: readonly PdfLine[]): PdfHeader | null {
  let best: PdfHeader | null = null;

  for (let index = 0; index < lines.length; index += 1) {
    const topY = lines[index].y;
    const windowLines: PdfLine[] = [];

    for (
      let next = index;
      next < lines.length &&
      topY - lines[next].y <= HEADER_WINDOW_HEIGHT &&
      next - index < HEADER_WINDOW_MAX_LINES;
      next += 1
    ) {
      // A data row containing a date, an amount, or an opening/closing balance is never a header line.
      if (
        !lineHasDateValue(lines[next]) &&
        !lines[next].cells.some((cell) => toAmountCell(cell) != null) &&
        !/\b(opening|closing)\s+balance\b/i.test(lines[next].text)
      ) {
        windowLines.push(lines[next]);
      }
    }

    if (!windowLines.length) {
      continue;
    }

    const matches = new Map<HeaderKind, number>();
    const matchLabels = new Map<HeaderKind, { label: string; x: number }>();
    const headerLineYs: number[] = [];
    for (const line of windowLines) {
      let matchedLine = false;
      for (const cell of line.cells) {
        const kind = classifyHeaderCell(cell.text);
        if (!kind) {
          continue;
        }
        matchedLine = true;
        const x = matches.get(kind);
        if (x == null || cell.x < x) {
          matches.set(kind, cell.x);
          matchLabels.set(kind, { label: normalizeText(cell.text), x: cell.x });
        }
      }
      if (matchedLine) {
        headerLineYs.push(line.y);
      }
    }

    const hasDate = matches.has('date') || matches.has('valueDate');
    const hasAmount =
      matches.has('debit') ||
      matches.has('credit') ||
      matches.has('amount') ||
      matches.has('combinedAmount');
    // Date + amount is the minimum; a third recognised kind (description,
    // balance, ...) makes it solid. Two-kind windows are accepted but score
    // lower, so a fuller header elsewhere on the page still wins.
    if (!hasDate || !hasAmount || matches.size < 2) {
      continue;
    }

    let score = 0;
    for (const kind of matches.keys()) {
      switch (kind) {
        case 'date':
        case 'valueDate':
          score += 4;
          break;
        case 'debit':
        case 'credit':
        case 'combinedAmount':
          score += 3;
          break;
        case 'amount':
          score += 2;
          break;
        case 'balance':
        case 'description':
        case 'type':
          score += 1;
          break;
        default:
          score += 0.5;
      }
    }

    if (!best || score > best.score) {
      const anchors: PdfHeaderAnchors = {};
      for (const [kind, x] of matches) {
        if (kind === 'combinedAmount') {
          anchors.combinedAmount = x;
          anchors.amount ??= x;
        } else {
          anchors[kind] = x;
        }
      }

      best = {
        anchors,
        // The table body starts below the lowest recognized header line.
        bottomY: Math.min(...headerLineYs),
        score,
        labels: Array.from(matchLabels.values())
          .sort((a, b) => a.x - b.x)
          .map((entry) => entry.label),
      };
    }
  }

  return best;
}

function mergeAnchors(
  base: PdfHeaderAnchors,
  override: PdfHeaderAnchors,
): PdfHeaderAnchors {
  const merged: PdfHeaderAnchors = { ...base };
  const keys: (keyof PdfHeaderAnchors)[] = [
    'serial',
    'date',
    'valueDate',
    'cheque',
    'description',
    'debit',
    'credit',
    'amount',
    'balance',
    'type',
    'combinedAmount',
  ];
  for (const key of keys) {
    if (override[key] != null) {
      merged[key] = override[key];
    }
  }
  return merged;
}

export function parseMoneyMinor(text: string): number | null {
  const cleaned = normalizeText(text)
    .replace(/\b(INR|USD|EUR|GBP|RS\.?|DR|CR)\b/gi, '')
    // Attached trailing marker, e.g. "50000.00CR".
    .replace(/(\d)(?:DR|CR)\s*\)?\s*$/i, '$1')
    .replace(/[₹$€£,\s()]/g, '')
    .replace(/^[+-]/, '');

  if (!/^\d+(?:\.\d{1,4})?$/.test(cleaned)) {
    return null;
  }

  const [whole, fraction = ''] = cleaned.split('.');
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2));
  return Number.isSafeInteger(minor) ? minor : null;
}

function pickTransactionAndBalance(
  amounts: readonly AmountCell[],
  anchors: PdfHeaderAnchors,
): { transaction: AmountCell | null; balance: AmountCell | null } {
  if (!amounts.length) {
    return { balance: null, transaction: null };
  }

  let balanceIndex = -1;
  if (anchors.balance != null) {
    const balanceX = anchors.balance - 6;
    for (let index = amounts.length - 1; index >= 0; index -= 1) {
      if (amounts[index].cell.x >= balanceX) {
        balanceIndex = index;
        break;
      }
    }
  } else if (amounts.length >= 2) {
    balanceIndex = amounts.length - 1;
  }

  const transactionCandidates = amounts.filter(
    (_, index) => index !== balanceIndex,
  );

  return {
    balance: balanceIndex >= 0 ? amounts[balanceIndex] : null,
    transaction:
      transactionCandidates[transactionCandidates.length - 1] ?? null,
  };
}

function classifyColumns(
  amount: AmountCell,
  anchors: PdfHeaderAnchors,
): 'debit' | 'credit' | null {
  if (anchors.combinedAmount != null) {
    return null;
  }
  if (anchors.debit != null && anchors.credit != null) {
    if (anchors.debit < anchors.credit) {
      return amount.right < anchors.credit ? 'debit' : 'credit';
    }
    return amount.right < anchors.debit ? 'credit' : 'debit';
  }
  if (anchors.credit != null && anchors.debit == null) {
    return 'credit';
  }
  if (anchors.debit != null && anchors.credit == null) {
    return 'debit';
  }
  return null;
}

function amountTextMarker(text: string): 'credit' | 'debit' | null {
  const match = /(?:^|[^A-Za-z])(CR|DR)(?:[^A-Za-z]|$)/i.exec(text);
  if (!match) return null;
  return match[1].toUpperCase() === 'CR' ? 'credit' : 'debit';
}

function classifyCandidate(
  candidate: RowCandidate,
  previousBalance: number | null,
  inferFromBalance: boolean,
): 'debit' | 'credit' {
  const amountText = normalizeText(candidate.transaction.cell.text);
  const marker = amountTextMarker(amountText);
  if (marker === 'credit') {
    return 'credit';
  }
  if (marker === 'debit') {
    return 'debit';
  }
  if (/^\(.*\)$/.test(amountText) || amountText.startsWith('-')) {
    return 'debit';
  }
  if (amountText.startsWith('+')) {
    return 'credit';
  }

  const typeCell = findTypeCell(candidate.line, candidate.anchors);
  if (typeCell) {
    return /^(cr|credit|c)$/i.test(typeCell) ? 'credit' : 'debit';
  }

  const byColumn = classifyColumns(
    candidate.transaction,
    candidate.anchors,
  );
  if (byColumn) {
    return byColumn;
  }

  const transactionMinor = parseMoneyMinor(amountText);
  const balanceMinor = candidate.balance
    ? parseMoneyMinor(candidate.balance.cell.text)
    : null;

  if (
    inferFromBalance &&
    transactionMinor != null &&
    transactionMinor > 0 &&
    balanceMinor != null &&
    previousBalance != null
  ) {
    // Rows are classified in chronological order, so a credit adds to the
    // previous balance and a debit subtracts from it.
    const creditDistance = Math.abs(
      previousBalance + transactionMinor - balanceMinor,
    );
    const debitDistance = Math.abs(
      previousBalance - transactionMinor - balanceMinor,
    );
    if (creditDistance < debitDistance) {
      return 'credit';
    }
  }

  return 'debit';
}

function detectStatementOrder(
  candidates: readonly RowCandidate[],
): 'ascending' | 'descending' | 'unknown' {
  let firstDate: string | null = null;

  for (const candidate of candidates) {
    if (firstDate == null) {
      firstDate = candidate.dateKey;
      continue;
    }
    if (candidate.dateKey > firstDate) {
      return 'ascending';
    }
    if (candidate.dateKey < firstDate) {
      return 'descending';
    }
  }

  return 'unknown';
}

interface RowBuildStats {
  linesWithDate: number;
  dateLinesWithoutAmount: number;
}

function buildRowCandidates(
  pages: readonly PdfTextPage[],
  globalHeader: PdfHeader,
  precomputedPageLines?: readonly PdfLine[][],
  stats?: RowBuildStats,
): RowCandidate[] {
  const candidates: RowCandidate[] = [];

  for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
    const page = pages[pageIndex];
    const lines = precomputedPageLines?.[pageIndex] ?? buildPdfLines(page.items);
    const pageHeader = detectPageHeader(lines);
    const anchors = mergeAnchors(
      globalHeader.anchors,
      pageHeader?.anchors ?? {},
    );
    const bottomY = pageHeader?.bottomY ?? globalHeader.bottomY;

    let pendingDescription: { text: string; y: number; count: number } | null = null;
    let lastCandidate: { candidate: RowCandidate; y: number; continuation: number } | null =
      null;

    for (const line of lines) {
      if (line.y >= bottomY - 1) {
        continue;
      }

      const dateCell = findDateCell(line, anchors);
      const amounts = findAmountCells(line, anchors);
      if (dateCell) {
        if (stats) stats.linesWithDate += 1;
        if (!amounts.length && stats) stats.dateLinesWithoutAmount += 1;
      }

      if (!dateCell) {
        if (amounts.length > 0) {
          lastCandidate = null;
          pendingDescription = null;
          continue;
        }

        const text = collectContinuationText(line, anchors);
        if (!text || looksLikePageNoise(text)) {
          continue;
        }

        if (
          lastCandidate &&
          lastCandidate.y - line.y > 0 &&
          lastCandidate.y - line.y <= 18 &&
          lastCandidate.continuation < 6
        ) {
          lastCandidate.candidate.description = normalizeText(
            `${lastCandidate.candidate.description} ${text}`,
          );
          lastCandidate.continuation += 1;
          lastCandidate.y = line.y;
          continue;
        }

        if (line.y < bottomY - 20) {
          if (
            pendingDescription &&
            pendingDescription.y - line.y > 0 &&
            pendingDescription.y - line.y <= 18 &&
            pendingDescription.count < 6
          ) {
            pendingDescription = {
              text: normalizeText(`${pendingDescription.text} ${text}`),
              y: line.y,
              count: pendingDescription.count + 1,
            };
          } else {
            pendingDescription = { text, y: line.y, count: 1 };
          }
        }
        continue;
      }

      if (!amounts.length) {
        lastCandidate = null;
        continue;
      }

      const { balance, transaction } = pickTransactionAndBalance(
        amounts,
        anchors,
      );
      if (!transaction) {
        lastCandidate = null;
        continue;
      }

      const typeCell = findTypeCell(line, anchors);
      let description = collectDescription(
        line,
        anchors,
        dateCell,
        amounts,
        typeCell,
      );

      if (
        pendingDescription &&
        pendingDescription.y - line.y <= 24 &&
        pendingDescription.y > line.y
      ) {
        description = normalizeText(
          `${pendingDescription.text} ${description}`,
        );
      }
      pendingDescription = null;

      if (!description) {
        description = 'PDF statement item';
      }

      const candidate: RowCandidate = {
        anchors,
        balance,
        dateKey: dateCell.dateKey,
        dateRaw: dateCell.raw,
        description,
        line,
        monthKey: dateCell.monthKey,
        transaction,
      };
      candidates.push(candidate);
      lastCandidate = { candidate, continuation: 0, y: line.y };
    }
  }

  return candidates;
}

function computeBalanceMatchRate(
  candidates: readonly RowCandidate[],
): number | null {
  const order = detectStatementOrder(candidates);
  const chronological =
    order === 'descending' ? [...candidates].reverse() : candidates;
  let checked = 0;
  let matched = 0;
  let previousBalance: number | null = null;
  for (const candidate of chronological) {
    const balance = candidate.balance
      ? parseMoneyMinor(candidate.balance.cell.text)
      : null;
    const transaction = parseMoneyMinor(candidate.transaction.cell.text);
    if (
      previousBalance != null &&
      balance != null &&
      transaction != null &&
      transaction > 0
    ) {
      checked += 1;
      if (
        previousBalance + transaction === balance ||
        previousBalance - transaction === balance
      ) {
        matched += 1;
      }
    }
    previousBalance = balance;
  }
  return checked > 0 ? matched / checked : null;
}

function scoreCandidates(
  candidates: readonly RowCandidate[],
  stats: RowBuildStats,
  headerFound: boolean,
  balanceMatchRate: number | null,
): number {
  if (!candidates.length) {
    return 0;
  }
  const dateRate =
    stats.linesWithDate > 0
      ? Math.min(1, candidates.length / stats.linesWithDate)
      : 0;
  const descriptionRate =
    candidates.filter(
      (candidate) =>
        candidate.description && candidate.description !== 'PDF statement item',
    ).length / candidates.length;
  let score =
    0.45 * dateRate +
    0.25 * descriptionRate +
    0.3 * (balanceMatchRate ?? 0.5);
  if (headerFound) score += 0.05;
  else score -= 0.05;
  return Math.round(Math.max(0, Math.min(1, score)) * 100) / 100;
}

const OPENING_BALANCE_LABEL =
  /\b(?:opening\s+balance|brought\s+forward|balance\s+b\/?f)\b/i;
const CLOSING_BALANCE_LABEL =
  /\b(?:closing\s+balance|carried\s+forward|balance\s+c\/?f)\b/i;

function balanceAmountFromLine(line: PdfLine): number | null {
  const amounts: { x: number; value: number }[] = [];
  for (const cell of line.cells) {
    const value = parseBalanceMinor(cell.text);
    if (value != null) {
      amounts.push({ x: cell.x, value });
    }
  }
  if (amounts.length > 0) {
    amounts.sort((a, b) => a.x - b.x);
    return amounts[amounts.length - 1].value;
  }

  // Some PDFs merge the label and amount into one text item.
  const text = normalizeText(line.text);
  const trailing =
    /([-+]?\(?(?:₹|INR|RS\.?)?\s*\d[\d,]*(?:\.\d{1,2})?\)?(?:\s*(?:CR|DR))?)\s*$/i.exec(
      text,
    );
  if (!trailing) {
    return null;
  }
  const token = trailing[1];
  if (!/[.,₹$€£]|(?:INR|RS|CR|DR)/i.test(token)) {
    return null;
  }
  return parseBalanceMinor(token);
}

/**
 * Finds statement-level opening/closing balance rows and the covered period
 * from positioned PDF text. Summary rows are never emitted as transactions.
 */
export function extractPdfStatementHints(
  pages: readonly PdfTextPage[],
): StatementBalanceHints {
  const lines = pages.flatMap((page) => buildPdfLines(page.items));
  const hints: StatementBalanceHints = {};
  const period = extractStatementPeriod(
    lines.map((line) => line.text).join('\n'),
  );
  if (period.periodStart) hints.periodStart = period.periodStart;
  if (period.periodEnd) hints.periodEnd = period.periodEnd;

  for (const line of lines) {
    const firstCellText = line.cells[0]?.text.trim() ?? '';
    const hasDate = line.cells.some((cell) => findDateMatch(cell.text) != null);
    const text = line.text;
    const isOpening =
      OPENING_BALANCE_LABEL.test(text) &&
      (!hasDate || OPENING_BALANCE_LABEL.test(firstCellText));
    const isClosing =
      CLOSING_BALANCE_LABEL.test(text) &&
      (!hasDate || CLOSING_BALANCE_LABEL.test(firstCellText));
    if (!isOpening && !isClosing) {
      continue;
    }
    if (isOpening && isClosing) {
      continue;
    }
    const amount = balanceAmountFromLine(line);
    if (amount == null) {
      continue;
    }
    if (isOpening && hints.openingBalanceMinor == null) {
      hints.openingBalanceMinor = amount;
    } else if (isClosing && hints.closingBalanceMinor == null) {
      hints.closingBalanceMinor = amount;
    }
  }

  return hints;
}

export interface PdfPositionedParseResult {
  rows: RawStatementRow[] | null;
  diagnostics: PdfParseDiagnostics;
}

/**
 * Reconstructs statement rows from PDF text coordinates and reports
 * extraction diagnostics (counts and reasons only — no transaction data).
 *
 * Prefers a recognised table header; when none is found, infers columns
 * from the data itself and accepts the result only if it scores well.
 */
export function parsePositionedPages(
  pages: readonly PdfTextPage[],
): PdfPositionedParseResult {
  const pageLines = pages.map((page) => buildPdfLines(page.items));
  const allLines = pageLines.flat();
  const lineCount = allLines.filter((line) => line.text.trim()).length;
  const dateLineCount = allLines.filter((line) =>
    line.cells.some((cell) => findDateMatch(cell.text)),
  ).length;
  const amountLineCount = allLines.filter((line) =>
    line.cells.some((cell) => toAmountCell(cell)),
  ).length;

  let globalHeader: PdfHeader | null = null;
  for (const lines of pageLines) {
    const header = detectPageHeader(lines);
    if (header && (!globalHeader || header.score > globalHeader.score)) {
      globalHeader = header;
    }
  }

  const stats: RowBuildStats = { linesWithDate: 0, dateLinesWithoutAmount: 0 };
  const inferredColumns = !globalHeader;
  const effectiveHeader: PdfHeader = globalHeader ?? {
    anchors: {},
    bottomY: Number.POSITIVE_INFINITY,
    score: 0,
  };
  const candidates = buildRowCandidates(
    pages,
    effectiveHeader,
    pageLines,
    stats,
  );
  const headerFound = globalHeader != null;
  const balanceMatchRate = computeBalanceMatchRate(candidates);
  const confidence = scoreCandidates(
    candidates,
    stats,
    headerFound,
    balanceMatchRate,
  );

  const reasons: string[] = [];
  if (!headerFound && candidates.length > 0) {
    reasons.push(
      'Table header not recognised; columns were inferred from cell positions.',
    );
  }
  if (candidates.length === 0) {
    if (dateLineCount === 0) {
      reasons.push('No parseable dates were found in the PDF text.');
    } else if (amountLineCount === 0) {
      reasons.push('Dates were found but no amount-like cells were found.');
    } else if (stats.dateLinesWithoutAmount > 0) {
      reasons.push(
        `${stats.dateLinesWithoutAmount} dated line(s) had no recognisable amount cell.`,
      );
    } else {
      reasons.push('No lines contained both a parseable date and an amount.');
    }
  }
  if (balanceMatchRate != null && balanceMatchRate < 0.5) {
    reasons.push(
      'Running balances rarely reconcile with transaction amounts; check the preview carefully.',
    );
  }

  const diagnostics: PdfParseDiagnostics = {
    pageCount: pages.length,
    lineCount,
    dateLineCount,
    amountLineCount,
    headerFound,
    inferredColumns,
    headerKinds: globalHeader
      ? Object.keys(globalHeader.anchors).sort()
      : [],
    headerLabels: globalHeader?.labels ?? [],
    rowCandidateCount: candidates.length,
    confidence,
    balanceMatchRate:
      balanceMatchRate == null
        ? null
        : Math.round(balanceMatchRate * 100) / 100,
    reasons,
  };

  if (!headerFound && (candidates.length === 0 || confidence < 0.5)) {
    return { diagnostics, rows: null };
  }

  const order = detectStatementOrder(candidates);

  // Running balances only make sense in chronological order. Statements are
  // often newest-first, so reverse that case before classifying.
  const chronological =
    order === 'descending' ? [...candidates].reverse() : candidates;
  const classifications = new Map<RowCandidate, 'debit' | 'credit'>();
  let previousBalance: number | null = null;

  for (const candidate of chronological) {
    classifications.set(
      candidate,
      classifyCandidate(
        candidate,
        previousBalance,
        order !== 'unknown',
      ),
    );
    previousBalance = candidate.balance
      ? parseMoneyMinor(candidate.balance.cell.text)
      : null;
  }

  const rows = candidates.map((candidate) => {
    const classification = classifications.get(candidate) ?? 'debit';
    return {
      balanceRaw: candidate.balance
        ? normalizeText(candidate.balance.cell.text)
        : undefined,
      creditRaw:
        classification === 'credit'
          ? normalizeText(candidate.transaction.cell.text)
          : undefined,
      dateRaw: candidate.dateRaw,
      debitRaw:
        classification === 'debit'
          ? normalizeText(candidate.transaction.cell.text)
          : undefined,
      description: candidate.description,
    };
  });

  return { diagnostics, rows };
}

/**
 * Backwards-compatible wrapper: returns `null` when no usable table (header
 * or inferred columns) could be reconstructed.
 */
export function extractRowsFromPositionedPages(
  pages: readonly PdfTextPage[],
): RawStatementRow[] | null {
  return parsePositionedPages(pages).rows;
}

export function pageTextLines(page: PdfTextPage): PdfLine[] {
  return buildPdfLines(page.items);
}
