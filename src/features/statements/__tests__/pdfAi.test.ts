import type { Category } from '@/db/schema';
import type { LlmConfig } from '@/features/llm';
import { preparePdfImportWithAiFallback } from '@/features/statements/parseStatement';
import {
  buildPdfExtractionPrompt,
  formatPdfPagesForAi,
  parseAiExtractionJson,
} from '@/features/statements/parsers/pdfAi';
import type { PdfTextPage } from '@/features/statements/parsers/pdfLayout';

const TEST_CATEGORIES: Category[] = [
  {
    id: 'cat_food',
    name: 'Food & Drink',
    emoji: '🍔',
    color: '#F97316',
    sortOrder: 0,
    createdAt: 1000,
    updatedAt: 1000,
    deletedAt: null,
  },
  {
    id: 'cat_other',
    name: 'Other',
    emoji: '🏷️',
    color: '#64748B',
    sortOrder: 1,
    createdAt: 1000,
    updatedAt: 1000,
    deletedAt: null,
  },
];

const OLLAMA_CONFIG: LlmConfig = {
  provider: 'ollama',
  baseUrl: 'http://localhost:11434',
  apiKey: '',
  model: 'llama3.2',
};

const SAMPLE_PAGES: PdfTextPage[] = [
  {
    items: [
      { str: 'Date', x: 40, y: 760, width: 22, height: 8 },
      { str: 'Particulars', x: 130, y: 760, width: 48, height: 8 },
      { str: 'Withdrawals', x: 410, y: 760, width: 52, height: 8 },
      { str: 'Balance', x: 500, y: 760, width: 38, height: 8 },
      { str: '03-12-2026', x: 40, y: 720, width: 48, height: 8 },
      { str: 'SWIGGY ORDER', x: 130, y: 720, width: 80, height: 8 },
      { str: '450.00', x: 420, y: 720, width: 30, height: 8 },
      { str: '10,000.00', x: 500, y: 720, width: 42, height: 8 },
    ],
  },
];

describe('pdfAi', () => {
  it('formats PDF pages and builds an extraction prompt', () => {
    const chunks = formatPdfPagesForAi(SAMPLE_PAGES);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toContain('Date | Particulars | Withdrawals | Balance');
    expect(chunks[0]).toContain('03-12-2026 | SWIGGY ORDER | 450.00 | 10,000.00');

    const prompt = buildPdfExtractionPrompt(chunks[0], 'INR');
    expect(prompt).toContain('"transactions"');
    expect(prompt).toContain('INR');
  });

  it('parses fenced and raw JSON responses into standardized RawStatementRow[]', () => {
    const fenced = [
      'Here is the extracted JSON:',
      '```json',
      '{"transactions":[',
      '  {"date":"2026-12-03","description":"Swiggy","debit":450,"credit":null,"type":"debit","currency":"INR"},',
      '  {"date":"2026-12-04","description":"Salary","debit":null,"credit":50000,"type":"credit"},',
      '  {"date":"","description":"Invalid","debit":100}',
      ']}',
      '```',
    ].join('\n');

    const rows = parseAiExtractionJson(fenced);
    expect(rows).toEqual([
      {
        dateRaw: '2026-12-03',
        description: 'Swiggy',
        debitRaw: 450,
        creditRaw: undefined,
        amountRaw: undefined,
        typeRaw: 'debit',
        currencyRaw: 'INR',
      },
      {
        dateRaw: '2026-12-04',
        description: 'Salary',
        debitRaw: undefined,
        creditRaw: 50000,
        amountRaw: undefined,
        typeRaw: 'credit',
        currencyRaw: undefined,
      },
    ]);
  });

  it('uses AI as primary extraction and preserves template mapping as fallback', async () => {
    const runChat = jest.fn().mockResolvedValue(
      JSON.stringify({
        transactions: [
          {
            date: '2026-12-03',
            description: 'Swiggy Lunch',
            debit: 450,
            credit: null,
            type: 'debit',
            currency: 'INR',
          },
          {
            date: '2026-12-05',
            description: 'Refund',
            debit: null,
            credit: 120,
            type: 'credit',
            currency: 'INR',
          },
        ],
      }),
    );

    const prep = await preparePdfImportWithAiFallback(
      new Uint8Array([1, 2, 3]),
      TEST_CATEGORIES,
      'INR',
      {
        extractPdfPages: async () => SAMPLE_PAGES,
        llmConfig: OLLAMA_CONFIG,
        runChat,
      },
    );

    expect(runChat).toHaveBeenCalledTimes(1);
    expect(prep.extractionSource).toBe('ai');
    expect(prep.aiModel).toBe('llama3.2');
    expect(prep.statement.expenses).toHaveLength(2);
    expect(prep.statement.expenses[0]).toMatchObject({
      occurredOn: '2026-12-03',
      amountMinor: 45000,
      type: 'expense',
      categoryId: 'cat_food',
    });
    expect(prep.fallbackStatement.expenses).toHaveLength(1);
    expect(prep.fallbackStatement.expenses[0].amountMinor).toBe(45000);
  });

  it('falls back to template mapping when AI fails', async () => {
    const runChat = jest
      .fn()
      .mockRejectedValue(new Error('Connection refused'));

    const prep = await preparePdfImportWithAiFallback(
      new Uint8Array([1, 2, 3]),
      TEST_CATEGORIES,
      'INR',
      {
        extractPdfPages: async () => SAMPLE_PAGES,
        llmConfig: OLLAMA_CONFIG,
        runChat,
      },
    );

    expect(prep.extractionSource).toBe('template');
    expect(prep.aiStatement).toBeNull();
    expect(prep.aiFallbackReason).toBe('Connection refused');
    expect(prep.statement.expenses).toHaveLength(1);
    expect(prep.statement.expenses[0].amountMinor).toBe(45000);
  });

  it('falls back to template mapping when AI returns invalid JSON', async () => {
    const runChat = jest.fn().mockResolvedValue('Sorry, I cannot parse this.');

    const prep = await preparePdfImportWithAiFallback(
      new Uint8Array([1, 2, 3]),
      TEST_CATEGORIES,
      'INR',
      {
        extractPdfPages: async () => SAMPLE_PAGES,
        llmConfig: OLLAMA_CONFIG,
        runChat,
      },
    );

    expect(prep.extractionSource).toBe('template');
    expect(prep.aiStatement).toBeNull();
    expect(prep.aiFallbackReason).toBeTruthy();
    expect(prep.statement.expenses).toHaveLength(1);
  });

  it('strips <think> blocks, fixes trailing commas, and recovers truncated JSON arrays', () => {
    const withThinkAndTrailingComma = [
      '<think>We need to extract [2] transactions from {Canara}.</think>',
      '{"transactions":[{"date":"2026-12-03","description":"Coffee","debit":150,"type":"debit",},]}',
    ].join('\n');
    expect(parseAiExtractionJson(withThinkAndTrailingComma)).toHaveLength(1);

    const truncated =
      '{"transactions":[{"date":"2026-12-03","description":"Swiggy","debit":450},{"date":"2026-12-04","description":"Cut';
    const recovered = parseAiExtractionJson(truncated);
    expect(recovered).toHaveLength(1);
    expect(recovered[0]).toMatchObject({
      dateRaw: '2026-12-03',
      description: 'Swiggy',
      debitRaw: 450,
    });
  });
});
