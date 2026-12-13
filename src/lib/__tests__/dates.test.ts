import {
  dateKeyToDate,
  formatDayLabel,
  formatMonthLabel,
  isMonthKey,
  monthKeyOf,
  monthStart,
  nextMonthStart,
  shiftMonthKey,
  toDateKey,
} from '../dates';

describe('date keys', () => {
  it('formats local calendar dates without timezone drift', () => {
    // 23:30 local — must still be the same calendar day.
    const lateEvening = new Date(2026, 0, 5, 23, 30);
    expect(toDateKey(lateEvening)).toBe('2026-01-05');
    expect(monthKeyOf(lateEvening)).toBe('2026-01');
  });

  it('handles month boundaries', () => {
    expect(monthStart('2026-02')).toBe('2026-02-01');
    expect(nextMonthStart('2026-02')).toBe('2026-03-01');
    expect(nextMonthStart('2026-12')).toBe('2027-01-01');
  });

  it('shifts month keys across year boundaries', () => {
    expect(shiftMonthKey('2026-01', -1)).toBe('2025-12');
    expect(shiftMonthKey('2026-12', 1)).toBe('2027-01');
    expect(shiftMonthKey('2026-03', -3)).toBe('2025-12');
    expect(shiftMonthKey('2026-03', 0)).toBe('2026-03');
  });

  it('round-trips calendar keys through local dates', () => {
    const date = dateKeyToDate('2026-01-05');
    expect(date.getFullYear()).toBe(2026);
    expect(date.getMonth()).toBe(0);
    expect(date.getDate()).toBe(5);
    expect(toDateKey(date)).toBe('2026-01-05');
  });

  it('validates month keys for route params', () => {
    expect(isMonthKey('2026-01')).toBe(true);
    expect(isMonthKey('2026-12')).toBe(true);
    expect(isMonthKey('2026-13')).toBe(false);
    expect(isMonthKey('2026-00')).toBe(false);
    expect(isMonthKey('2026-1')).toBe(false);
    expect(isMonthKey('2026-01-05')).toBe(false);
    expect(isMonthKey(undefined)).toBe(false);
  });
});

describe('labels', () => {
  it('formats month and day labels', () => {
    expect(formatMonthLabel('2026-01', 'en-US')).toBe('January 2026');
    expect(formatDayLabel('2026-01-05', 'en-US')).toBe('Mon, Jan 5');
  });
});
