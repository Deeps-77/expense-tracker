import { isMonthKey, shiftMonthKey } from '@/lib/dates';

import type {
  StatementBalanceAnchor,
  StatementBalances,
} from '@/features/statements/types';

/**
 * Structured undo metadata stored in `statement_imports.diagnostics` alongside
 * the PDF diagnostics (kept at the top level for backwards compatibility).
 */
export interface AppliedBalanceCorrection {
  month: string;
  appliedAmountMinor: number;
  hadExisting: boolean;
  previousAmountMinor: number | null;
  previousDeletedAt: number | null;
}

export function parseAppliedBalanceCorrections(
  raw: string | null | undefined,
): AppliedBalanceCorrection[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return [];
    }
    const list = (parsed as { balanceCorrections?: unknown })
      .balanceCorrections;
    if (!Array.isArray(list)) {
      return [];
    }
    const result: AppliedBalanceCorrection[] = [];
    for (const entry of list) {
      if (!entry || typeof entry !== 'object') {
        continue;
      }
      const record = entry as Record<string, unknown>;
      if (
        typeof record.month !== 'string' ||
        typeof record.appliedAmountMinor !== 'number' ||
        !Number.isSafeInteger(record.appliedAmountMinor) ||
        typeof record.hadExisting !== 'boolean'
      ) {
        continue;
      }
      result.push({
        month: record.month,
        appliedAmountMinor: record.appliedAmountMinor,
        hadExisting: record.hadExisting,
        previousAmountMinor:
          typeof record.previousAmountMinor === 'number' &&
          Number.isSafeInteger(record.previousAmountMinor)
            ? record.previousAmountMinor
            : null,
        previousDeletedAt:
          typeof record.previousDeletedAt === 'number'
            ? record.previousDeletedAt
            : null,
      });
    }
    return result;
  } catch {
    return [];
  }
}

export interface AppliedCorrectionAnchorState {
  amountMinor: number;
  deletedAt: number | null;
  updatedAt: number;
}

/**
 * True when an anchor still matches exactly what a statement import wrote and
 * has not been modified since. A manual balance correction bumps `updatedAt`
 * after the import, so undoing the import must leave that correction alone
 * even if the anchor amount happens to be the same.
 */
export function isAppliedCorrectionUnchanged(
  correction: Pick<AppliedBalanceCorrection, 'appliedAmountMinor'>,
  current: AppliedCorrectionAnchorState | null | undefined,
  importCreatedAt: number,
): boolean {
  if (!current || current.deletedAt != null) {
    return false;
  }
  if (current.amountMinor !== correction.appliedAmountMinor) {
    return false;
  }
  return current.updatedAt <= importCreatedAt;
}

/**
 * Converts statement opening/closing balances into optional month-start
 * anchors for an account:
 *
 * - opening balance -> start of the statement's first month
 * - closing balance -> start of the month after the statement's last month,
 *   so the next month carries the closing balance forward
 *
 * Statement balances are shown in the statement's own sign convention
 * (credit-card/loan amounts owed are positive), while account balances store
 * liabilities as negative. `isLiability` converts between the two.
 */
export function deriveStatementBalanceAnchors(
  balances: StatementBalances | null | undefined,
  options: { isLiability?: boolean } = {},
): StatementBalanceAnchor[] {
  if (!balances) {
    return [];
  }

  const sign = options.isLiability ? -1 : 1;
  const byMonth = new Map<string, StatementBalanceAnchor>();
  const startMonth = balances.periodStart?.slice(0, 7) ?? null;
  const endMonth = balances.periodEnd?.slice(0, 7) ?? null;

  if (
    balances.openingBalanceMinor != null &&
    startMonth &&
    isMonthKey(startMonth)
  ) {
    byMonth.set(startMonth, {
      month: startMonth,
      amountMinor: sign * balances.openingBalanceMinor,
      kind: 'opening',
    });
  }

  if (
    balances.closingBalanceMinor != null &&
    endMonth &&
    isMonthKey(endMonth)
  ) {
    const nextMonth = shiftMonthKey(endMonth, 1);
    byMonth.set(nextMonth, {
      month: nextMonth,
      amountMinor: sign * balances.closingBalanceMinor,
      kind: 'closing',
    });
  }

  return Array.from(byMonth.values()).sort((a, b) =>
    a.month.localeCompare(b.month),
  );
}
