import {
  formatAmountInput,
  formatMoneyMinor,
  formatSignedMoneyMinor,
  parseAmountToMinor,
} from '../money';

describe('parseAmountToMinor', () => {
  it.each([
    ['12.34', 1234],
    ['12,34', 1234],
    ['0.5', 50],
    ['.5', 50],
    [',5', 50],
    [' 7 ', 700],
    ['100', 10000],
    ['0.29', 29],
    ['999999999.99', 99_999_999_999],
  ])('parses %p into %p minor units', (input, expected) => {
    expect(parseAmountToMinor(input)).toEqual({
      ok: true,
      amountMinor: expected,
    });
  });

  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['abc', 'invalid'],
    ['-5', 'invalid'],
    ['1.234', 'invalid'],
    ['1,234.56', 'invalid'],
    ['12.', 'invalid'],
    ['0', 'zero'],
    ['0.00', 'zero'],
    ['1000000000', 'too_large'],
  ] as const)('rejects %p with %p', (input, error) => {
    expect(parseAmountToMinor(input)).toEqual({ ok: false, error });
  });

  it('accepts zero when allowZero is set', () => {
    expect(parseAmountToMinor('0', { allowZero: true })).toEqual({
      ok: true,
      amountMinor: 0,
    });
    expect(parseAmountToMinor('0.00', { allowZero: true })).toEqual({
      ok: true,
      amountMinor: 0,
    });
  });

  it('still rejects zero by default', () => {
    expect(parseAmountToMinor('0')).toEqual({ ok: false, error: 'zero' });
  });
});

describe('formatMoneyMinor', () => {
  it('formats integer minor units as currency', () => {
    expect(formatMoneyMinor(1234, 'USD', 'en-US')).toBe('$12.34');
    expect(formatMoneyMinor(50, 'USD', 'en-US')).toBe('$0.50');
    expect(formatMoneyMinor(100_00, 'USD', 'en-US')).toBe('$100.00');
  });

  it('formats Indian rupees', () => {
    expect(formatMoneyMinor(1234, 'INR', 'en-IN')).toBe('₹12.34');
    expect(formatMoneyMinor(1_234_56, 'INR', 'en-IN')).toBe('₹1,234.56');
  });
});

describe('formatAmountInput', () => {
  it('formats minor units for the editable amount field', () => {
    expect(formatAmountInput(1234)).toBe('12.34');
    expect(formatAmountInput(50)).toBe('0.50');
    expect(formatAmountInput(100_00)).toBe('100.00');
  });

  it('round-trips through parseAmountToMinor', () => {
    for (const minor of [1, 29, 50, 1234, 99_999_999_999]) {
      expect(parseAmountToMinor(formatAmountInput(minor))).toEqual({
        ok: true,
        amountMinor: minor,
      });
    }
  });
});

describe('formatSignedMoneyMinor', () => {
  it('always shows a sign for non-zero activity amounts', () => {
    expect(formatSignedMoneyMinor(1234, 'USD', 'en-US')).toBe('+$12.34');
    expect(formatSignedMoneyMinor(-1234, 'USD', 'en-US')).toBe('-$12.34');
    expect(formatSignedMoneyMinor(0, 'USD', 'en-US')).toBe('$0.00');
  });
});
