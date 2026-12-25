import type { RawStatementRow } from '@/features/statements/types';
import {
  buildPdfLines,
  classifyHeaderCell,
  findDateMatch,
  parseMoneyMinor,
  toAmountCell,
  type HeaderKind,
  type PdfLineCell,
  type PdfTextPage,
} from './pdfLayout';

export type PdfColumnRole =
  | 'date'
  | 'valueDate'
  | 'description'
  | 'debit'
  | 'credit'
  | 'amount'
  | 'balance'
  | 'reference'
  | 'type'
  | 'ignore';

export type PdfColumnMapping = Record<string, PdfColumnRole>;

export interface PdfColumnCluster {
  id: string;
  centerX: number;
  left: number;
  right: number;
  headerLabel: string;
  guessedRole: PdfColumnRole;
  samples: string[];
}

export interface PdfColumnTemplate {
  id: string;
  /** Null means the template applies to any account. */
  accountId?: string | null;
  name: string;
  fingerprint: string;
  mapping: PdfColumnMapping;
  createdAt: number;
  updatedAt: number;
}

const KIND_TO_ROLE: Record<HeaderKind, PdfColumnRole> = {
  serial: 'ignore',
  date: 'date',
  valueDate: 'valueDate',
  cheque: 'reference',
  description: 'description',
  debit: 'debit',
  credit: 'credit',
  amount: 'amount',
  balance: 'balance',
  type: 'type',
  combinedAmount: 'amount',
};

interface ClusterAcc {
  minX: number;
  maxX: number;
  centerSum: number;
  cells: PdfLineCell[];
}

function normalizeForFingerprint(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.:()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function columnFingerprint(clusters: readonly PdfColumnCluster[]): string {
  const labels = clusters
    .map((cluster) => normalizeForFingerprint(cluster.headerLabel))
    .filter(Boolean);
  if (labels.length >= 2) {
    return labels.join('|');
  }
  return clusters.map((cluster) => cluster.guessedRole).join('|');
}

export function findMatchingTemplate(
  clusters: readonly PdfColumnCluster[],
  templates: readonly PdfColumnTemplate[],
  accountId?: string | null,
): PdfColumnTemplate | null {
  const fingerprint = columnFingerprint(clusters);
  const labelSet = new Set(
    clusters
      .map((cluster) => normalizeForFingerprint(cluster.headerLabel))
      .filter(Boolean),
  );
  const candidates = accountId
    ? templates.filter(
        (template) =>
          template.accountId == null || template.accountId === accountId,
      )
    : templates;
  let best: PdfColumnTemplate | null = null;
  let bestScore = 0;
  for (const template of candidates) {
    let score = 0;
    if (template.fingerprint === fingerprint) {
      score = 1;
    } else {
      const templateLabels = new Set(
        template.fingerprint.split('|').filter(Boolean),
      );
      const intersection = [...labelSet].filter((label) =>
        templateLabels.has(label),
      ).length;
      const union = new Set([...labelSet, ...templateLabels]).size;
      score = union > 0 ? intersection / union : 0;
      const templateColumns = Object.keys(template.mapping).length;
      if (templateColumns === clusters.length) {
        score = Math.min(1, score + 0.2);
      }
    }
    const preferAccount =
      accountId != null &&
      template.accountId === accountId &&
      best?.accountId !== accountId;
    if (score > bestScore || (score === bestScore && preferAccount)) {
      bestScore = score;
      best = template;
    }
  }
  return bestScore >= 0.65 ? best : null;
}

export function mappingHasDate(mapping: PdfColumnMapping): boolean {
  const roles = Object.values(mapping);
  return roles.includes('date') || roles.includes('valueDate');
}

export function mappingHasAmount(mapping: PdfColumnMapping): boolean {
  const roles = Object.values(mapping);
  return (
    roles.includes('debit') ||
    roles.includes('credit') ||
    roles.includes('amount')
  );
}

/**
 * Assigns a role to one column. Roles other than "ignore" are exclusive:
 * moving Date onto a second column clears it from the previous one.
 */
export function assignExclusiveRole(
  clusters: readonly PdfColumnCluster[],
  mapping: PdfColumnMapping,
  clusterId: string,
  role: PdfColumnRole,
): PdfColumnMapping {
  const next: PdfColumnMapping = {};
  for (const cluster of clusters) {
    const current = mapping[cluster.id] ?? cluster.guessedRole ?? 'ignore';
    next[cluster.id] =
      cluster.id === clusterId
        ? role
        : current === role && role !== 'ignore'
          ? 'ignore'
          : current;
  }
  return next;
}

export function buildColumnClusters(
  pages: readonly PdfTextPage[],
): PdfColumnCluster[] {
  const accs: ClusterAcc[] = [];
  const assign = (cell: PdfLineCell) => {
    const center = cell.x + cell.width / 2;
    let bestAcc: ClusterAcc | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const acc of accs) {
      const centerDistance = Math.abs(acc.centerSum / acc.cells.length - center);
      if (centerDistance < bestDistance) {
        bestDistance = centerDistance;
        bestAcc = acc;
      }
    }
    if (bestAcc && bestDistance <= 30) {
      bestAcc.cells.push(cell);
      bestAcc.minX = Math.min(bestAcc.minX, cell.x);
      bestAcc.maxX = Math.max(bestAcc.maxX, cell.x + cell.width);
      bestAcc.centerSum += center;
      return;
    }
    // Keep left-aligned wrapped text lines (e.g. multi-line Particulars)
    // in the same column cluster even when short/long lines differ in center.
    if (toAmountCell(cell) == null && !findDateMatch(cell.text)) {
      const leftAlignedAcc = accs.find(
        (acc) =>
          Math.abs(acc.minX - cell.x) <= 10 &&
          acc.cells.some(
            (existing) =>
              toAmountCell(existing) == null && !findDateMatch(existing.text),
          ),
      );
      if (leftAlignedAcc) {
        leftAlignedAcc.cells.push(cell);
        leftAlignedAcc.minX = Math.min(leftAlignedAcc.minX, cell.x);
        leftAlignedAcc.maxX = Math.max(leftAlignedAcc.maxX, cell.x + cell.width);
        leftAlignedAcc.centerSum += center;
        return;
      }
    }
    accs.push({
      minX: cell.x,
      maxX: cell.x + cell.width,
      centerSum: center,
      cells: [cell],
    });
  };

  for (const page of pages.slice(0, 3)) {
    for (const line of buildPdfLines(page.items)) {
      if (line.cells.length < 2 || isNoiseLine(line.text)) {
        continue;
      }
      for (const cell of line.cells) {
        assign(cell);
      }
    }
  }

  accs.sort(
    (a, b) => a.centerSum / a.cells.length - b.centerSum / b.cells.length,
  );

  const clusters: PdfColumnCluster[] = accs.map((acc, index) => {
    const headerCells = acc.cells.filter(
      (cell) => classifyHeaderCell(cell.text) != null,
    );
    let headerLabel = '';
    let guessedRole: PdfColumnRole | null = null;
    if (headerCells.length > 0) {
      const kindCounts = new Map<HeaderKind, number>();
      for (const cell of headerCells) {
        const kind = classifyHeaderCell(cell.text);
        if (kind) kindCounts.set(kind, (kindCounts.get(kind) ?? 0) + 1);
      }
      const dominantKind = [...kindCounts.entries()].sort(
        (a, b) => b[1] - a[1],
      )[0]?.[0];
      if (dominantKind) {
        guessedRole = KIND_TO_ROLE[dominantKind];
        headerLabel =
          headerCells.find((cell) => classifyHeaderCell(cell.text) === dominantKind)
            ?.text ?? '';
      }
    }

    const dateCount = acc.cells.filter(
      (cell) => findDateMatch(cell.text),
    ).length;
    const amountCount = acc.cells.filter(
      (cell) => toAmountCell(cell),
    ).length;
    const integerCount = acc.cells.filter((cell) =>
      /^\d[\d-]*$/.test(cell.text.trim()),
    ).length;
    const avgLength =
      acc.cells.reduce((sum, cell) => sum + cell.text.length, 0) /
      Math.max(1, acc.cells.length);
    const dateRate = dateCount / Math.max(1, acc.cells.length);
    const amountRate = amountCount / Math.max(1, acc.cells.length);

    if (!guessedRole) {
      if (dateRate >= 0.4) {
        guessedRole = 'date';
      } else if (amountRate >= 0.5) {
        guessedRole =
          integerCount / Math.max(1, acc.cells.length) >= 0.8
            ? 'reference'
            : 'amount';
      } else if (avgLength >= 6) {
        guessedRole = 'description';
      } else {
        guessedRole = 'ignore';
      }
    }

    const samples: string[] = [];
    for (const cell of acc.cells) {
      if (classifyHeaderCell(cell.text)) continue;
      if (!samples.includes(cell.text)) samples.push(cell.text);
      if (samples.length >= 4) break;
    }

    return {
      id: `col-${index}`,
      centerX: acc.centerSum / acc.cells.length,
      left: acc.minX,
      right: acc.maxX,
      headerLabel,
      guessedRole,
      samples,
    };
  });

  // With several amount-like columns and no header guidance, treat the
  // rightmost as balance (users can still correct every guess).
  const amountClusters = clusters.filter(
    (cluster) => cluster.guessedRole === 'amount',
  );
  if (amountClusters.length >= 2) {
    amountClusters[amountClusters.length - 1].guessedRole = 'balance';
  }

  return clusters;
}

interface Fragment {
  dateRaw: string;
  dateKey: string;
  descParts: string[];
  debitText?: string;
  creditText?: string;
  amountText?: string;
  balanceText?: string;
  typeText?: string;
  y: number;
  lastY: number;
  continuations: number;
}

const TRAILING_AMOUNT_REGEX =
  /(?:₹|INR|RS\.?)?\s*[-+]?\(?\d[\d,]*(?:\.\d{1,2})?\)?\s*(?:DR|CR)?$/i;

function amountFromText(text: string): string | null {
  const trimmed = text.trim();
  if (parseMoneyMinor(trimmed) != null) {
    return trimmed;
  }
  // Trailing-minus / "/-" debit notations used by some banks.
  const minusCore = trimmed.replace(/\/-$/, '').replace(/-$/, '').trim();
  if (minusCore !== trimmed && parseMoneyMinor(minusCore) != null) {
    return minusCore;
  }
  const match = TRAILING_AMOUNT_REGEX.exec(trimmed);
  if (match && match.index > 0 && parseMoneyMinor(match[0]) != null) {
    return match[0].trim();
  }
  return null;
}

function stripTrailingAmount(text: string, amount: string): string {
  const index = text.lastIndexOf(amount);
  return (index >= 0 ? text.slice(0, index) : text).trim();
}

function isHeaderLine(cells: readonly PdfLineCell[]): boolean {
  const classified = cells.filter((cell) => classifyHeaderCell(cell.text));
  if (classified.length === 0) return false;
  if (classified.length === cells.length) return true;
  return classified.length >= 2 && classified.length >= cells.length / 2;
}

function isNoiseLine(text: string): boolean {
  return (
    /^page\s+\d+/i.test(text) ||
    /\b(computer generated|generated on)\b/i.test(text) ||
    /\b(opening|closing)\s+balance\b/i.test(text) ||
    /\b(brought|carried)\s+forward\b/i.test(text)
  );
}

export function buildRowsFromMapping(
  pages: readonly PdfTextPage[],
  clusters: readonly PdfColumnCluster[],
  mapping: PdfColumnMapping,
): RawStatementRow[] {
  const clusterById = new Map(clusters.map((cluster) => [cluster.id, cluster]));
  const roleOf = (clusterId: string): PdfColumnRole =>
    mapping[clusterId] ?? clusterById.get(clusterId)?.guessedRole ?? 'ignore';

  const assignCluster = (cell: PdfLineCell): PdfColumnCluster | null => {
    const center = cell.x + cell.width / 2;
    let best: PdfColumnCluster | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const cluster of clusters) {
      const overlap =
        Math.min(cell.x + cell.width, cluster.right) - Math.max(cell.x, cluster.left);
      const centerDistance = Math.abs(cluster.centerX - center);
      const score = overlap > 0 ? centerDistance * 0.1 : centerDistance;
      if (score < bestDistance) {
        bestDistance = score;
        best = cluster;
      }
    }
    return bestDistance <= 48 ? best : null;
  };

  const hasMappedDateColumn = clusters.some((cluster) => {
    const role = roleOf(cluster.id);
    return role === 'date' || role === 'valueDate';
  });
  const hasMappedAmountColumn = clusters.some((cluster) => {
    const role = roleOf(cluster.id);
    return role === 'debit' || role === 'credit' || role === 'amount';
  });

  const completed: Fragment[] = [];

  for (const page of pages) {
    let pending: Fragment | null = null;
    let pendingAmounts: Omit<Fragment, 'dateRaw' | 'dateKey' | 'descParts'> | null =
      null;
    let preDesc: { parts: string[]; lastY: number; count: number } | null = null;

    const flushPending = () => {
      if (pending && (pending.debitText || pending.creditText || pending.amountText)) {
        completed.push(pending);
      }
      pending = null;
    };

    for (const line of buildPdfLines(page.items)) {
      if (isHeaderLine(line.cells) || isNoiseLine(line.text)) {
        continue;
      }

      const byRole = new Map<PdfColumnRole, PdfLineCell[]>();
      for (const cell of line.cells) {
        const cluster = assignCluster(cell);
        if (!cluster) continue;
        const role = roleOf(cluster.id);
        const list = byRole.get(role) ?? [];
        list.push(cell);
        byRole.set(role, list);
      }
      const textsFor = (role: PdfColumnRole) =>
        (byRole.get(role) ?? []).map((cell) => cell.text.trim()).filter(Boolean);
      const firstAmountFor = (role: PdfColumnRole): string | undefined => {
        for (const text of textsFor(role)) {
          const amount = amountFromText(text);
          if (amount) return amount;
        }
        return undefined;
      };

      let dateRaw: string | null = null;
      let dateKey: string | null = null;
      for (const text of [...textsFor('date'), ...textsFor('valueDate')]) {
        const match = findDateMatch(text);
        if (match) {
          dateRaw = match.raw;
          dateKey = match.dateKey;
          break;
        }
      }
      if (!dateRaw && !hasMappedDateColumn) {
        for (const cell of line.cells) {
          const match = findDateMatch(cell.text);
          if (match) {
            dateRaw = match.raw;
            dateKey = match.dateKey;
            break;
          }
        }
      }

      const debitText = firstAmountFor('debit');
      const creditText = firstAmountFor('credit');
      let amountText = firstAmountFor('amount');
      const balanceText = firstAmountFor('balance');
      const typeText =
        textsFor('type').find((text) => /^(dr|cr|debit|credit|d|c)$/i.test(text)) ??
        textsFor('type')[0];

      const descParts: string[] = [];
      for (const text of textsFor('description')) {
        if (!hasMappedAmountColumn) {
          const trailing = amountFromText(text);
          if (trailing && !debitText && !creditText && !amountText) {
            amountText = trailing;
            const remainder = stripTrailingAmount(text, trailing);
            if (remainder) descParts.push(remainder);
            continue;
          }
        }
        if (hasMappedAmountColumn || parseMoneyMinor(text) == null) {
          descParts.push(text);
        }
      }
      if (!hasMappedAmountColumn && !debitText && !creditText && !amountText) {
        // Last resort: some generators emit a whole row as one text item, or
        // the amount ended up in an unmapped layout. Take a pure amount cell,
        // or a trailing amount inside a text cell, from anywhere on the line.
        for (const cell of line.cells) {
          const found = amountFromText(cell.text);
          if (!found) continue;
          const pure = found === cell.text.trim();
          const trustworthy = pure
            ? /[.,₹$€£]|\b(?:DR|CR)\b/i.test(found) || found.startsWith('(')
            : /\./.test(found) || /[₹$€£]|\b(?:DR|CR)\b/i.test(found);
          if (!trustworthy) continue;
          amountText = found;
          if (found !== cell.text.trim()) {
            let remainder = stripTrailingAmount(cell.text, found);
            if (dateRaw) remainder = remainder.replace(dateRaw, '').trim();
            if (
              remainder &&
              parseMoneyMinor(remainder) == null &&
              !descParts.includes(remainder)
            ) {
              descParts.push(remainder);
            }
          }
          break;
        }
      }
      if (descParts.length === 0 && dateRaw) {
        // Description may live in an unmapped/ignored column; fall back to
        // any non-date, non-amount cells on the line.
        for (const cell of line.cells) {
          const cluster = assignCluster(cell);
          if (!cluster || roleOf(cluster.id) !== 'ignore') continue;
          if (findDateMatch(cell.text) || parseMoneyMinor(cell.text) != null) {
            continue;
          }
          descParts.push(cell.text.trim());
        }
      }

      const hasTxn = Boolean(debitText || creditText || amountText);
      const txnParts = { debitText, creditText, amountText, balanceText, typeText };

      if (dateRaw && dateKey) {
        flushPending();
        const mergedPreDesc =
          preDesc && preDesc.lastY - line.y <= 26 && preDesc.lastY > line.y
            ? preDesc.parts
            : [];
        preDesc = null;
        pending = {
          dateRaw,
          dateKey,
          descParts: [...mergedPreDesc, ...descParts],
          ...txnParts,
          y: line.y,
          lastY: line.y,
          continuations: 0,
        };
        if (pendingAmounts && pendingAmounts.y > line.y && pendingAmounts.y - line.y <= 26) {
          if (!pending.debitText) pending.debitText = pendingAmounts.debitText;
          if (!pending.creditText) pending.creditText = pendingAmounts.creditText;
          if (!pending.amountText) pending.amountText = pendingAmounts.amountText;
          if (!pending.balanceText) pending.balanceText = pendingAmounts.balanceText;
          if (!pending.typeText) pending.typeText = pendingAmounts.typeText;
        }
        pendingAmounts = null;
        continue;
      }

      if (hasTxn) {
        if (pending && !pending.debitText && !pending.creditText && !pending.amountText) {
          if (pending.lastY - line.y <= 26 && pending.lastY > line.y) {
            pending.debitText = debitText;
            pending.creditText = creditText;
            pending.amountText = amountText;
            if (!pending.balanceText) pending.balanceText = balanceText;
            if (!pending.typeText) pending.typeText = typeText;
            pending.descParts.push(...descParts);
            pending.lastY = line.y;
            continue;
          }
        }
        if (pending && pending.balanceText == null && balanceText && hasTxn) {
          // Stray balance-only continuation after a complete row.
          pending.balanceText = balanceText;
          pending.lastY = line.y;
          continue;
        }
        flushPending();
        pendingAmounts = { ...txnParts, y: line.y, lastY: line.y, continuations: 0 };
        preDesc = null;
        continue;
      }

      if (descParts.length > 0) {
        if (pending && pending.lastY - line.y <= 16 && pending.continuations < 6) {
          pending.descParts.push(...descParts);
          pending.continuations += 1;
          pending.lastY = line.y;
        } else if (!pending) {
          if (
            preDesc &&
            preDesc.lastY - line.y > 0 &&
            preDesc.lastY - line.y <= 16 &&
            preDesc.count < 6
          ) {
            preDesc.parts.push(...descParts);
            preDesc.lastY = line.y;
            preDesc.count += 1;
          } else {
            preDesc = { parts: [...descParts], lastY: line.y, count: 1 };
          }
        }
      }
    }
    flushPending();
  }

  if (!completed.length) {
    return [];
  }

  let order: 'ascending' | 'descending' | 'unknown' = 'unknown';
  for (let i = 1; i < completed.length; i += 1) {
    if (completed[i].dateKey > completed[0].dateKey) {
      order = 'ascending';
      break;
    }
    if (completed[i].dateKey < completed[0].dateKey) {
      order = 'descending';
      break;
    }
  }
  const chronological =
    order === 'descending' ? [...completed].reverse() : completed;
  const classifications = new Map<Fragment, 'debit' | 'credit'>();
  let previousBalance: number | null = null;
  for (const fragment of chronological) {
    let classification: 'debit' | 'credit';
    if (fragment.debitText) {
      classification = 'debit';
    } else if (fragment.creditText) {
      classification = 'credit';
    } else {
      const amountText = fragment.amountText ?? '';
      const txn = parseMoneyMinor(amountText);
      const balance = fragment.balanceText
        ? parseMoneyMinor(fragment.balanceText)
        : null;
      const markerMatch = /(?:^|[^A-Za-z])(CR|DR)(?:[^A-Za-z]|$)/i.exec(amountText);
      const trimmedAmount = amountText.trim();
      if (markerMatch?.[1].toUpperCase() === 'CR') {
        classification = 'credit';
      } else if (
        markerMatch?.[1].toUpperCase() === 'DR' ||
        /^\(.*\)$/.test(trimmedAmount) ||
        trimmedAmount.startsWith('-')
      ) {
        classification = 'debit';
      } else if (trimmedAmount.startsWith('+')) {
        classification = 'credit';
      } else if (fragment.typeText && /^(cr|credit|c)$/i.test(fragment.typeText.trim())) {
        classification = 'credit';
      } else if (fragment.typeText && /^(dr|debit|d)$/i.test(fragment.typeText.trim())) {
        classification = 'debit';
      } else if (
        order !== 'unknown' &&
        txn != null &&
        txn > 0 &&
        balance != null &&
        previousBalance != null &&
        Math.abs(previousBalance + txn - balance) <
          Math.abs(previousBalance - txn - balance)
      ) {
        classification = 'credit';
      } else {
        classification = 'debit';
      }
    }
    classifications.set(fragment, classification);
    previousBalance = fragment.balanceText
      ? parseMoneyMinor(fragment.balanceText)
      : null;
  }

  return completed.map((fragment) => {
    const classification = classifications.get(fragment) ?? 'debit';
    const txnText =
      classification === 'debit'
        ? (fragment.debitText ?? fragment.amountText)
        : (fragment.creditText ?? fragment.amountText);
    const description =
      fragment.descParts.map((part) => part.trim()).filter(Boolean).join(' ') ||
      'PDF statement item';
    return {
      balanceRaw: fragment.balanceText,
      creditRaw: classification === 'credit' ? txnText : undefined,
      dateRaw: fragment.dateRaw,
      debitRaw: classification === 'debit' ? txnText : undefined,
      description,
    };
  });
}

