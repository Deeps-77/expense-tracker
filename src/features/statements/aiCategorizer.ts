import type { Category } from '@/db/schema';
import { runLlmChat } from '@/features/llm/client';
import {
  isLlmConfigured,
  type LlmConfig,
} from '@/features/llm/configSchema';
import type { ExtractedExpense } from '@/features/statements/types';

const BATCH_SIZE = 15;
const AI_CATEGORIZE_TIMEOUT_MS = 45_000;

export interface AiCategorizeOptions {
  llmConfig?: LlmConfig | null;
  runChat?: typeof runLlmChat;
}

export interface AiCategorizeResult {
  expenses: ExtractedExpense[];
  updatedCount: number;
  attemptedCount: number;
}

function stripThinkAndFences(raw: string): string {
  let text = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .trim();

  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (fenced) {
    text = fenced[1].trim();
  }
  return text;
}

function tryParseJson(candidate: string): unknown | undefined {
  for (const attempt of [
    candidate,
    candidate.replace(/,\s*([}\]])/g, '$1'),
  ]) {
    try {
      return JSON.parse(attempt);
    } catch {
      // try next
    }
  }
  return undefined;
}

export function buildCategorizationPrompt(
  items: readonly Pick<
    ExtractedExpense,
    'tempId' | 'note' | 'type' | 'amountMinor' | 'currency' | 'categoryName'
  >[],
  categories: readonly Category[],
): string {
  const categoryNames = categories.map((c) => c.name).join(', ');
  const itemLines = items
    .map((item) => {
      const amount = (item.amountMinor / 100).toFixed(2);
      return `- id: "${item.tempId}" | type: ${item.type} | amount: ${amount} ${item.currency} | current: "${item.categoryName}" | description: "${item.note.replace(/"/g, "'")}"`;
    })
    .join('\n');

  return [
    'You are a personal finance transaction categorizer.',
    `Allowed categories (use EXACT spelling): ${categoryNames}`,
    '',
    'How to read bank & UPI narrations:',
    '- In UPI strings like "UPI/DR/<ref>/<PAYEE>/<BANK>/<VPA>/<NOTE>", focus on the PAYEE, VPA/merchant name, and NOTE.',
    '- Ignore bank/IFSC codes (FDRL, YESB, UNBA, SBIN, HDFC, ICIC, OKICICI, OKAXIS), hex transaction IDs, timestamps, and "Chq:" numbers.',
    '- Match merchants, utilities, and clues to the best category:',
    '  • Restaurants, cafes, tea/snacks, bakeries, groceries, Swiggy, Zomato, Zepto, Blinkit -> Food & Drink',
    '  • Metro, bus, train, IRCTC, Uber, Ola, Rapido, fuel/petrol/diesel, tolls, flights -> Transport',
    '  • Electricity (BESCOM/TNEB/etc.), water, gas, mobile recharge, Jio, Airtel, broadband, DTH -> Bills',
    '  • Pharmacy, clinic, hospital, Apollo, MedPlus, diagnostics -> Health',
    '  • Amazon, Flipkart, Myntra, retail stores, electronics, apparel -> Shopping',
    '  • Movies, Netflix, Spotify, games, events -> Fun',
    '  • Rent, maintenance, furniture, hardware -> Home',
    '  • Tuition, courses, books, college/exam fees -> Education',
    '  • For type=income: payroll/employer -> Salary; bank interest/cashback/dividend -> Interest; otherwise Other.',
    '- If the description is only a person’s name with no merchant or purpose clue, choose "Other".',
    '',
    'Output ONLY valid JSON (no markdown, no explanation):',
    '{"assignments":[{"id":"<tempId>","category":"<exact category name>"}]}',
    '',
    'Transactions:',
    itemLines,
  ].join('\n');
}

export function parseAiCategoryAssignments(
  rawText: string,
): Map<string, string> {
  const cleaned = stripThinkAndFences(rawText);
  const direct = tryParseJson(cleaned);
  let items: unknown[] | null = null;

  const extractList = (val: unknown): unknown[] | null => {
    if (Array.isArray(val)) return val;
    if (
      val &&
      typeof val === 'object' &&
      Array.isArray((val as { assignments?: unknown }).assignments)
    ) {
      return (val as { assignments: unknown[] }).assignments;
    }
    return null;
  };

  items = extractList(direct);
  if (!items) {
    const startObj = cleaned.indexOf('{');
    const startArr = cleaned.indexOf('[');
    const start =
      startObj !== -1 && (startArr === -1 || startObj < startArr)
        ? startObj
        : startArr;
    const end =
      start === startObj ? cleaned.lastIndexOf('}') : cleaned.lastIndexOf(']');
    if (start !== -1 && end > start) {
      items = extractList(tryParseJson(cleaned.slice(start, end + 1)));
    }
  }

  const map = new Map<string, string>();
  if (!items) return map;

  for (const entry of items) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const id = typeof record.id === 'string' ? record.id.trim() : '';
    const category =
      typeof record.category === 'string' ? record.category.trim() : '';
    if (id && category) {
      map.set(id, category);
    }
  }
  return map;
}

/**
 * Uses the configured LLM to scan all statement rows and predict the best
 * matching category from `existingCategories`. Never throws on missing/offline
 * LLM: caller receives unchanged rows if AI is unavailable.
 */
export async function categorizeExpensesWithAi(
  expenses: readonly ExtractedExpense[],
  existingCategories: readonly Category[],
  options: AiCategorizeOptions = {},
): Promise<AiCategorizeResult> {
  const targets = expenses;
  if (targets.length === 0 || existingCategories.length === 0) {
    return {
      expenses: [...expenses],
      updatedCount: 0,
      attemptedCount: 0,
    };
  }

  const llmConfig =
    options.llmConfig !== undefined
      ? options.llmConfig
      : await (await import('@/features/llm/config'))
          .loadLlmConfig()
          .catch(() => null);

  if (!llmConfig || !isLlmConfigured(llmConfig)) {
    return {
      expenses: [...expenses],
      updatedCount: 0,
      attemptedCount: 0,
    };
  }

  const byLowerName = new Map<string, Category>();
  for (const cat of existingCategories) {
    byLowerName.set(cat.name.trim().toLowerCase(), cat);
  }

  const chat = options.runChat ?? runLlmChat;
  const resolvedById = new Map<string, Category>();

  for (let i = 0; i < targets.length; i += BATCH_SIZE) {
    const batch = targets.slice(i, i + BATCH_SIZE);
    const reply = await chat(llmConfig, {
      messages: [
        {
          role: 'system',
          content:
            'You are an accurate personal finance categorizer. Classify bank and UPI transactions strictly into the user’s allowed categories and output only valid JSON.',
        },
        {
          role: 'user',
          content: buildCategorizationPrompt(batch, existingCategories),
        },
      ],
      temperature: 0,
      maxTokens: 1024,
      timeoutMs: AI_CATEGORIZE_TIMEOUT_MS,
    });

    const assignments = parseAiCategoryAssignments(reply);
    for (const [tempId, catName] of assignments) {
      const matched = byLowerName.get(catName.toLowerCase());
      if (!matched) continue;
      const lower = matched.name.trim().toLowerCase();
      if (
        matched.id === 'cat_other' ||
        lower === 'other' ||
        lower === 'others'
      ) {
        continue;
      }
      resolvedById.set(tempId, matched);
    }
  }

  if (resolvedById.size === 0) {
    return {
      expenses: [...expenses],
      updatedCount: 0,
      attemptedCount: targets.length,
    };
  }

  let updatedCount = 0;
  const updated = expenses.map((row) => {
    const matched = resolvedById.get(row.tempId);
    if (!matched || matched.id === row.categoryId) return row;
    updatedCount += 1;
    return {
      ...row,
      categoryId: matched.id,
      pendingCategoryKey: null,
      categoryName: matched.name,
      categoryEmoji: matched.emoji,
      categoryColor: matched.color,
      fellBackToOther: false,
    };
  });

  return {
    expenses: updated,
    updatedCount,
    attemptedCount: targets.length,
  };
}
