import type { Category } from '@/db/schema';
import type { LlmConfig } from '@/features/llm/configSchema';
import {
  buildCategorizationPrompt,
  categorizeExpensesWithAi,
  parseAiCategoryAssignments,
} from '@/features/statements/aiCategorizer';
import type { ExtractedExpense } from '@/features/statements/types';

const CATEGORIES: Category[] = [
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
    id: 'cat_bills',
    name: 'Bills',
    emoji: '🧾',
    color: '#8B5CF6',
    sortOrder: 1,
    createdAt: 1000,
    updatedAt: 1000,
    deletedAt: null,
  },
  {
    id: 'cat_other',
    name: 'Other',
    emoji: '🏷️',
    color: '#64748B',
    sortOrder: 2,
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

function makeExpense(
  tempId: string,
  note: string,
  fellBackToOther: boolean,
  categoryId = fellBackToOther ? 'cat_other' : 'cat_food',
  categoryName = fellBackToOther ? 'Other' : 'Food & Drink',
): ExtractedExpense {
  return {
    tempId,
    type: 'expense',
    occurredOn: '2026-12-03',
    monthKey: '2026-12',
    amountMinor: 10_000,
    currency: 'INR',
    note,
    rawCategory: null,
    categoryId,
    pendingCategoryKey: null,
    categoryName,
    categoryEmoji: fellBackToOther ? '🏷️' : '🍔',
    categoryColor: fellBackToOther ? '#64748B' : '#F97316',
    fellBackToOther,
    selected: true,
  };
}

describe('aiCategorizer', () => {
  it('builds prompt with allowed categories and parses assignments with <think> tags', () => {
    const prompt = buildCategorizationPrompt(
      [
        {
          tempId: 'row_1',
          note: 'BESCOM BILL',
          type: 'expense',
          amountMinor: 125_000,
          currency: 'INR',
          categoryName: 'Other',
        },
      ],
      CATEGORIES,
    );
    expect(prompt).toContain('Food & Drink, Bills, Other');
    expect(prompt).toContain('BESCOM BILL');
    expect(prompt).toContain('1250.00 INR');

    const raw = [
      '<think>BESCOM is electricity bill.</think>',
      '```json',
      '{"assignments":[{"id":"row_1","category":"Bills",},]}',
      '```',
    ].join('\n');
    const parsed = parseAiCategoryAssignments(raw);
    expect(parsed.get('row_1')).toBe('Bills');
  });

  it('scans all rows and updates categories predicted by AI', async () => {
    const expenses = [
      makeExpense('row_0', 'Swiggy Instamart', false),
      makeExpense('row_1', 'UPI/DR/BESCOM ELECTRICITY', true),
      makeExpense('row_2', 'UPI/DR/LOGAJITH', true),
    ];

    const runChat = jest.fn().mockResolvedValue(
      JSON.stringify({
        assignments: [
          { id: 'row_0', category: 'Food & Drink' },
          { id: 'row_1', category: 'bills' },
          { id: 'row_2', category: 'Other' },
        ],
      }),
    );

    const result = await categorizeExpensesWithAi(expenses, CATEGORIES, {
      llmConfig: OLLAMA_CONFIG,
      runChat,
    });

    expect(runChat).toHaveBeenCalledTimes(1);
    expect(result.updatedCount).toBe(1);
    expect(result.attemptedCount).toBe(3);
    expect(result.expenses[0].categoryId).toBe('cat_food');
    expect(result.expenses[1]).toMatchObject({
      categoryId: 'cat_bills',
      categoryName: 'Bills',
      fellBackToOther: false,
    });
    expect(result.expenses[2]).toMatchObject({
      categoryId: 'cat_other',
      categoryName: 'Other',
      fellBackToOther: true,
    });
  });

  it('can override a deterministic category when AI predicts a different one', async () => {
    const expenses = [
      makeExpense('row_0', 'UBER TRIP ELECTRICITY REIMB', false),
    ];

    const runChat = jest.fn().mockResolvedValue(
      JSON.stringify({
        assignments: [{ id: 'row_0', category: 'Bills' }],
      }),
    );

    const result = await categorizeExpensesWithAi(expenses, CATEGORIES, {
      llmConfig: OLLAMA_CONFIG,
      runChat,
    });

    expect(result.updatedCount).toBe(1);
    expect(result.expenses[0]).toMatchObject({
      categoryId: 'cat_bills',
      categoryName: 'Bills',
      fellBackToOther: false,
    });
  });

  it('returns unchanged rows when LLM is not configured', async () => {
    const expenses = [makeExpense('row_1', 'BESCOM', true)];
    const result = await categorizeExpensesWithAi(expenses, CATEGORIES, {
      llmConfig: { ...OLLAMA_CONFIG, baseUrl: '', model: '' },
    });
    expect(result.updatedCount).toBe(0);
    expect(result.expenses).toEqual(expenses);
  });
});
