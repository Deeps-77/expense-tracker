import { formatMoneyMinor } from '../../../lib/money';
import { buildSpendingContext, type SpendingSnapshot } from '../snapshot';

function sampleSnapshot(
  overrides: Partial<SpendingSnapshot> = {},
): SpendingSnapshot {
  return {
    today: '2026-12-21',
    generatedAt: '2026-12-21T10:00:00.000Z',
    defaultCurrency: 'INR',
    accounts: [
      {
        name: 'HDFC Savings',
        type: 'bank',
        currency: 'INR',
        isLiability: false,
        archived: false,
        balanceMinor: 1_250_000,
      },
      {
        name: 'Old Card',
        type: 'credit_card',
        currency: 'INR',
        isLiability: true,
        archived: true,
        balanceMinor: -250_000,
      },
    ],
    netWorth: [
      {
        currency: 'INR',
        assetsMinor: 1_250_000,
        liabilitiesMinor: 250_000,
        netMinor: 1_000_000,
      },
    ],
    months: [
      {
        monthKey: '2026-11',
        currencies: [
          {
            currency: 'INR',
            incomeMinor: 5_000_000,
            expenseMinor: 2_000_000,
            categories: [
              { categoryName: 'Food & Drink', amountMinor: 1_500_000 },
              { categoryName: 'Transport', amountMinor: 500_000 },
            ],
          },
        ],
      },
      { monthKey: '2026-12', currencies: [] },
    ],
    budgets: [
      {
        month: '2026-12',
        accountName: null,
        categoryName: null,
        currency: 'INR',
        limitMinor: 2_500_000,
        spentMinor: 1_000_000,
        rollover: true,
      },
    ],
    goals: [
      {
        name: 'Emergency Fund',
        currency: 'INR',
        targetMinor: 10_000_000,
        savedMinor: 2_500_000,
        targetDate: '2027-06-01',
        isEmergency: true,
        status: 'active',
      },
    ],
    recentTransactions: [
      {
        occurredOn: '2026-12-20',
        type: 'expense',
        amountMinor: 50_000,
        currency: 'INR',
        categoryName: 'Food & Drink',
        accountName: 'HDFC Savings',
        transferAccountName: null,
        note: 'Lunch\nwith team',
      },
      {
        occurredOn: '2026-12-19',
        type: 'transfer',
        amountMinor: 100_000,
        currency: 'INR',
        categoryName: null,
        accountName: 'HDFC Savings',
        transferAccountName: 'Wallet',
        note: null,
      },
    ],
    ...overrides,
  };
}

describe('buildSpendingContext', () => {
  it('renders accounts, net worth, cashflow, and category shares', () => {
    const context = buildSpendingContext(sampleSnapshot());

    expect(context).toContain('Today is 2026-12-21.');
    expect(context).toContain('Default display currency: INR.');
    expect(context).toContain(
      `- HDFC Savings [bank · INR]: ${formatMoneyMinor(1_250_000, 'INR')}`,
    );
    expect(context).toContain(
      `- Old Card [credit_card · INR · liability · archived]: ${formatMoneyMinor(-250_000, 'INR')}`,
    );
    expect(context).toContain('liabilities owed');
    expect(context).toContain('net worth');
    expect(context).toContain('2026-11 (INR): income');
    expect(context).toContain('2026-12: no income or expenses recorded.');
    expect(context).toContain('75.0% of expenses');
    expect(context).toContain('25.0% of expenses');
  });

  it('renders budgets with remaining amount, usage, and rollover', () => {
    const context = buildSpendingContext(sampleSnapshot());

    expect(context).toContain('2026-12 · all accounts · all categories (INR)');
    expect(context).toContain(`remaining ${formatMoneyMinor(1_500_000, 'INR')}`);
    expect(context).toContain('40% used');
    expect(context).toContain('rollover on');
  });

  it('renders goals with progress and transaction notes as single-line data', () => {
    const context = buildSpendingContext(sampleSnapshot());

    expect(context).toContain('Emergency Fund (INR)');
    expect(context).toContain('(25%)');
    expect(context).toContain('emergency fund');
    expect(context).toContain('target date 2027-06-01');
    expect(context).toContain('note: "Lunch with team"');
    expect(context).toContain('-> Wallet');
    expect(context).toContain('· uncategorized ·');
  });

  it('keeps currencies separate rather than combining them', () => {
    const context = buildSpendingContext(
      sampleSnapshot({
        months: [
          {
            monthKey: '2026-12',
            currencies: [
              {
                currency: 'INR',
                incomeMinor: 1_000_000,
                expenseMinor: 400_000,
                categories: [],
              },
              {
                currency: 'USD',
                incomeMinor: 200_000,
                expenseMinor: 50_000,
                categories: [],
              },
            ],
          },
        ],
      }),
    );

    expect(context).toContain('- 2026-12 (INR): income');
    expect(context).toContain('- 2026-12 (USD): income');
  });

  it('has readable empty-state lines when there is no data', () => {
    const context = buildSpendingContext(
      sampleSnapshot({
        accounts: [],
        netWorth: [],
        months: [],
        budgets: [],
        goals: [],
        recentTransactions: [],
      }),
    );

    expect(context).toContain('(no accounts recorded)');
    expect(context).toContain('(no months requested)');
    expect(context).toContain('(no expenses recorded in this period)');
    expect(context).toContain('(no budgets set for this month)');
    expect(context).toContain('(no savings goals set)');
    expect(context).toContain('(no transactions recorded)');
  });
});
