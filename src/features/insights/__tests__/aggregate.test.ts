import {
  compareMonths,
  currencyTotals,
  dailyTotals,
  groupByCategory,
  highestSpendDay,
  sumMinor,
  type InsightExpense,
} from '../aggregate';

function expense(overrides: Partial<InsightExpense> = {}): InsightExpense {
  return {
    amountMinor: 1000,
    currency: 'INR',
    occurredOn: '2026-12-05',
    categoryId: 'cat_food',
    categoryName: 'Food & Drink',
    categoryEmoji: '🍔',
    categoryColor: '#F97316',
    ...overrides,
  };
}

describe('sumMinor', () => {
  it('adds integer minor units', () => {
    expect(sumMinor([expense({ amountMinor: 1234 }), expense({ amountMinor: 1 })])).toBe(
      1235,
    );
    expect(sumMinor([])).toBe(0);
  });
});

describe('currencyTotals', () => {
  it('totals each currency separately and sorts by code', () => {
    expect(
      currencyTotals([
        expense({ currency: 'USD', amountMinor: 500 }),
        expense({ currency: 'INR', amountMinor: 1234 }),
        expense({ currency: 'INR', amountMinor: 1 }),
        expense({ currency: 'USD', amountMinor: 250 }),
      ]),
    ).toEqual([
      { currency: 'INR', amountMinor: 1235 },
      { currency: 'USD', amountMinor: 750 },
    ]);
  });
});

describe('groupByCategory', () => {
  it('groups by category, sorts by spend, and computes shares', () => {
    const rows = [
      expense({ amountMinor: 1000 }),
      expense({ amountMinor: 500 }),
      expense({
        amountMinor: 250,
        categoryId: 'cat_transport',
        categoryName: 'Transport',
        categoryEmoji: '🚌',
        categoryColor: '#3B82F6',
      }),
      expense({
        amountMinor: 250,
        categoryId: null,
        categoryName: null,
        categoryEmoji: null,
        categoryColor: null,
      }),
    ];

    const slices = groupByCategory(rows);

    expect(slices.map((slice) => slice.name)).toEqual([
      'Food & Drink',
      'Transport',
      'Uncategorized',
    ]);
    expect(slices.map((slice) => slice.amountMinor)).toEqual([1500, 250, 250]);
    expect(slices[0].share).toBeCloseTo(0.75);
    expect(slices.reduce((sum, slice) => sum + slice.share, 0)).toBeCloseTo(1);
    expect(slices[2].emoji).toBe('🏷️');
    expect(slices[2].color).toBe('#64748B');
  });

  it('handles an empty list', () => {
    expect(groupByCategory([])).toEqual([]);
  });
});

describe('dailyTotals', () => {
  it('fills every day of the month and ignores out-of-month rows', () => {
    const points = dailyTotals(
      [
        expense({ occurredOn: '2026-12-01', amountMinor: 100 }),
        expense({ occurredOn: '2026-12-01', amountMinor: 50 }),
        expense({ occurredOn: '2026-12-31', amountMinor: 900 }),
        expense({ occurredOn: '2026-11-30', amountMinor: 9999 }),
      ],
      '2026-12',
    );

    expect(points).toHaveLength(31);
    expect(points[0]).toEqual({
      dateKey: '2026-12-01',
      day: 1,
      amountMinor: 150,
    });
    expect(points[30]).toEqual({
      dateKey: '2026-12-31',
      day: 31,
      amountMinor: 900,
    });
    expect(points[1].amountMinor).toBe(0);
  });

  it('handles leap and non-leap Februaries', () => {
    expect(dailyTotals([], '2024-02')).toHaveLength(29);
    expect(dailyTotals([], '2026-02')).toHaveLength(28);
  });
});

describe('highestSpendDay', () => {
  it('returns the day with the largest total', () => {
    const points = dailyTotals(
      [
        expense({ occurredOn: '2026-12-05', amountMinor: 200 }),
        expense({ occurredOn: '2026-12-06', amountMinor: 900 }),
        expense({ occurredOn: '2026-12-07', amountMinor: 100 }),
      ],
      '2026-12',
    );

    expect(highestSpendDay(points)).toEqual({
      dateKey: '2026-12-06',
      day: 6,
      amountMinor: 900,
    });
    expect(highestSpendDay([])).toBeNull();
  });
});

describe('compareMonths', () => {
  it('compares only the requested currency', () => {
    const current = [
      expense({ amountMinor: 12_000 }),
      expense({ amountMinor: 4_000 }),
      expense({ amountMinor: 999, currency: 'USD' }),
    ];
    const previous = [
      expense({ amountMinor: 8_000 }),
      expense({ amountMinor: 8_000 }),
      expense({ amountMinor: 777, currency: 'USD' }),
    ];

    expect(compareMonths(current, previous, 'INR')).toEqual({
      currentMinor: 16_000,
      previousMinor: 16_000,
      deltaMinor: 0,
      changeRatio: 0,
      direction: 'flat',
    });
  });

  it('reports increases and decreases as fractions', () => {
    const up = compareMonths(
      [expense({ amountMinor: 1_500 })],
      [expense({ amountMinor: 1_000 })],
      'INR',
    );
    expect(up.deltaMinor).toBe(500);
    expect(up.changeRatio).toBeCloseTo(0.5);
    expect(up.direction).toBe('up');

    const down = compareMonths(
      [expense({ amountMinor: 500 })],
      [expense({ amountMinor: 2_000 })],
      'INR',
    );
    expect(down.changeRatio).toBeCloseTo(-0.75);
    expect(down.direction).toBe('down');
  });

  it('has no ratio when the previous month is empty', () => {
    const comparison = compareMonths(
      [expense({ amountMinor: 1_000 })],
      [],
      'INR',
    );

    expect(comparison.changeRatio).toBeNull();
    expect(comparison.direction).toBe('up');
    expect(comparison.previousMinor).toBe(0);
  });

  it('handles no spending in either month', () => {
    expect(compareMonths([], [], 'INR')).toEqual({
      currentMinor: 0,
      previousMinor: 0,
      deltaMinor: 0,
      changeRatio: null,
      direction: 'flat',
    });
  });
});
