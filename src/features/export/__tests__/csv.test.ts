import {
  escapeCsvValue,
  formatMinorForCsv,
  transactionsToCsv,
  type CsvTransaction,
} from '../csv';

function row(overrides: Partial<CsvTransaction> = {}): CsvTransaction {
  return {
    occurredOn: '2026-12-05',
    type: 'expense',
    categoryName: 'Food & Drink',
    amountMinor: 12_345,
    currency: 'INR',
    note: 'Lunch',
    ...overrides,
  };
}

describe('escapeCsvValue', () => {
  it('leaves plain values untouched', () => {
    expect(escapeCsvValue('Lunch')).toBe('Lunch');
    expect(escapeCsvValue('')).toBe('');
  });

  it('quotes commas, quotes, and newlines', () => {
    expect(escapeCsvValue('Coffee, tea')).toBe('"Coffee, tea"');
    expect(escapeCsvValue('He said "hi"')).toBe('"He said ""hi"""');
    expect(escapeCsvValue('line one\nline two')).toBe(
      '"line one\nline two"',
    );
    expect(escapeCsvValue('line one\r\nline two')).toBe(
      '"line one\r\nline two"',
    );
  });
});

describe('formatMinorForCsv', () => {
  it('renders two decimal places without floating point math', () => {
    expect(formatMinorForCsv(0)).toBe('0.00');
    expect(formatMinorForCsv(5)).toBe('0.05');
    expect(formatMinorForCsv(1_234)).toBe('12.34');
    expect(formatMinorForCsv(1_000_000)).toBe('10000.00');
    expect(formatMinorForCsv(-1_250)).toBe('-12.50');
  });
});

describe('transactionsToCsv', () => {
  it('writes a header and one CRLF-terminated line per row', () => {
    const csv = transactionsToCsv([
      row(),
      row({
        occurredOn: '2026-12-06',
        type: 'income',
        categoryName: null,
        amountMinor: 5_000,
        currency: 'USD',
        note: 'Refund, "bonus"',
      }),
    ]);

    expect(csv).toBe(
      [
        'Date,Type,Category,Amount,Currency,Note',
        '2026-12-05,expense,Food & Drink,123.45,INR,Lunch',
        '2026-12-06,income,Uncategorized,50.00,USD,"Refund, ""bonus"""',
        '',
      ].join('\r\n'),
    );
  });

  it('still emits a header when there are no transactions', () => {
    expect(transactionsToCsv([])).toBe('Date,Type,Category,Amount,Currency,Note\r\n');
  });
});
