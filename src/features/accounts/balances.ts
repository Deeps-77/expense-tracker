/**
 * Net-worth math shared by the accounts list and the home overview.
 * Balances are signed minor units: liabilities (cards, loans) are negative.
 */

export interface AccountBalanceLike {
  currency: string;
  isLiability: boolean;
  balanceMinor: number;
}

export interface CurrencyNetWorth {
  currency: string;
  /** Sum of asset-account balances. */
  assetsMinor: number;
  /** Amount owed, as a positive number (credit balances make it negative). */
  liabilitiesMinor: number;
  /** Assets minus liabilities. */
  netMinor: number;
  accountCount: number;
}

/**
 * Groups balances by currency. Accounts do not convert between currencies, so
 * totals are never mixed; the caller shows one card per currency when the user
 * holds more than one.
 */
export function netWorthByCurrency(
  accounts: readonly AccountBalanceLike[],
): CurrencyNetWorth[] {
  const byCurrency = new Map<string, CurrencyNetWorth>();

  for (const account of accounts) {
    const entry = byCurrency.get(account.currency) ?? {
      currency: account.currency,
      assetsMinor: 0,
      liabilitiesMinor: 0,
      netMinor: 0,
      accountCount: 0,
    };

    if (account.isLiability) {
      entry.liabilitiesMinor -= account.balanceMinor;
    } else {
      entry.assetsMinor += account.balanceMinor;
    }
    entry.netMinor += account.balanceMinor;
    entry.accountCount += 1;
    byCurrency.set(account.currency, entry);
  }

  return Array.from(byCurrency.values()).sort((a, b) =>
    a.currency.localeCompare(b.currency),
  );
}

/** Total net worth for a single currency, or zero when it has no accounts. */
export function netWorthForCurrency(
  totals: readonly CurrencyNetWorth[],
  currency: string,
): number {
  return totals.find((total) => total.currency === currency)?.netMinor ?? 0;
}
