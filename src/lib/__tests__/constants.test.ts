import {
  CURRENCY_OPTIONS,
  DEFAULT_CURRENCY,
  isCurrencyCode,
} from '../constants';

describe('currency options', () => {
  it('includes the Indian rupee', () => {
    expect(CURRENCY_OPTIONS.map((option) => option.code)).toContain('INR');
    expect(
      CURRENCY_OPTIONS.find((option) => option.code === 'INR')?.symbol,
    ).toBe('₹');
  });

  it('validates supported currency codes', () => {
    expect(isCurrencyCode('INR')).toBe(true);
    expect(isCurrencyCode('USD')).toBe(true);
    expect(isCurrencyCode('JPY')).toBe(false);
    expect(isCurrencyCode('usd')).toBe(false);
    expect(isCurrencyCode(null)).toBe(false);
    expect(isCurrencyCode(undefined)).toBe(false);
  });

  it('defaults to the Indian rupee', () => {
    expect(isCurrencyCode(DEFAULT_CURRENCY)).toBe(true);
    expect(DEFAULT_CURRENCY).toBe('INR');
  });
});
