import { formatMoneyMinor, parseAmountToMinor } from '../money';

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
});

describe('formatMoneyMinor', () => {
  it('formats integer minor units as currency', () => {
    expect(formatMoneyMinor(1234, 'USD', 'en-US')).toBe('$12.34');
    expect(formatMoneyMinor(50, 'USD', 'en-US')).toBe('$0.50');
    expect(formatMoneyMinor(100_00, 'USD', 'en-US')).toBe('$100.00');
  });
});
