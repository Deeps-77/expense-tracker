import { deflate } from 'pako';
import * as XLSX from 'xlsx';

import type { Category } from '@/db/schema';
import { parseStatementDate } from '@/features/statements/normalizer';
import { parseStatementFile } from '@/features/statements/parseStatement';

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
  it('extracts expenses, dates, months, new categories, and Other fallbacks from CSV', () => {
    const csv = [
      'Account Statement,Demo Bank',
      '',
      'Date,Description,Category,Debit,Credit',
      '2026-12-01,Swiggy Order,,245.50,',
      '2026-12-02,Salary Deposit,,0,50000.00',
      '15/11/2026,"Netflix, Monthly",Subscriptions,649.00,',
      '16/11/2026,Random Corner Store,,120.00,',
    ].join('\n');

    const result = parseStatementFile(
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

  it('extracts expenses from Excel (.xlsx) workbooks', () => {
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

    const result = parseStatementFile(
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

  it('extracts expenses from FlateDecode-compressed PDF statements', () => {
    const contentStream = [
      'BT',
      '/F1 10 Tf',
      '(12/12/2026 Starbucks Coffee 350.00 DR) Tj T*',
      '(13/12/2026 Unknown Merchant 180.00 DR) Tj T*',
      '(14/12/2026 Refund 100.00 CR) Tj T*',
      'ET',
    ].join('\n');
    const compressed = deflate(contentStream);

    const header = '%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n';
    const footer = '\nendstream\nendobj\n%%EOF';

    const encoder = new TextEncoder();
    const headerBytes = encoder.encode(header);
    const footerBytes = encoder.encode(footer);
    const pdfBytes = new Uint8Array(
      headerBytes.length + compressed.length + footerBytes.length,
    );
    pdfBytes.set(headerBytes, 0);
    pdfBytes.set(compressed, headerBytes.length);
    pdfBytes.set(footerBytes, headerBytes.length + compressed.length);

    const result = parseStatementFile(
      { name: 'bank.pdf', bytes: pdfBytes },
      TEST_CATEGORIES,
      'INR',
    );

    expect(result.format).toBe('pdf');
    expect(result.months).toEqual(['2026-12']);
    expect(result.expenses).toHaveLength(2);
    expect(result.expenses[0]).toMatchObject({
      occurredOn: '2026-12-12',
      amountMinor: 35000,
      categoryId: 'cat_food',
      fellBackToOther: false,
    });
    expect(result.expenses[1]).toMatchObject({
      occurredOn: '2026-12-13',
      amountMinor: 18000,
      categoryId: 'cat_other',
      fellBackToOther: true,
    });
  });

  it('throws a clear error for scanned PDFs with no text streams', () => {
    const emptyPdf = new TextEncoder().encode('%PDF-1.4\n%%EOF');
    expect(() =>
      parseStatementFile(
        { name: 'scanned.pdf', bytes: emptyPdf },
        TEST_CATEGORIES,
        'USD',
      ),
    ).toThrow(/No selectable text/i);
  });
});
