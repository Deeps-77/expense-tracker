import {
  accountBalanceTrend,
  accountMonthActivity,
  accountMonthlySummaries,
  netWorthByCurrency,
  netWorthForCurrency,
  netWorthTrend,
  planAccountBalanceCorrection,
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

describe('accountMonthActivity', () => {
  const mainAccount = {
    id: 'acc_a',
    currency: 'INR',
    openingBalanceMinor: 100_000,
  };
  const savingsAccount = {
    id: 'acc_b',
    currency: 'INR',
    openingBalanceMinor: 20_000,
  };
  const txs = [
    {
      accountId: 'acc_a',
      transferAccountId: null,
      type: 'expense',
      amountMinor: 7_000,
      occurredOn: '2026-11-30',
    },
    {
      accountId: 'acc_a',
      transferAccountId: null,
      type: 'income',
      amountMinor: 50_000,
      occurredOn: '2026-12-02',
    },
    {
      accountId: 'acc_a',
      transferAccountId: null,
      type: 'expense',
      amountMinor: 10_000,
      occurredOn: '2026-12-03',
    },
    {
      accountId: 'acc_a',
      transferAccountId: 'acc_b',
      type: 'transfer',
      amountMinor: 30_000,
      occurredOn: '2026-12-04',
    },
    {
      accountId: 'acc_a',
      transferAccountId: null,
      type: 'investment',
      amountMinor: 5_000,
      occurredOn: '2026-12-05',
    },
    {
      accountId: 'acc_a',
      transferAccountId: null,
      type: 'adjustment',
      amountMinor: 2_000,
      occurredOn: '2026-12-06',
    },
  ];

  it('breaks down signed monthly activity and reconciles start + activity = end', () => {
    const activity = accountMonthActivity(mainAccount, txs, '2026-12');

    expect(activity).toEqual({
      accountId: 'acc_a',
      monthKey: '2026-12',
      startingBalanceMinor: 93_000,
      incomeMinor: 50_000,
      expenseMinor: -10_000,
      transfersInMinor: 0,
      transfersOutMinor: -30_000,
      investmentsMinor: -5_000,
      adjustmentsMinor: 2_000,
      netActivityMinor: 7_000,
      endingBalanceMinor: 100_000,
    });
    expect(
      activity.startingBalanceMinor + activity.netActivityMinor,
    ).toBe(activity.endingBalanceMinor);
  });

  it('shows the incoming leg of a transfer on the destination account', () => {
    const activity = accountMonthActivity(savingsAccount, txs, '2026-12');

    expect(activity).toMatchObject({
      startingBalanceMinor: 20_000,
      transfersInMinor: 30_000,
      transfersOutMinor: 0,
      netActivityMinor: 30_000,
      endingBalanceMinor: 50_000,
    });
  });

  it('uses month anchors and opening dates for the starting basis', () => {
    const anchored = accountMonthActivity(
      mainAccount,
      [
        {
          accountId: 'acc_a',
          transferAccountId: null,
          type: 'expense',
          amountMinor: 99_000,
          occurredOn: '2026-11-30',
        },
        {
          accountId: 'acc_a',
          transferAccountId: null,
          type: 'income',
          amountMinor: 7_000,
          occurredOn: '2026-12-09',
        },
      ],
      '2026-12',
      [{ accountId: 'acc_a', month: '2026-12', amountMinor: 200_000 }],
    );
    expect(anchored).toMatchObject({
      startingBalanceMinor: 200_000,
      incomeMinor: 7_000,
      endingBalanceMinor: 207_000,
    });

    const dated = accountMonthActivity(
      { ...mainAccount, openingBalanceMinor: 100_000, openingBalanceDate: '2026-12-15' },
      [
        {
          accountId: 'acc_a',
          transferAccountId: null,
          type: 'expense',
          amountMinor: 10_000,
          occurredOn: '2026-12-10',
        },
        {
          accountId: 'acc_a',
          transferAccountId: null,
          type: 'expense',
          amountMinor: 20_000,
          occurredOn: '2026-12-20',
        },
      ],
      '2026-12',
    );
    expect(dated).toMatchObject({
      startingBalanceMinor: 100_000,
      expenseMinor: -20_000,
      endingBalanceMinor: 80_000,
    });
  });
});

describe('accountBalanceTrend', () => {
  it('returns month-end balances for one account across anchors and carry-forward', () => {
    const account = {
      id: 'acc_a',
      currency: 'INR',
      openingBalanceMinor: 100_000,
      openingBalanceDate: '2026-11-01',
    };
    const txs = [
      {
        accountId: 'acc_a',
        transferAccountId: null,
        type: 'expense',
        amountMinor: 5_000,
        occurredOn: '2026-11-08',
      },
      {
        accountId: 'acc_a',
        transferAccountId: null,
        type: 'income',
        amountMinor: 7_000,
        occurredOn: '2026-12-09',
      },
    ];
    const points = accountBalanceTrend(
      account,
      txs,
      ['2026-10', '2026-11', '2026-12', '2027-01'],
      [{ accountId: 'acc_a', month: '2026-12', amountMinor: 200_000 }],
    );

    expect(points).toEqual([
      { monthKey: '2026-10', balanceMinor: 0 },
      { monthKey: '2026-11', balanceMinor: 95_000 },
      { monthKey: '2026-12', balanceMinor: 207_000 },
      { monthKey: '2027-01', balanceMinor: 207_000 },
    ]);
  });
});

describe('planAccountBalanceCorrection', () => {
  const account = {
    id: 'acc_a',
    name: 'A',
    icon: '??',
    currency: 'INR',
    isLiability: false,
    archived: false,
    openingBalanceMinor: 100_000,
  };
  const txs = [
    {
      accountId: 'acc_a',
      transferAccountId: null,
      type: 'income',
      amountMinor: 50_000,
      occurredOn: '2026-11-05',
    },
    {
      accountId: 'acc_a',
      transferAccountId: null,
      type: 'income',
      amountMinor: 20_000,
      occurredOn: '2026-12-02',
    },
    {
      accountId: 'acc_a',
      transferAccountId: null,
      type: 'expense',
      amountMinor: 5_000,
      occurredOn: '2026-12-03',
    },
  ];
  const anchors = [{ accountId: 'acc_a', month: '2026-11', amountMinor: 300_000 }];

  it('derives the current-month anchor that hits the target without touching earlier months', () => {
    const plan = planAccountBalanceCorrection(
      account,
      txs,
      '2026-12',
      400_000,
      anchors,
    );

    expect(plan).toEqual({
      accountId: 'acc_a',
      monthKey: '2026-12',
      currency: 'INR',
      currentBalanceMinor: 365_000,
      targetBalanceMinor: 400_000,
      adjustmentMinor: 35_000,
      anchorAmountMinor: 385_000,
    });

    const decAfter = accountMonthlySummaries(
      [account],
      txs,
      '2026-12',
      [...anchors, { accountId: 'acc_a', month: '2026-12', amountMinor: plan.anchorAmountMinor }],
    )[0];
    expect(decAfter?.balanceMinor).toBe(400_000);

    const novAfter = accountMonthlySummaries(
      [account],
      txs,
      '2026-11',
      [...anchors, { accountId: 'acc_a', month: '2026-12', amountMinor: plan.anchorAmountMinor }],
    )[0];
    expect(novAfter?.balanceMinor).toBe(350_000);
  });

  it('replaces an existing anchor in the same month rather than stacking it', () => {
    const plan = planAccountBalanceCorrection(
      account,
      txs,
      '2026-12',
      400_000,
      [...anchors, { accountId: 'acc_a', month: '2026-12', amountMinor: 50_000 }],
    );

    expect(plan.currentBalanceMinor).toBe(65_000);
    expect(plan.adjustmentMinor).toBe(335_000);
    expect(plan.anchorAmountMinor).toBe(385_000);
  });

  it('accounts for transfer legs when deriving the monthly anchor', () => {
    const transferTxs = [
      {
        accountId: 'acc_a',
        transferAccountId: 'acc_b',
        type: 'transfer',
        amountMinor: 40_000,
        occurredOn: '2026-12-04',
      },
    ];
    const sourcePlan = planAccountBalanceCorrection(
      account,
      transferTxs,
      '2026-12',
      60_000,
    );
    expect(sourcePlan).toMatchObject({
      currentBalanceMinor: 60_000,
      adjustmentMinor: 0,
      anchorAmountMinor: 100_000,
    });

    const destinationPlan = planAccountBalanceCorrection(
      { ...account, id: 'acc_b', openingBalanceMinor: 0 },
      transferTxs,
      '2026-12',
      200_000,
    );
    expect(destinationPlan).toMatchObject({
      currentBalanceMinor: 40_000,
      adjustmentMinor: 160_000,
      anchorAmountMinor: 160_000,
    });
  });

  it('supports negative targets and rejects invalid amounts', () => {
    const plan = planAccountBalanceCorrection(
      account,
      txs,
      '2026-12',
      -10_000,
      anchors,
    );
    expect(plan.anchorAmountMinor).toBe(-25_000);
    expect(() =>
      planAccountBalanceCorrection(account, txs, '2026-12', 12.5, anchors),
    ).toThrow('Enter a valid balance.');
  });
});
