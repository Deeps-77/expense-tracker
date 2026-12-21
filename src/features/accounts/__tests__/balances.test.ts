import {
  netWorthByCurrency,
  netWorthForCurrency,
} from '@/features/accounts/balances';

describe('netWorthByCurrency', () => {
  it('keeps currencies separate and sums signed balances', () => {
    const totals = netWorthByCurrency([
      { currency: 'INR', isLiability: false, balanceMinor: 500_000 },
      { currency: 'INR', isLiability: true, balanceMinor: -120_000 },
      { currency: 'USD', isLiability: false, balanceMinor: 42_00 },
    ]);

    expect(totals).toEqual([
      {
        currency: 'INR',
        assetsMinor: 500_000,
        liabilitiesMinor: 120_000,
        netMinor: 380_000,
        accountCount: 2,
      },
      {
        currency: 'USD',
        assetsMinor: 4_200,
        liabilitiesMinor: 0,
        netMinor: 4_200,
        accountCount: 1,
      },
    ]);
  });

  it('reports an overpaid card as a negative liability', () => {
    const [total] = netWorthByCurrency([
      { currency: 'INR', isLiability: true, balanceMinor: 2_500 },
    ]);

    expect(total?.liabilitiesMinor).toBe(-2_500);
    expect(total?.netMinor).toBe(2_500);
  });

  it('returns nothing when there are no accounts', () => {
    expect(netWorthByCurrency([])).toEqual([]);
  });
});

describe('netWorthForCurrency', () => {
  const totals = netWorthByCurrency([
    { currency: 'INR', isLiability: false, balanceMinor: 100 },
    { currency: 'USD', isLiability: false, balanceMinor: 200 },
  ]);

  it('returns the matching currency total', () => {
    expect(netWorthForCurrency(totals, 'USD')).toBe(200);
  });

  it('returns zero for an unknown currency', () => {
    expect(netWorthForCurrency(totals, 'EUR')).toBe(0);
  });
});
