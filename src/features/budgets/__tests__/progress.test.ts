import {
  BUDGET_WARNING_THRESHOLD,
  computeBudgetProgress,
} from '../progress';

describe('computeBudgetProgress', () => {
  it('tracks spending below the budget', () => {
    const progress = computeBudgetProgress(4_000, 10_000);

    expect(progress).toEqual({
      spentMinor: 4_000,
      budgetMinor: 10_000,
      remainingMinor: 6_000,
      ratio: 0.4,
      barRatio: 0.4,
      status: 'safe',
    });
  });

  it('warns from 80% through exactly 100%', () => {
    expect(computeBudgetProgress(7_999, 10_000).status).toBe('safe');
    expect(computeBudgetProgress(8_000, 10_000).status).toBe('warning');
    expect(computeBudgetProgress(10_000, 10_000)).toEqual({
      spentMinor: 10_000,
      budgetMinor: 10_000,
      remainingMinor: 0,
      ratio: 1,
      barRatio: 1,
      status: 'warning',
    });
    expect(BUDGET_WARNING_THRESHOLD).toBe(0.8);
  });

  it('reports overspending with a full, clamped bar', () => {
    const progress = computeBudgetProgress(12_500, 10_000);

    expect(progress.remainingMinor).toBe(-2_500);
    expect(progress.ratio).toBe(1.25);
    expect(progress.barRatio).toBe(1);
    expect(progress.status).toBe('over');
  });

  it('handles an empty month', () => {
    const progress = computeBudgetProgress(0, 10_000);

    expect(progress.spentMinor).toBe(0);
    expect(progress.remainingMinor).toBe(10_000);
    expect(progress.status).toBe('safe');
  });

  it('never divides by zero or returns a negative bar', () => {
    expect(computeBudgetProgress(1_000, 0)).toEqual({
      spentMinor: 1_000,
      budgetMinor: 0,
      remainingMinor: -1_000,
      ratio: 0,
      barRatio: 0,
      status: 'safe',
    });
    expect(computeBudgetProgress(-500, 10_000).spentMinor).toBe(0);
  });
});
