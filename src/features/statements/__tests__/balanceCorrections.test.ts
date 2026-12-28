import type { Category } from '@/db/schema';
import {
  deriveStatementBalanceAnchors,
  isAppliedCorrectionUnchanged,
  parseAppliedBalanceCorrections,
} from '@/features/statements/balanceCorrections';
import {
  extractStatementPeriod,
  parseBalanceMinor,
} from '@/features/statements/normalizer';
import { parseStatementFile } from '@/features/statements/parseStatement';
import type {
  PdfTextItem,
  PdfTextPage,
} from '@/features/statements/parsers/pdfLayout';

const TEST_CATEGORIES: Category[] = [
  { id: 'cat_food', name: 'Food & Drink', emoji: '🍔', color: '#F97316' },
  { id: 'cat_salary', name: 'Salary', emoji: '💰', color: '#059669' },
  { id: 'cat_other', name: 'Other', emoji: '🏷️', color: '#64748B' },
].map((cat, index) => ({
  ...cat,
  sortOrder: index,
  createdAt: 1000,
  updatedAt: 1000,
  deletedAt: null,
}));

function item(
  str: string,
  x: number,
  y: number,
  width = Math.max(4, str.length * 3.2),
): PdfTextItem {
  return { height: 7, str, width, x, y };
}

function pdfBytes(): Uint8Array {
  return new Uint8Array([1, 2, 3, 4]);
}

describe('parseBalanceMinor', () => {
  it('parses signed balances including zero and DR/CR markers', () => {
    expect(parseBalanceMinor('30,910.28')).toBe(3_091_028);
    expect(parseBalanceMinor('Rs. 2,000.00')).toBe(200_000);
    expect(parseBalanceMinor('0.00')).toBe(0);
    expect(parseBalanceMinor('-1,234.50')).toBe(-123_450);
    expect(parseBalanceMinor('(1,234.50)')).toBe(-123_450);
    expect(parseBalanceMinor('1,234.50 DR')).toBe(-123_450);
    expect(parseBalanceMinor('1,234.50CR')).toBe(123_450);
    expect(parseBalanceMinor(1234.5)).toBe(123_450);
    expect(parseBalanceMinor(-1234.5)).toBe(-123_450);
  });

  it('rejects blanks and non-amounts', () => {
    expect(parseBalanceMinor('')).toBeNull();
    expect(parseBalanceMinor('-')).toBeNull();
    expect(parseBalanceMinor(null)).toBeNull();
    expect(parseBalanceMinor('Opening Balance')).toBeNull();
  });
});

describe('extractStatementPeriod', () => {
  it('extracts explicit period ranges', () => {
    expect(
      extractStatementPeriod('Statement Period: 01-11-2026 to 30-11-2026'),
    ).toEqual({ periodStart: '2026-11-01', periodEnd: '2026-11-30' });
    expect(extractStatementPeriod('From 01/12/2026 to 31/12/2026')).toEqual({
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
    });
    expect(extractStatementPeriod('No period here')).toEqual({
      periodStart: null,
      periodEnd: null,
    });
  });
});

describe('statement balance extraction', () => {
  it('reads opening/closing summary rows and period from CSV', async () => {
    const csv = [
      'Statement Period: 01-11-2026 to 30-11-2026',
      'Date,Description,Debit,Credit,Balance',
      ',Opening Balance,,,"50,000.00"',
      '2026-11-05,UPI Coffee,250.00,,"49,750.00"',
      '2026-11-20,Salary,,10000.00,"59,750.00"',
      ',Closing Balance,,,"59,750.00"',
    ].join('\n');

    const result = await parseStatementFile(
      { name: 'nov-statement.csv', textContent: csv },
      TEST_CATEGORIES,
      'INR',
    );

    expect(result.expenses).toHaveLength(2);
    expect(result.balances).toEqual({
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      openingBalanceMinor: 5_000_000,
      closingBalanceMinor: 5_975_000,
    });
    expect(deriveStatementBalanceAnchors(result.balances)).toEqual([
      { month: '2026-11', amountMinor: 5_000_000, kind: 'opening' },
      { month: '2026-12', amountMinor: 5_975_000, kind: 'closing' },
    ]);
  });

  it('treats dated opening/closing rows as hints, not transactions', async () => {
    const csv = [
      'Statement Period: 01-12-2026 to 31-12-2026',
      'Date,Description,Amount,Balance',
      '2026-12-01,Opening Balance,10000.00,"10,000.00"',
      '2026-12-05,Coffee,-250.00,"9,750.00"',
      '2026-12-31,Closing Balance,,"9,750.00"',
    ].join('\n');

    const result = await parseStatementFile(
      { name: 'dated-summary.csv', textContent: csv },
      TEST_CATEGORIES,
      'INR',
    );

    expect(result.expenses).toHaveLength(1);
    expect(result.expenses[0]).toMatchObject({
      occurredOn: '2026-12-05',
      amountMinor: 25_000,
      type: 'expense',
    });
    expect(result.balances).toEqual({
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      openingBalanceMinor: 1_000_000,
      closingBalanceMinor: 975_000,
    });
  });

  it('derives opening/closing balances from running balances when summary rows are absent', async () => {
    const csv = [
      'Date,Description,Amount,Balance',
      '2026-12-03,UPI Coffee,-250.00,"9,750.00"',
      '2026-12-04,Salary,10000.00,"19,750.00"',
    ].join('\n');

    const result = await parseStatementFile(
      { name: 'running.csv', textContent: csv },
      TEST_CATEGORIES,
      'INR',
    );

    expect(result.expenses).toHaveLength(2);
    expect(result.balances).toEqual({
      periodStart: '2026-12-03',
      periodEnd: '2026-12-04',
      openingBalanceMinor: 1_000_000,
      closingBalanceMinor: 1_975_000,
    });
  });

  it('extracts opening/closing balances and period from positioned PDF lines', async () => {
    const pages: PdfTextPage[] = [
      {
        items: [
          item('Statement Period: 01-11-2026 to 30-11-2026', 40, 772, 250),
          item('Date', 40, 750, 30),
          item('Description', 150, 750, 65),
          item('Debit', 380, 750, 30),
          item('Credit', 460, 750, 35),
          item('Balance', 540, 750, 40),
          item('Opening Balance', 280, 742, 75),
          item('50,000.00', 500, 742, 50),
          item('05/11/2026', 40, 726, 60),
          item('UPI COFFEE', 150, 726, 80),
          item('250.00', 400, 726, 40),
          item('49,750.00', 560, 726, 55),
          item('20/11/2026', 40, 710, 60),
          item('SALARY', 150, 710, 60),
          item('10,000.00', 470, 710, 55),
          item('59,750.00', 560, 710, 55),
          item('Closing Balance', 280, 692, 75),
          item('59,750.00', 500, 692, 50),
        ],
      },
    ];

    const result = await parseStatementFile(
      { name: 'nov-statement.pdf', bytes: pdfBytes() },
      TEST_CATEGORIES,
      'INR',
      { extractPdfPages: async () => pages },
    );

    expect(result.expenses).toHaveLength(2);
    expect(result.expenses.map((e) => e.amountMinor)).toEqual([25_000, 1_000_000]);
    expect(result.balances).toEqual({
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      openingBalanceMinor: 5_000_000,
      closingBalanceMinor: 5_975_000,
    });
  });
});

describe('deriveStatementBalanceAnchors', () => {
  it('returns no anchors without balances or periods', () => {
    expect(deriveStatementBalanceAnchors(null)).toEqual([]);
    expect(
      deriveStatementBalanceAnchors({
        periodStart: null,
        periodEnd: null,
        openingBalanceMinor: 1000,
        closingBalanceMinor: 2000,
      }),
    ).toEqual([]);
  });

  it('converts credit-card/loan statement balances to signed liability anchors', () => {
    const anchors = deriveStatementBalanceAnchors(
      {
        periodStart: '2026-12-01',
        periodEnd: '2026-12-31',
        openingBalanceMinor: 500_000,
        closingBalanceMinor: 400_000,
      },
      { isLiability: true },
    );

    expect(anchors).toEqual([
      { month: '2026-12', amountMinor: -500_000, kind: 'opening' },
      { month: '2027-01', amountMinor: -400_000, kind: 'closing' },
    ]);
  });

  it('handles statements with only a closing or only an opening balance', () => {
    expect(
      deriveStatementBalanceAnchors({
        periodStart: '2026-12-01',
        periodEnd: '2026-12-31',
        openingBalanceMinor: null,
        closingBalanceMinor: 400_000,
      }),
    ).toEqual([
      { month: '2027-01', amountMinor: 400_000, kind: 'closing' },
    ]);
    expect(
      deriveStatementBalanceAnchors({
        periodStart: '2026-12-01',
        periodEnd: '2026-12-31',
        openingBalanceMinor: 500_000,
        closingBalanceMinor: null,
      }),
    ).toEqual([
      { month: '2026-12', amountMinor: 500_000, kind: 'opening' },
    ]);
  });
});

describe('parseAppliedBalanceCorrections', () => {
  it('reads correction undo metadata alongside PDF diagnostics', () => {
    const raw = JSON.stringify({
      pageCount: 1,
      balanceCorrections: [
        {
          month: '2026-11',
          appliedAmountMinor: 5_000_000,
          hadExisting: true,
          previousAmountMinor: 4_500_000,
          previousDeletedAt: null,
        },
        {
          month: '2026-12',
          appliedAmountMinor: 5_975_000,
          hadExisting: false,
          previousAmountMinor: null,
          previousDeletedAt: null,
        },
        { month: 'bad-entry' },
      ],
    });

    expect(parseAppliedBalanceCorrections(raw)).toEqual([
      {
        month: '2026-11',
        appliedAmountMinor: 5_000_000,
        hadExisting: true,
        previousAmountMinor: 4_500_000,
        previousDeletedAt: null,
      },
      {
        month: '2026-12',
        appliedAmountMinor: 5_975_000,
        hadExisting: false,
        previousAmountMinor: null,
        previousDeletedAt: null,
      },
    ]);
  });

  it('returns an empty list for missing, malformed, or unrelated diagnostics', () => {
    expect(parseAppliedBalanceCorrections(null)).toEqual([]);
    expect(parseAppliedBalanceCorrections('not json')).toEqual([]);
    expect(
      parseAppliedBalanceCorrections(JSON.stringify({ pageCount: 2 })),
    ).toEqual([]);
  });
});

describe('isAppliedCorrectionUnchanged', () => {
  const correction = { appliedAmountMinor: 500_000 };
  const importedAt = 10_000;

  it('reverts an anchor that still matches what the import wrote', () => {
    expect(
      isAppliedCorrectionUnchanged(
        correction,
        { amountMinor: 500_000, deletedAt: null, updatedAt: importedAt },
        importedAt,
      ),
    ).toBe(true);
  });

  it('leaves a manual correction alone even when its amount matches', () => {
    expect(
      isAppliedCorrectionUnchanged(
        correction,
        { amountMinor: 500_000, deletedAt: null, updatedAt: importedAt + 1 },
        importedAt,
      ),
    ).toBe(false);
  });

  it('skips missing, deleted, or amount-changed anchors', () => {
    expect(isAppliedCorrectionUnchanged(correction, null, importedAt)).toBe(
      false,
    );
    expect(
      isAppliedCorrectionUnchanged(
        correction,
        { amountMinor: 500_000, deletedAt: 12_000, updatedAt: importedAt },
        importedAt,
      ),
    ).toBe(false);
    expect(
      isAppliedCorrectionUnchanged(
        correction,
        { amountMinor: 499_999, deletedAt: null, updatedAt: importedAt },
        importedAt,
      ),
    ).toBe(false);
  });
});
