import * as XLSX from 'xlsx';

import type { Category } from '@/db/schema';
import { parseStatementDate } from '@/features/statements/normalizer';
import {
  parseStatementFile,
  preparePdfImport,
  statementFromPdfMapping,
} from '@/features/statements/parseStatement';
import {
  assignExclusiveRole,
  buildColumnClusters,
  buildRowsFromMapping,
  columnFingerprint,
  findMatchingTemplate,
  mappingHasAmount,
  mappingHasDate,
  type PdfColumnMapping,
} from '@/features/statements/parsers/pdfColumns';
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
  { id: 'cat_salary', name: 'Salary', emoji: '💰', color: '#059669' },
  { id: 'cat_interest', name: 'Interest', emoji: '🏦', color: '#0EA5E9' },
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
    expect(result.expenses).toHaveLength(4);

    // Keyword matched to Food & Drink
    expect(result.expenses[0]).toMatchObject({
      occurredOn: '2026-12-01',
      monthKey: '2026-12',
      amountMinor: 24550,
      categoryId: 'cat_food',
      fellBackToOther: false,
      type: 'expense',
    });

    // A Credit-column row imports as income, never as an expense.
    expect(result.expenses[1]).toMatchObject({
      occurredOn: '2026-12-02',
      monthKey: '2026-12',
      amountMinor: 5000000,
      categoryId: 'cat_salary',
      fellBackToOther: false,
      type: 'income',
    });

    // Explicit new category "Subscriptions" queued for creation
    expect(result.expenses[2]).toMatchObject({
      occurredOn: '2026-11-15',
      monthKey: '2026-11',
      amountMinor: 64900,
      categoryId: null,
      categoryName: 'Subscriptions',
      fellBackToOther: false,
      type: 'expense',
    });
    expect(result.newCategories).toHaveLength(1);
    expect(result.newCategories[0].name).toBe('Subscriptions');

    // Unrecognized merchant + no category → falls back to Other
    expect(result.expenses[3]).toMatchObject({
      occurredOn: '2026-11-16',
      monthKey: '2026-11',
      amountMinor: 12000,
      categoryId: 'cat_other',
      categoryName: 'Other',
      fellBackToOther: true,
      type: 'expense',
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
    expect(result.expenses).toHaveLength(3);
    expect(result.expenses[0]).toMatchObject({
      amountMinor: 32025,
      categoryId: 'cat_transport',
      fellBackToOther: false,
      type: 'expense',
    });
    // Positive amount in a signed column is a credit → income.
    expect(result.expenses[1]).toMatchObject({
      amountMinor: 5000,
      categoryId: 'cat_interest',
      fellBackToOther: false,
      type: 'income',
    });
    expect(result.expenses[2]).toMatchObject({
      amountMinor: 19900,
      categoryId: 'cat_other',
      fellBackToOther: true,
      type: 'expense',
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
    expect(result.expenses).toHaveLength(3);
    expect(result.expenses[0]).toMatchObject({
      occurredOn: '2026-12-01',
      amountMinor: 35000,
      categoryId: 'cat_food',
      note: 'UPI/STARBUCKS COFFEE/123456',
      type: 'expense',
    });
    // The salary deposit (Deposit Amount column) is income, not an expense.
    expect(result.expenses[1]).toMatchObject({
      occurredOn: '2026-12-02',
      amountMinor: 5000000,
      categoryId: 'cat_salary',
      type: 'income',
    });
    expect(result.expenses[2]).toMatchObject({
      occurredOn: '2026-12-03',
      amountMinor: 18000,
      note: 'UPI/UBER RIDE/998877',
      type: 'expense',
    });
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

    expect(result.expenses).toHaveLength(3);
    expect(result.expenses.map((expense) => expense.amountMinor)).toEqual([
      20000, 50000, 35000,
    ]);
    // Balance movement identifies the salary row as a credit → income.
    expect(result.expenses.map((expense) => expense.type)).toEqual([
      'expense',
      'income',
      'expense',
    ]);
  });

  it('treats attached CR/DR suffixes in a single Amount column as direction', async () => {
    const csv = [
      'Date,Description,Amount',
      '2026-12-01,NEFT SALARY ACME,50000.00CR',
      '2026-12-02,UPI COFFEE,450.00DR',
      '2026-12-03,UPI BUS FARE,120.00',
    ].join('\n');

    const result = await parseStatementFile(
      { name: 'suffix.csv', textContent: csv },
      TEST_CATEGORIES,
      'INR',
    );

    expect(result.expenses.map((e) => e.type)).toEqual([
      'income',
      'expense',
      'expense',
    ]);
    expect(result.expenses.map((e) => e.amountMinor)).toEqual([
      5000000, 45000, 12000,
    ]);
  });

  it('classifies attached CR/DR markers in single-amount PDF columns', async () => {
    const header = [
      item('Date', 74, 750, 20),
      item('Description', 188, 750, 45),
      item('Amount', 363, 750, 30),
      item('Balance', 486, 750, 35),
    ];
    const row = (
      date: string,
      description: string,
      amount: string,
      balance: string,
      y: number,
    ) => [
      item(date, 74, y, 40),
      item(description, 188, y, 90),
      item(amount, 394, y, 30),
      item(balance, 517, y, 36),
    ];
    const pages: PdfTextPage[] = [
      {
        items: [
          ...header,
          ...row('01/12/2026', 'UPI/COFFEE', '350.00DR', '9,650.00', 726),
          ...row('02/12/2026', 'NEFT SALARY ACME', '500.00CR', '10,150.00', 710),
          ...row('03/12/2026', 'UPI/BUS FARE', '200.00DR', '9,950.00', 694),
        ],
      },
    ];

    const result = await parseStatementFile(
      { name: 'suffix.pdf', bytes: pdfBytes() },
      TEST_CATEGORIES,
      'INR',
      { extractPdfPages: async () => pages },
    );

    expect(result.expenses.map((e) => e.type)).toEqual([
      'expense',
      'income',
      'expense',
    ]);
    expect(result.expenses.map((e) => e.amountMinor)).toEqual([
      35000, 50000, 20000,
    ]);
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

  it('parses an Axis-style statement with Tran Date and Particulars headers', async () => {
    const header = [
      item('Tran Date', 40, 750, 55),
      item('Particulars', 180, 750, 60),
      item('Debit', 380, 750, 30),
      item('Credit', 460, 750, 35),
      item('Balance', 540, 750, 40),
    ];
    const row = (
      date: string,
      desc: string,
      debit: string | null,
      credit: string | null,
      balance: string,
      y: number,
    ) => [
      item(date, 40, y, 60),
      item(desc, 180, y, 100),
      ...(debit ? [item(debit, 400, y, 35)] : []),
      ...(credit ? [item(credit, 470, y, 55)] : []),
      item(balance, 560, y, 50),
    ];
    const pages: PdfTextPage[] = [
      {
        items: [
          ...header,
          ...row('01/12/2026', 'UPI/SWIGGY ORDER', '450.00', null, '9,550.00', 726),
          ...row('02/12/2026', 'NEFT CR SALARY ACME', null, '50,000.00', '59,550.00', 710),
          ...row('03/12/2026', 'UPI/UBER RIDE', '180.00', null, '59,370.00', 694),
        ],
      },
    ];

    const result = await parseStatementFile(
      { name: 'axis-statement.pdf', bytes: pdfBytes() },
      TEST_CATEGORIES,
      'INR',
      { extractPdfPages: async () => pages },
    );

    expect(result.expenses).toHaveLength(3);
    expect(result.expenses.map((e) => e.amountMinor)).toEqual([
      45000, 5000000, 18000,
    ]);
    expect(result.expenses.map((e) => e.type)).toEqual([
      'expense',
      'income',
      'expense',
    ]);
    expect(result.pdfDiagnostics?.headerFound).toBe(true);
    expect(result.pdfDiagnostics?.headerLabels).toContain('Tran Date');
    expect(result.pdfDiagnostics?.headerLabels).toContain('Particulars');
    expect(result.pdfDiagnostics?.balanceMatchRate).toBe(1);
  });

  it('parses an HDFC-style statement with abbreviated split headers and cheque column', async () => {
    const header = [
      item('Date', 40, 750, 30),
      item('Narration', 150, 750, 55),
      item('Chq. No.', 300, 750, 45),
      item('Withdrawal Amt. (In Rs.)', 380, 750, 110),
      item('Deposit Amt. (In Rs.)', 470, 750, 100),
      item('Closing Balance (In Rs.)', 550, 750, 115),
    ];
    const pages: PdfTextPage[] = [
      {
        items: [
          ...header,
          item('01/12/2026', 40, 726, 60),
          item('UPI/ZOMATO FOOD', 150, 726, 90),
          item('899.00', 405, 726, 40),
          item('10,101.00', 575, 726, 55),
          item('02/12/2026', 40, 710, 60),
          item('NEFT SALARY', 150, 710, 70),
          item('000456', 300, 710, 40),
          item('75,000.00', 480, 710, 55),
          item('85,101.00', 575, 710, 55),
        ],
      },
    ];

    const result = await parseStatementFile(
      { name: 'hdfc-statement.pdf', bytes: pdfBytes() },
      TEST_CATEGORIES,
      'INR',
      { extractPdfPages: async () => pages },
    );

    expect(result.expenses).toHaveLength(2);
    expect(result.expenses[0]).toMatchObject({
      occurredOn: '2026-12-01',
      amountMinor: 89900,
      type: 'expense',
    });
    // The Deposit Amt. column row is a credit → income.
    expect(result.expenses[1]).toMatchObject({
      occurredOn: '2026-12-02',
      amountMinor: 7500000,
      type: 'income',
    });
  });

  it('infers columns from data when no table header is present', async () => {
    const row = (
      date: string,
      desc: string,
      amount: string,
      balance: string,
      y: number,
    ) => [
      item(date, 40, y, 60),
      item(desc, 150, y, 110),
      item(amount, 400, y, 55),
      item(balance, 520, y, 60),
    ];
    const pages: PdfTextPage[] = [
      {
        items: [
          ...row('01/12/2026', 'UPI/COFFEE SHOP', '350.00', '9,650.00', 726),
          ...row('02/12/2026', 'SALARY CREDIT', '50,000.00', '59,650.00', 710),
          ...row('03/12/2026', 'UPI/UBER RIDE', '200.00', '59,450.00', 694),
        ],
      },
    ];

    const result = await parseStatementFile(
      { name: 'headerless.pdf', bytes: pdfBytes() },
      TEST_CATEGORIES,
      'INR',
      { extractPdfPages: async () => pages },
    );

    expect(result.expenses.map((e) => e.amountMinor)).toEqual([
      35000, 5000000, 20000,
    ]);
    expect(result.expenses.map((e) => e.type)).toEqual([
      'expense',
      'income',
      'expense',
    ]);
    expect(result.pdfDiagnostics?.headerFound).toBe(false);
    expect(result.pdfDiagnostics?.inferredColumns).toBe(true);
    expect(result.pdfDiagnostics?.confidence).toBeGreaterThanOrEqual(0.5);
  });

  it('prefers Transaction Date over Value Date when both columns exist', async () => {
    const header = [
      item('Value Date', 40, 750, 60),
      item('Transaction Date', 120, 750, 85),
      item('Description', 220, 750, 65),
      item('Amount', 400, 750, 40),
      item('Balance', 520, 750, 45),
    ];
    const row = (
      valueDate: string,
      txnDate: string,
      desc: string,
      amount: string,
      balance: string,
      y: number,
    ) => [
      item(valueDate, 40, y, 60),
      item(txnDate, 120, y, 60),
      item(desc, 220, y, 100),
      item(amount, 420, y, 40),
      item(balance, 540, y, 55),
    ];
    const pages: PdfTextPage[] = [
      {
        items: [
          ...header,
          ...row('30/11/2026', '01/12/2026', 'UPI/SWIGGY', '250.00', '9,750.00', 726),
          ...row('01/12/2026', '02/12/2026', 'UPI/UBER RIDE', '180.00', '9,570.00', 710),
        ],
      },
    ];

    const result = await parseStatementFile(
      { name: 'two-dates.pdf', bytes: pdfBytes() },
      TEST_CATEGORIES,
      'INR',
      { extractPdfPages: async () => pages },
    );

    expect(result.expenses.map((e) => e.occurredOn)).toEqual([
      '2026-12-01',
      '2026-12-02',
    ]);
  });

  it('joins wrapped narration lines and accepts comma-free large amounts', async () => {
    const header = [
      item('Date', 40, 750, 30),
      item('Description', 150, 750, 65),
      item('Amount', 380, 750, 40),
      item('Balance', 520, 750, 45),
    ];
    const pages: PdfTextPage[] = [
      {
        items: [
          ...header,
          item('01/12/2026', 40, 726, 60),
          item('UPI/MEGA MART GROCERY', 150, 726, 120),
          item('1234567.89', 400, 726, 60),
          item('20,00,000.00', 540, 726, 70),
          item('AND HOUSEHOLD ITEMS', 150, 718, 105),
        ],
      },
    ];

    const result = await parseStatementFile(
      { name: 'wrapped.pdf', bytes: pdfBytes() },
      TEST_CATEGORIES,
      'INR',
      { extractPdfPages: async () => pages },
    );

    expect(result.expenses).toHaveLength(1);
    expect(result.expenses[0]).toMatchObject({
      amountMinor: 123456789,
      note: 'UPI/MEGA MART GROCERY AND HOUSEHOLD ITEMS',
    });
  });

  it('reports diagnostics when no transaction rows can be extracted', async () => {
    const pages: PdfTextPage[] = [
      {
        items: [
          item('Account Statement', 40, 790, 100),
          item('Please contact your branch for details', 40, 750, 200),
        ],
      },
    ];

    const result = await parseStatementFile(
      { name: 'empty.pdf', bytes: pdfBytes() },
      TEST_CATEGORIES,
      'INR',
      { extractPdfPages: async () => pages },
    );

    expect(result.expenses).toHaveLength(0);
    expect(result.pdfDiagnostics).toMatchObject({
      pageCount: 1,
      headerFound: false,
      rowCandidateCount: 0,
      dateLineCount: 0,
      amountLineCount: 0,
    });
    expect(result.pdfDiagnostics?.reasons.join(' ')).toMatch(
      /No parseable dates/,
    );
  });

  it('maps columns manually when dates and amounts are on separate lines', async () => {
    const header = [
      item('Sr no', 30, 750, 30),
      item('Transaction date', 70, 750, 75),
      item('Value date', 150, 750, 55),
      item('Description', 230, 750, 65),
      item('Cheque number', 340, 750, 75),
      item('Debit', 420, 750, 30),
      item('Credit', 490, 750, 35),
      item('Balance', 560, 750, 40),
    ];
    const pages: PdfTextPage[] = [
      {
        items: [
          ...header,
          // Date/description on one visual line, amounts on the next.
          item('1', 30, 726, 6),
          item('01/12/2026', 70, 726, 60),
          item('01/12/2026', 150, 726, 60),
          item('UPI/SWIGGY ORDER', 230, 726, 110),
          item('450.00', 440, 718, 35),
          item('9,550.00', 575, 718, 55),
          item('2', 30, 700, 6),
          item('02/12/2026', 70, 700, 60),
          item('02/12/2026', 150, 700, 60),
          item('NEFT CR SALARY', 230, 700, 100),
          item('50,000.00', 500, 692, 55),
          item('59,550.00', 575, 692, 55),
        ],
      },
    ];

    const clusters = buildColumnClusters(pages);
    const mapping: PdfColumnMapping = {};
    for (const cluster of clusters) {
      mapping[cluster.id] = cluster.guessedRole;
    }
    expect(Object.values(mapping)).toContain('date');
    expect(Object.values(mapping)).toContain('debit');
    expect(Object.values(mapping)).toContain('balance');

    const rows = buildRowsFromMapping(pages, clusters, mapping);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ debitRaw: '450.00' });
    expect(rows[1]).toMatchObject({ creditRaw: '50,000.00' });

    const statement = statementFromPdfMapping(
      pages,
      clusters,
      mapping,
      TEST_CATEGORIES,
      'INR',
    );
    expect(statement.expenses).toHaveLength(2);
    expect(statement.expenses[0]).toMatchObject({
      amountMinor: 45000,
      type: 'expense',
    });
    expect(statement.expenses[1]).toMatchObject({
      amountMinor: 5000000,
      type: 'income',
    });
  });

  it('matches a saved template by header fingerprint and applies it on import', async () => {
    const header = [
      item('Date', 40, 750, 30),
      item('Description', 150, 750, 65),
      item('Debit', 380, 750, 30),
      item('Credit', 460, 750, 35),
      item('Balance', 540, 750, 40),
    ];
    const pages: PdfTextPage[] = [
      {
        items: [
          ...header,
          item('01/12/2026', 40, 726, 60),
          item('UPI/COFFEE', 150, 726, 80),
          item('350.00', 400, 726, 40),
          item('9,650.00', 560, 726, 55),
        ],
      },
    ];
    const clusters = buildColumnClusters(pages);
    const mapping: PdfColumnMapping = {};
    for (const cluster of clusters) {
      mapping[cluster.id] = cluster.guessedRole;
    }
    const template = {
      id: 'tmpl_test',
      name: 'My Bank Savings',
      fingerprint: columnFingerprint(clusters),
      mapping,
      createdAt: 1,
      updatedAt: 1,
    };
    expect(findMatchingTemplate(clusters, [template])?.name).toBe(
      'My Bank Savings',
    );

    const prep = await preparePdfImport(pdfBytes(), TEST_CATEGORIES, 'INR', {
      extractPdfPages: async () => pages,
      templates: [template],
    });
    expect(prep.template?.name).toBe('My Bank Savings');
    expect(prep.statement.expenses).toHaveLength(1);
    expect(prep.statement.expenses[0].amountMinor).toBe(35000);
  });

  it('scopes saved templates to their account and falls back to globals', () => {
    const clusters = [
      {
        id: 'col-0',
        centerX: 40,
        left: 20,
        right: 60,
        headerLabel: 'Date',
        guessedRole: 'date' as const,
        samples: [],
      },
      {
        id: 'col-1',
        centerX: 150,
        left: 100,
        right: 200,
        headerLabel: 'Description',
        guessedRole: 'description' as const,
        samples: [],
      },
    ];
    const fingerprint = columnFingerprint(clusters);
    const mapping: PdfColumnMapping = {
      'col-0': 'date',
      'col-1': 'description',
    };
    const globalTemplate = {
      id: 'tmpl_global',
      accountId: null,
      name: 'Any account',
      fingerprint,
      mapping,
      createdAt: 1,
      updatedAt: 1,
    };
    const otherAccount = {
      ...globalTemplate,
      id: 'tmpl_other',
      accountId: 'acc_other',
      name: 'Other bank',
    };
    const financeAccount = {
      ...globalTemplate,
      id: 'tmpl_finance',
      accountId: 'acc_finance',
      name: 'Finance bank',
    };

    expect(
      findMatchingTemplate(
        clusters,
        [otherAccount, globalTemplate],
        'acc_finance',
      )?.id,
    ).toBe('tmpl_global');
    expect(
      findMatchingTemplate(
        clusters,
        [otherAccount, globalTemplate, financeAccount],
        'acc_finance',
      )?.id,
    ).toBe('tmpl_finance');
    expect(
      findMatchingTemplate(clusters, [otherAccount], 'acc_finance'),
    ).toBeNull();
  });

  it('keeps mapping roles exclusive and validates required fields', () => {
    const clusters = buildColumnClusters([
      {
        items: [
          item('Date', 40, 750, 30),
          item('Description', 150, 750, 65),
          item('Debit', 380, 750, 30),
          item('Balance', 540, 750, 40),
          item('01/12/2026', 40, 726, 60),
          item('UPI/COFFEE', 150, 726, 80),
          item('350.00', 400, 726, 40),
          item('9,650.00', 560, 726, 55),
        ],
      },
    ]);
    const initial: PdfColumnMapping = {};
    for (const cluster of clusters) {
      initial[cluster.id] = cluster.guessedRole;
    }
    expect(mappingHasDate(initial)).toBe(true);
    expect(mappingHasAmount(initial)).toBe(true);

    const first = clusters[0];
    const second = clusters[1];
    // Reassigning Date to another column clears it from the original.
    const moved = assignExclusiveRole(clusters, initial, second.id, 'date');
    expect(moved[second.id]).toBe('date');
    expect(moved[first.id]).toBe('ignore');

    // Ignore is not exclusive.
    const ignored = assignExclusiveRole(clusters, initial, first.id, 'ignore');
    expect(ignored[first.id]).toBe('ignore');
    expect(ignored[second.id]).toBe(initial[second.id]);

    // Removing the amount role invalidates the mapping.
    const noAmount: PdfColumnMapping = { ...initial };
    for (const key of Object.keys(noAmount)) {
      if (noAmount[key] === 'debit' || noAmount[key] === 'credit') {
        noAmount[key] = 'ignore';
      }
    }
    expect(mappingHasAmount(noAmount)).toBe(false);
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

  it('extracts multi-line Canara ePassbook PDF statements accurately (auto and mapped)', async () => {
    const canaraPages: PdfTextPage[] = [
      {
        items: [
          // Header
          item('Date', 40, 760, 22),
          item('Particulars', 130, 760, 48),
          item('Deposits', 330, 760, 40),
          item('Withdrawals', 410, 760, 52),
          item('Balance', 500, 760, 38),
          // Opening balance row
          item('Opening Balance', 280, 742, 75),
          item('30,910.28', 500, 742, 42),
          // Txn 1: 2 lines above date, date+amount+balance, 3 lines below (including embedded date/time)
          item('UPI/DR/670366628721/LOGAJITH', 130, 725, 130),
          item('H /FDRL/**ITH-', 130, 715, 70),
          item('03-12-2026', 40, 705, 48),
          item('4@OKICICI/UPI//AXI850694776', 130, 705, 135),
          item('2,000.00', 415, 705, 38),
          item('28,910.28', 500, 705, 42),
          item('ED5432CBDE251D5F96F80FF/0', 130, 695, 130),
          item('3/12/2026 21:34:41', 130, 685, 82),
          item('Chq: 670366628721', 130, 675, 80),
          // Txn 2
          item('UPI/DR/670333336300/BASHEE', 130, 655, 130),
          item('03-12-2026', 40, 645, 48),
          item('40.00', 425, 645, 24),
          item('28,870.28', 500, 645, 42),
          item('03/12/2026 22:12:09', 130, 635, 82),
          item('Chq: 670333336300', 130, 625, 80),
          // Txn 3 (Deposit)
          item('05-12-2026', 40, 605, 48),
          item('NEFT/CR/REFUND', 130, 605, 85),
          item('1,500.00', 335, 605, 38),
          item('30,370.28', 500, 605, 42),
        ],
      },
    ];

    const autoResult = await parseStatementFile(
      { name: 'canara_epassbook.pdf', bytes: pdfBytes() },
      TEST_CATEGORIES,
      'INR',
      { extractPdfPages: async () => canaraPages },
    );
    expect(autoResult.expenses).toHaveLength(3);
    expect(autoResult.expenses[0]).toMatchObject({
      occurredOn: '2026-12-03',
      amountMinor: 200000,
      type: 'expense',
    });
    expect(autoResult.expenses[0].note).toContain('LOGAJITH');
    expect(autoResult.expenses[1]).toMatchObject({
      occurredOn: '2026-12-03',
      amountMinor: 4000,
      type: 'expense',
    });
    expect(autoResult.expenses[2]).toMatchObject({
      occurredOn: '2026-12-05',
      amountMinor: 150000,
      type: 'income',
    });
    expect(autoResult.balances).toEqual({
      periodStart: '2026-12-03',
      periodEnd: '2026-12-05',
      openingBalanceMinor: 3091028,
      closingBalanceMinor: 3037028,
    });

    const prep = await preparePdfImport(
      pdfBytes(),
      TEST_CATEGORIES,
      'INR',
      { extractPdfPages: async () => canaraPages },
    );
    const mapped = statementFromPdfMapping(
      prep.pages,
      prep.clusters,
      prep.mapping,
      TEST_CATEGORIES,
      'INR',
    );
    expect(mapped.expenses).toHaveLength(3);
    expect(mapped.expenses[0]).toMatchObject({
      occurredOn: '2026-12-03',
      amountMinor: 200000,
      type: 'expense',
    });
    expect(mapped.expenses[0].note).toContain('LOGAJITH');
    expect(mapped.expenses[0].note).toContain('Chq: 670366628721');
    expect(mapped.expenses[1]).toMatchObject({
      occurredOn: '2026-12-03',
      amountMinor: 4000,
      type: 'expense',
    });
    expect(mapped.expenses[2]).toMatchObject({
      occurredOn: '2026-12-05',
      amountMinor: 150000,
      type: 'income',
    });
    expect(mapped.balances).toEqual(autoResult.balances);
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
