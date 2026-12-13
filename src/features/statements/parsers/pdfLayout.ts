import {
  parseStatementDate,
} from '@/features/statements/normalizer';
import type { RawStatementRow } from '@/features/statements/types';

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

type HeaderKind =
  | 'serial'
  | 'date'
  | 'cheque'
  | 'description'
  | 'debit'
  | 'credit'
  | 'amount'
  | 'balance'
  | 'type'
  | 'combinedAmount';

const LINE_Y_TOLERANCE = 2.5;
const HEADER_WINDOW_HEIGHT = 20;

const DATE_TOKEN_REGEX =
  /(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[\s-][A-Za-z]{3,9}[\s,-]+\d{2,4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{2,4})\b/;

const AMOUNT_CELL_REGEX =
  /^(?:₹|INR|RS\.?|USD|EUR|GBP|\$|€|£)?\s*[-+]?\(?\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?\)?\s*\(?(?:DR|CR)?\)?$/i;

function normalizeText(text: string): string {
  return text.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function normalizeLabel(text: string): string {
  return normalizeText(text).toLowerCase().replace(/[.:]/g, '');
}

function classifyHeaderCell(text: string): HeaderKind | null {
  const label = normalizeLabel(text);
  if (!label || label.length > 60) {
    return null;
  }

  // Match complete header labels, not data cells that merely contain a
  // word like "WITHDRAWAL" or "CREDIT" in a transaction description.
  if (/^(dr\s*\/\s*cr|drcr|debit\s*\/\s*credit|debit\s*&\s*credit)$/.test(label)) {
    return 'combinedAmount';
  }
  if (
    /^(withdrawal|withdrawals|debit|debits)(\s+(amount|amt))?(\s*\([^)]*\))?$/.test(
      label,
    )
  ) {
    return 'debit';
  }
  if (
    /^(deposit|deposits|credit|credits)(\s+(amount|amt))?(\s*\([^)]*\))?$/.test(
      label,
    )
  ) {
    return 'credit';
  }
  if (
    /^((running|available|closing|opening)\s+)?balance(\s+(amount|amt))?(\s*\([^)]*\))?$/.test(
      label,
    )
  ) {
    return 'balance';
  }
  if (
    /^((transaction|txn|value|posted|posting|booking)\s+)?date(\s*\([^)]*\))?$/.test(
      label,
    )
  ) {
    return 'date';
  }
  if (
    /^(transaction\s+)?(remarks?|narration|description|particulars|details)(\s*\/\s*(remarks?|narration|description|particulars|details))?(\s*\([^)]*\))?$/.test(
      label,
    )
  ) {
    return 'description';
  }
  if (
    /^(cheque|check|chq)(\s+(no|number|num|reference|ref))?(\s*\([^)]*\))?$/.test(
      label,
    )
  ) {
    return 'cheque';
  }
  if (/^(type|txn\s+type|transaction\s+type|dr\s*\/\s*cr|drcr)$/.test(label)) {
    return 'type';
  }
  if (/^(amount|amt)(\s*\([^)]*\))?$/.test(label)) {
    return 'amount';
  }
  if (/^(s\s*no|sr\s*no|sno|serial(\s+no)?|#)$/.test(label)) {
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

function findDateMatch(text: string): {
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
    if (anchors.date != null) {
      return (
        Math.abs(a.cell.x - anchors.date) - Math.abs(b.cell.x - anchors.date)
      );
    }
    return a.cell.x - b.cell.x;
  });

  return candidates[0];
}

function toAmountCell(cell: PdfLineCell): AmountCell | null {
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

    if (anchors.description != null && cell.x < anchors.description - 2) {
      // Serial numbers and cheque numbers live to the left of the remarks
      // column. Only treat values from the remarks column onward as amounts.
      continue;
    }

    if (anchors.description == null) {
      if (anchors.date != null && cell.x < anchors.date + 10) {
        continue;
      }
      if (
        anchors.cheque != null &&
        Math.abs(cell.x - anchors.cheque) < 12 &&
        !/[.,₹$€£]/.test(cell.text)
      ) {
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
  const rightBoundary =
    amounts.length > 0
      ? Math.min(...amounts.map((amount) => amount.cell.x)) - 1
      : Number.POSITIVE_INFINITY;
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
  const leftBoundary = anchors.description ?? (anchors.date ?? 0) + 40;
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
    /^(opening|closing) balance\b/i.test(text) ||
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
      next < lines.length && topY - lines[next].y <= HEADER_WINDOW_HEIGHT;
      next += 1
    ) {
      // A data row containing an actual date value is never a header line.
      if (!lineHasDateValue(lines[next])) {
        windowLines.push(lines[next]);
      }
    }

    if (!windowLines.length) {
      continue;
    }

    const matches = new Map<HeaderKind, number>();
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
        }
      }
      if (matchedLine) {
        headerLineYs.push(line.y);
      }
    }

    const hasDate = matches.has('date');
    const hasAmount =
      matches.has('debit') ||
      matches.has('credit') ||
      matches.has('amount') ||
      matches.has('combinedAmount');
    if (!hasDate || !hasAmount || matches.size < 3) {
      continue;
    }

    let score = 0;
    for (const kind of matches.keys()) {
      switch (kind) {
        case 'date':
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

function parseMoneyMinor(text: string): number | null {
  const cleaned = normalizeText(text)
    .replace(/\b(INR|USD|EUR|GBP|RS\.?|DR|CR)\b/gi, '')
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
    return amount.right < anchors.credit ? 'debit' : 'credit';
  }
  if (anchors.credit != null && anchors.debit == null) {
    return 'credit';
  }
  if (anchors.debit != null && anchors.credit == null) {
    return 'debit';
  }
  return null;
}

function classifyCandidate(
  candidate: RowCandidate,
  previousBalance: number | null,
  inferFromBalance: boolean,
): 'debit' | 'credit' {
  const amountText = normalizeText(candidate.transaction.cell.text);
  if (/\bCR\b/i.test(amountText)) {
    return 'credit';
  }
  if (/\bDR\b/i.test(amountText)) {
    return 'debit';
  }
  if (/^\(.*\)$/.test(amountText) || amountText.startsWith('-')) {
    return 'debit';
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

function buildRowCandidates(
  pages: readonly PdfTextPage[],
  globalHeader: PdfHeader,
): RowCandidate[] {
  const candidates: RowCandidate[] = [];

  for (const page of pages) {
    const lines = buildPdfLines(page.items);
    const pageHeader = detectPageHeader(lines);
    const anchors = mergeAnchors(
      globalHeader.anchors,
      pageHeader?.anchors ?? {},
    );
    const bottomY = pageHeader?.bottomY ?? globalHeader.bottomY;

    let pendingDescription: { text: string; y: number } | null = null;
    let lastCandidate: { candidate: RowCandidate; y: number; continuation: number } | null =
      null;

    for (const line of lines) {
      if (line.y >= bottomY - 1) {
        continue;
      }

      const dateCell = findDateCell(line, anchors);
      const amounts = findAmountCells(line, anchors);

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
          lastCandidate.y - line.y <= 10 &&
          lastCandidate.continuation < 2
        ) {
          lastCandidate.candidate.description = normalizeText(
            `${lastCandidate.candidate.description} ${text}`,
          );
          lastCandidate.continuation += 1;
          lastCandidate.y = line.y;
          continue;
        }

        if (line.y < bottomY - 20) {
          pendingDescription = { text, y: line.y };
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

/**
 * Reconstructs statement rows from PDF text coordinates.
 *
 * Returns `null` when the document does not expose a recognizable table
 * header, so callers can fall back to plain line parsing.
 */
export function extractRowsFromPositionedPages(
  pages: readonly PdfTextPage[],
): RawStatementRow[] | null {
  const pageLines = pages.map((page) => buildPdfLines(page.items));

  let globalHeader: PdfHeader | null = null;
  for (const lines of pageLines) {
    const header = detectPageHeader(lines);
    if (header && (!globalHeader || header.score > globalHeader.score)) {
      globalHeader = header;
    }
  }

  if (!globalHeader) {
    return null;
  }

  const candidates = buildRowCandidates(pages, globalHeader);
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

  return candidates.map((candidate) => {
    const classification = classifications.get(candidate) ?? 'debit';
    return {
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
}

export function pageTextLines(page: PdfTextPage): PdfLine[] {
  return buildPdfLines(page.items);
}
