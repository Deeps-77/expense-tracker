import * as XLSX from 'xlsx';

import type { Category } from '@/db/schema';
import { parseStatementDate } from '@/features/statements/normalizer';
import { parseStatementFile } from '@/features/statements/parseStatement';
import type {
  PdfTextItem,
  PdfTextPage,
} from '@/features/statements/parsers/pdfLayout';

const TEST_CATEGORIES: Category[] = [
  { id: 'cat_food', name: 'Food & Drink', emoji: '🍔', color: '#F97316' },
  { id: 'cat_transport', name: 'Transport', emoji: '🚌', color: '#3B82F6' },
  { id: 'cat_bills', name: 'Bills', emoji: '🧾', color: '#8B5CF6' },
  { id: 'cat_shopping', name: 'Shopping', emoji: '🛍️', color: '#EC4899' },
  { id: 'cat_health', name: 'Health', emoji: '💊', color: '#10B981' },
  { id: 'cat_fun', name: 'Fun', emoji: '🎉', color: '#F59E0B' },
  { id: 'cat_home', name: 'Home', emoji: '🏠', color: '#14B8A6' },
  { id: 'cat_education', name: 'Education', emoji: '📚', color: '#6366F1' },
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

function bankHeader(): PdfTextItem[] {
  return [
    item('S No.', 43, 750, 18),
    item('Transaction', 74, 750, 39),
    item('Date', 74, 742.5, 15),
    item('Cheque', 136, 750, 26),
    item('Number', 136, 742.5, 26),
    item('Transaction Remarks', 188, 750, 70),
    item('Withdrawal', 363, 750, 37),
    item('Amount (INR)', 363, 742.5, 45),
    item('Deposit Amount', 425, 750, 54),
    item('(INR)', 425, 742.5, 17),
    item('Balance (INR)', 486, 750, 45),
  ];
}

function pdfBytes(): Uint8Array {
  return new Uint8Array([1, 2, 3, 4]);
}

describe('parseStatementDate', () => {
  it('parses ISO, slash, named-month, and Excel serial dates', () => {
    expect(parseStatementDate('2026-12-05')).toEqual({
      dateKey: '2026-12-05',
      monthKey: '2026-12',
    });
    expect(parseStatementDate('25/11/2026')).toEqual({
      dateKey: '2026-11-25',
      monthKey: '2026-11',
    });
    expect(parseStatementDate('05-Jan-26')).toEqual({
      dateKey: '2026-01-05',
      monthKey: '2026-01',
    });
    // Excel serial 46023 = 2026-01-01
    expect(parseStatementDate(46023)).toEqual({
      dateKey: '2026-01-01',
      monthKey: '2026-01',
    });
  });

  it('rejects invalid calendar dates', () => {
    expect(parseStatementDate('2026-02-30')).toBeNull();
    expect(parseStatementDate('not-a-date')).toBeNull();
  });
});

describe('parseStatementFile', () => {
  it('extracts expenses, dates, months, new categories, and Other fallbacks from CSV', async () => {
    const csv = [
      'Account Statement,Demo Bank',
      '',
      'Date,Description,Category,Debit,Credit',
      '2026-12-01,Swiggy Order,,245.50,',
      '2026-12-02,Salary Deposit,,0,50000.00',
      '15/11/2026,"Netflix, Monthly",Subscriptions,649.00,',
      '16/11/2026,Random Corner Store,,120.00,',
    ].join('\n');

    const result = await parseStatementFile(
      { name: 'statement.csv', textContent: csv },
      TEST_CATEGORIES,
      'INR',
    );

    expect(result.format).toBe('csv');
    expect(result.months).toEqual(['2026-12', '2026-11']);
    expect(result.expenses).toHaveLength(3);

    // Keyword matched to Food & Drink
    expect(result.expenses[0]).toMatchObject({
      occurredOn: '2026-12-01',
      monthKey: '2026-12',
      amountMinor: 24550,
      categoryId: 'cat_food',
      fellBackToOther: false,
    });

    // Explicit new category "Subscriptions" queued for creation
    expect(result.expenses[1]).toMatchObject({
      occurredOn: '2026-11-15',
      monthKey: '2026-11',
      amountMinor: 64900,
      categoryId: null,
      categoryName: 'Subscriptions',
      fellBackToOther: false,
    });
    expect(result.newCategories).toHaveLength(1);
    expect(result.newCategories[0].name).toBe('Subscriptions');

    // Unrecognized merchant + no category → falls back to Other
    expect(result.expenses[2]).toMatchObject({
      occurredOn: '2026-11-16',
      monthKey: '2026-11',
      amountMinor: 12000,
      categoryId: 'cat_other',
      categoryName: 'Other',
      fellBackToOther: true,
    });
  });

  it('extracts expenses from Excel (.xlsx) workbooks', async () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Date', 'Narration', 'Amount', 'Category'],
      ['2026-10-10', 'Uber Ride', -320.25, ''],
      ['2026-10-11', 'Cashback', 50.0, ''],
      ['2026-10-12', 'Unknown Vendor', -199.0, 'Uncategorized'],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, 'Oct');
    const bytes = new Uint8Array(
      XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer,
    );

    const result = await parseStatementFile(
      { name: 'oct-statement.xlsx', bytes },
      TEST_CATEGORIES,
      'INR',
    );

    expect(result.format).toBe('excel');
    expect(result.months).toEqual(['2026-10']);
    expect(result.expenses).toHaveLength(2);
    expect(result.expenses[0]).toMatchObject({
      amountMinor: 32025,
      categoryId: 'cat_transport',
      fellBackToOther: false,
    });
    expect(result.expenses[1]).toMatchObject({
      amountMinor: 19900,
      categoryId: 'cat_other',
      fellBackToOther: true,
    });
  });

  it('reconstructs table rows from positioned PDF cells across pages', async () => {
    const pages: PdfTextPage[] = [
      {
        items: [
          item('ICICI Bank Account Statement', 40, 790, 187),
          ...bankHeader(),
          item('UPI/STARBUCKS COFFEE/123456', 188, 727, 119),
          item('1', 43, 726.5, 4),
          item('01/12/2026', 74, 726.5, 40),
          item('350.00', 394, 726.5, 24),
          item('12,345.67', 517, 726.5, 36),
          item('NEFT CR ACME SALARY', 188, 710.5, 87),
          item('2', 43, 710, 4),
          item('02/12/2026', 74, 710, 40),
          item('000123', 136, 710, 27),
          item('50,000.00', 444, 710, 36),
          item('62,345.67', 517, 710, 36),
        ],
      },
      {
        items: [
          ...bankHeader(),
          item('UPI/UBER RIDE/998877', 188, 727, 83),
          item('3', 43, 726.5, 4),
          item('03/12/2026', 74, 726.5, 40),
          item('180.00', 394, 726.5, 24),
          item('62,165.67', 517, 726.5, 36),
        ],
      },
    ];

    const result = await parseStatementFile(
      { name: 'bank-statement.pdf', bytes: pdfBytes() },
      TEST_CATEGORIES,
      'INR',
      { extractPdfPages: async () => pages },
    );

    expect(result.format).toBe('pdf');
    expect(result.months).toEqual(['2026-12']);
    expect(result.expenses).toHaveLength(2);
    expect(result.expenses[0]).toMatchObject({
      occurredOn: '2026-12-01',
      amountMinor: 35000,
      categoryId: 'cat_food',
      note: 'UPI/STARBUCKS COFFEE/123456',
    });
    expect(result.expenses[1]).toMatchObject({
      occurredOn: '2026-12-03',
      amountMinor: 18000,
      note: 'UPI/UBER RIDE/998877',
    });
    // The salary deposit must not be imported as an expense.
    expect(result.expenses.map((expense) => expense.occurredOn)).not.toContain(
      '2026-12-02',
    );
  });

  it('uses running balances to classify single-amount PDF columns', async () => {
    const header = [
      item('Date', 74, 750, 20),
      item('Description', 188, 750, 45),
      item('Amount', 363, 750, 30),
      item('Balance', 486, 750, 35),
    ];
    const row = (
      serial: string,
      date: string,
      description: string,
      amount: string,
      balance: string,
      y: number,
    ) => [
      item(serial, 43, y, 4),
      item(date, 74, y, 40),
      item(description, 188, y, 90),
      item(amount, 394, y, 24),
      item(balance, 517, y, 36),
    ];

    const pages: PdfTextPage[] = [
      {
        items: [
          ...header,
          // Newest first: the bank statements are in descending date order.
          ...row('3', '03/12/2026', 'UPI/UBER RIDE', '200.00', '1,300.00', 726),
          ...row(
            '2',
            '02/12/2026',
            'NEFT CR SALARY',
            '500.00',
            '1,500.00',
            710,
          ),
          ...row(
            '1',
            '01/12/2026',
            'UPI/COFFEE',
            '350.00',
            '1,000.00',
            694,
          ),
        ],
      },
    ];

    const result = await parseStatementFile(
      { name: 'amount-only.pdf', bytes: pdfBytes() },
      TEST_CATEGORIES,
      'INR',
      { extractPdfPages: async () => pages },
    );

    expect(result.expenses).toHaveLength(2);
    expect(result.expenses.map((expense) => expense.amountMinor)).toEqual([
      20000, 35000,
    ]);
    expect(result.expenses.map((expense) => expense.occurredOn)).not.toContain(
      '2026-12-02',
    );
  });

  it('falls back to positioned text lines when no table header is found', async () => {
    const pages: PdfTextPage[] = [
      {
        items: [
          item('12/12/2026 Starbucks Coffee 350.00 DR', 10, 700),
          item('13/12/2026 Unknown Merchant 180.00 6,170.00', 10, 680),
        ],
      },
    ];

    const result = await parseStatementFile(
      { name: 'plain-lines.pdf', bytes: pdfBytes() },
      TEST_CATEGORIES,
      'INR',
      { extractPdfPages: async () => pages },
    );

    expect(result.expenses).toHaveLength(2);
    expect(result.expenses[0]).toMatchObject({
      occurredOn: '2026-12-12',
      amountMinor: 35000,
      categoryId: 'cat_food',
    });
    expect(result.expenses[1]).toMatchObject({
      occurredOn: '2026-12-13',
      amountMinor: 18000,
      categoryId: 'cat_other',
      fellBackToOther: true,
    });
  });

  it('throws a clear error for scanned PDFs with no text', async () => {
    await expect(
      parseStatementFile(
        { name: 'scanned.pdf', bytes: pdfBytes() },
        TEST_CATEGORIES,
        'USD',
        { extractPdfPages: async () => [{ items: [] }] },
      ),
    ).rejects.toThrow(/No selectable text/i);
  });

  it('throws an actionable error when the PDF runtime cannot open a file', async () => {
    await expect(
      parseStatementFile(
        { name: 'locked.pdf', bytes: pdfBytes() },
        TEST_CATEGORIES,
        'INR',
        {
          extractPdfPages: async () => {
            throw new Error('PasswordException');
          },
        },
      ),
    ).rejects.toThrow(/password-protected or damaged/i);
  });
});
