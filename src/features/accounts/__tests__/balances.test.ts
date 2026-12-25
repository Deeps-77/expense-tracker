import {
  accountMonthlySummaries,
  netWorthByCurrency,
  netWorthForCurrency,
  netWorthTrend,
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

describe('netWorthTrend', () => {
  const accounts = [
    { id: 'acc_a', currency: 'INR', openingBalanceMinor: 100_000 },
    { id: 'acc_card', currency: 'INR', openingBalanceMinor: -20_000 },
    { id: 'acc_usd', currency: 'USD', openingBalanceMinor: 5_000 },
  ];

  it('folds transactions month by month from opening balances', () => {
    const points = netWorthTrend(
      accounts,
      [
        { accountId: 'acc_a', transferAccountId: null, type: 'income', amountMinor: 50_000, occurredOn: '2026-10-05' },
        { accountId: 'acc_a', transferAccountId: null, type: 'expense', amountMinor: 10_000, occurredOn: '2026-10-20' },
        { accountId: 'acc_a', transferAccountId: 'acc_card', type: 'transfer', amountMinor: 30_000, occurredOn: '2026-11-02' },
        { accountId: 'acc_card', transferAccountId: null, type: 'expense', amountMinor: 5_000, occurredOn: '2026-11-15' },
      ],
      ['2026-09', '2026-10', '2026-11'],
    );

    const inr = points.filter((point) => point.currency === 'INR');
    // Sep: opening only (100k - 20k).
    expect(inr[0]).toEqual({ monthKey: '2026-09', currency: 'INR', netMinor: 80_000 });
    // Oct: +50k income -10k expense on acc_a.
    expect(inr[1]?.netMinor).toBe(120_000);
    // Nov: -30k out of acc_a, +30k into card (net zero), -5k card expense.
    expect(inr[2]?.netMinor).toBe(115_000);

    const usd = points.filter((point) => point.currency === 'USD');
    expect(usd.every((point) => point.netMinor === 5_000)).toBe(true);
  });

  it('ignores transactions for unknown accounts', () => {
    const points = netWorthTrend(
      accounts,
      [
        { accountId: 'acc_missing', transferAccountId: null, type: 'income', amountMinor: 9_999, occurredOn: '2026-10-01' },
      ],
      ['2026-10'],
    );

    expect(
      points.find((point) => point.currency === 'INR')?.netMinor,
    ).toBe(80_000);
  });
});

describe('accountMonthlySummaries', () => {
  it('computes income, expense, and end-of-month balance per account without summing by currency', () => {
    const accounts = [
      {
        id: 'acc_canara',
        name: 'Canara',
        icon: '🏦',
        currency: 'INR',
        isLiability: false,
        archived: false,
        openingBalanceMinor: 3_091_000,
      },
      {
        id: 'acc_cash',
        name: 'Cash',
        icon: '💵',
        currency: 'INR',
        isLiability: false,
        archived: false,
        openingBalanceMinor: 50_000,
      },
    ];

    const summaries = accountMonthlySummaries(
      accounts,
      [
        {
          accountId: 'acc_canara',
          transferAccountId: null,
          type: 'income',
          amountMinor: 39_584_900,
          occurredOn: '2026-12-02',
        },
        {
          accountId: 'acc_canara',
          transferAccountId: null,
          type: 'expense',
          amountMinor: 42_325_081,
          occurredOn: '2026-12-10',
        },
        {
          accountId: 'acc_cash',
          transferAccountId: null,
          type: 'expense',
          amountMinor: 10_000,
          occurredOn: '2026-12-12',
        },
      ],
      '2026-12',
    );

    expect(summaries).toHaveLength(2);
    expect(summaries[0]).toMatchObject({
      accountId: 'acc_canara',
      incomeMinor: 39_584_900,
      expenseMinor: 42_325_081,
      balanceMinor: 350_819,
    });
    expect(summaries[1]).toMatchObject({
      accountId: 'acc_cash',
      incomeMinor: 0,
      expenseMinor: 10_000,
      balanceMinor: 40_000,
    });
  });

  it('respects openingBalanceDate so prior months do not include the opening balance', () => {
    const accounts = [
      {
        id: 'acc_canara',
        name: 'Canara',
        icon: '🏦',
        currency: 'INR',
        isLiability: false,
        archived: false,
        openingBalanceMinor: 3_091_000,
        openingBalanceDate: '2026-12-01',
      },
    ];
    const txs = [
      {
        accountId: 'acc_canara',
        transferAccountId: null,
        type: 'income',
        amountMinor: 39_584_900,
        occurredOn: '2026-12-02',
      },
      {
        accountId: 'acc_canara',
        transferAccountId: null,
        type: 'expense',
        amountMinor: 42_325_081,
        occurredOn: '2026-12-10',
      },
    ];

    const nov = accountMonthlySummaries(accounts, txs, '2026-11');
    expect(nov[0]).toMatchObject({
      incomeMinor: 0,
      expenseMinor: 0,
      balanceMinor: 0,
    });

    const dec = accountMonthlySummaries(accounts, txs, '2026-12');
    expect(dec[0]).toMatchObject({
      incomeMinor: 39_584_900,
      expenseMinor: 42_325_081,
      balanceMinor: 350_819,
    });

    const jan = accountMonthlySummaries(accounts, txs, '2027-01');
    expect(jan[0]).toMatchObject({
      incomeMinor: 0,
      expenseMinor: 0,
      balanceMinor: 350_819,
    });
  });

  it('supports multiple monthly opening balances per account independently', () => {
    const accounts = [
      {
        id: 'acc_canara',
        name: 'Canara',
        icon: '🏦',
        currency: 'INR',
        isLiability: false,
        archived: false,
        openingBalanceMinor: 0,
      },
    ];
    const openingBalances = [
      { accountId: 'acc_canara', month: '2026-11', amountMinor: 2_000_000 },
      { accountId: 'acc_canara', month: '2026-12', amountMinor: 3_091_000 },
    ];
    const txs = [
      {
        accountId: 'acc_canara',
        transferAccountId: null,
        type: 'income',
        amountMinor: 1_091_000,
        occurredOn: '2026-11-15',
      },
      {
        accountId: 'acc_canara',
        transferAccountId: null,
        type: 'income',
        amountMinor: 39_584_900,
        occurredOn: '2026-12-02',
      },
      {
        accountId: 'acc_canara',
        transferAccountId: null,
        type: 'expense',
        amountMinor: 42_325_081,
        occurredOn: '2026-12-10',
      },
    ];

    expect(
      accountMonthlySummaries(accounts, txs, '2026-10', openingBalances)[0]
        ?.balanceMinor,
    ).toBe(0);
    expect(
      accountMonthlySummaries(accounts, txs, '2026-11', openingBalances)[0]
        ?.balanceMinor,
    ).toBe(3_091_000);
    expect(
      accountMonthlySummaries(accounts, txs, '2026-12', openingBalances)[0]
        ?.balanceMinor,
    ).toBe(350_819);
    expect(
      accountMonthlySummaries(accounts, txs, '2027-01', openingBalances)[0]
        ?.balanceMinor,
    ).toBe(350_819);
  });

  it('carries a single opening balance forward into later months automatically', () => {
    const accounts = [
      {
        id: 'acc_canara',
        name: 'Canara',
        icon: '🏦',
        currency: 'INR',
        isLiability: false,
        archived: false,
        openingBalanceMinor: 0,
        openingBalanceDate: '2026-11-01',
      },
    ];
    const openingBalances = [
      { accountId: 'acc_canara', month: '2026-11', amountMinor: 100_000 },
    ];
    const txs = [
      {
        accountId: 'acc_canara',
        transferAccountId: null,
        type: 'expense',
        amountMinor: 10_000,
        occurredOn: '2026-11-10',
      },
      {
        accountId: 'acc_canara',
        transferAccountId: null,
        type: 'income',
        amountMinor: 25_000,
        occurredOn: '2026-12-05',
      },
      {
        accountId: 'acc_canara',
        transferAccountId: null,
        type: 'expense',
        amountMinor: 15_000,
        occurredOn: '2027-01-03',
      },
    ];

    const nov = accountMonthlySummaries(
      accounts,
      txs,
      '2026-11',
      openingBalances,
    )[0];
    expect(nov?.balanceMinor).toBe(90_000);

    // December starts from November's closing balance plus December activity.
    const dec = accountMonthlySummaries(
      accounts,
      txs,
      '2026-12',
      openingBalances,
    )[0];
    expect(dec).toMatchObject({
      incomeMinor: 25_000,
      expenseMinor: 0,
      balanceMinor: 115_000,
    });

    const jan = accountMonthlySummaries(
      accounts,
      txs,
      '2027-01',
      openingBalances,
    )[0];
    expect(jan).toMatchObject({
      incomeMinor: 0,
      expenseMinor: 15_000,
      balanceMinor: 100_000,
    });
  });

  it('does not let a future correction anchor blank out earlier months', () => {
    const accounts = [
      {
        id: 'acc_canara',
        name: 'Canara',
        icon: '🏦',
        currency: 'INR',
        isLiability: false,
        archived: false,
        openingBalanceMinor: 50_000,
        openingBalanceDate: '2026-11-01',
      },
    ];
    const openingBalances = [
      { accountId: 'acc_canara', month: '2026-12', amountMinor: 200_000 },
    ];
    const txs = [
      {
        accountId: 'acc_canara',
        transferAccountId: null,
        type: 'expense',
        amountMinor: 5_000,
        occurredOn: '2026-11-08',
      },
      {
        accountId: 'acc_canara',
        transferAccountId: null,
        type: 'income',
        amountMinor: 7_000,
        occurredOn: '2026-12-09',
      },
    ];

    expect(
      accountMonthlySummaries(accounts, txs, '2026-11', openingBalances)[0]
        ?.balanceMinor,
    ).toBe(45_000);
    expect(
      accountMonthlySummaries(accounts, txs, '2026-12', openingBalances)[0]
        ?.balanceMinor,
    ).toBe(207_000);
    expect(
      accountMonthlySummaries(accounts, txs, '2027-01', openingBalances)[0]
        ?.balanceMinor,
    ).toBe(207_000);
  });

  it('carries transfers between accounts forward across months', () => {
    const accounts = [
      {
        id: 'acc_a',
        name: 'A',
        icon: '🏦',
        currency: 'INR',
        isLiability: false,
        archived: false,
        openingBalanceMinor: 0,
      },
      {
        id: 'acc_b',
        name: 'B',
        icon: '🏦',
        currency: 'INR',
        isLiability: false,
        archived: false,
        openingBalanceMinor: 0,
      },
    ];
    const openingBalances = [
      { accountId: 'acc_a', month: '2026-11', amountMinor: 100_000 },
      { accountId: 'acc_b', month: '2026-11', amountMinor: 0 },
    ];
    const txs = [
      {
        accountId: 'acc_a',
        transferAccountId: 'acc_b',
        type: 'transfer',
        amountMinor: 30_000,
        occurredOn: '2026-11-12',
      },
      {
        accountId: 'acc_a',
        transferAccountId: null,
        type: 'expense',
        amountMinor: 5_000,
        occurredOn: '2026-12-02',
      },
    ];

    const nov = accountMonthlySummaries(
      accounts,
      txs,
      '2026-11',
      openingBalances,
    );
    expect(nov[0]?.balanceMinor).toBe(70_000);
    expect(nov[1]?.balanceMinor).toBe(30_000);

    const dec = accountMonthlySummaries(
      accounts,
      txs,
      '2026-12',
      openingBalances,
    );
    expect(dec[0]?.balanceMinor).toBe(65_000);
    expect(dec[1]?.balanceMinor).toBe(30_000);
  });
});

describe('netWorthTrend with correction anchors', () => {
  it('applies anchors from their month onward without changing earlier months', () => {
    const accounts = [
      { id: 'acc_a', currency: 'INR', openingBalanceMinor: 100_000 },
    ];
    const txs = [
      {
        accountId: 'acc_a',
        transferAccountId: null,
        type: 'income',
        amountMinor: 10_000,
        occurredOn: '2026-10-05',
      },
      {
        accountId: 'acc_a',
        transferAccountId: null,
        type: 'expense',
        amountMinor: 5_000,
        occurredOn: '2026-12-03',
      },
    ];
    const points = netWorthTrend(
      accounts,
      txs,
      ['2026-09', '2026-10', '2026-11', '2026-12'],
      [{ accountId: 'acc_a', month: '2026-12', amountMinor: 500_000 }],
    );

    expect(points.map((point) => point.netMinor)).toEqual([
      100_000, 110_000, 110_000, 495_000,
    ]);
  });
});
