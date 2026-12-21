import { runLlmChat } from '@/features/llm/client';
import type { LlmConfig } from '@/features/llm/configSchema';
import {
  pageTextLines,
  type PdfTextPage,
} from '@/features/statements/parsers/pdfLayout';
import type { RawStatementRow } from '@/features/statements/types';
import type { CurrencyCode } from '@/lib/constants';

const MAX_CHUNK_CHARS = 3500;
const AI_EXTRACTION_TIMEOUT_MS = 60_000;

export interface AiPdfExtractionOptions {
  runChat?: typeof runLlmChat;
}

/**
 * Formats positioned PDF pages into line-by-line text chunks suitable for an
 * LLM prompt while keeping multi-page statements within local model limits.
 */
export function formatPdfPagesForAi(pages: readonly PdfTextPage[]): string[] {
  const pageTexts = pages
    .map((page, idx) => {
      const lines = pageTextLines(page)
        .map((line) => line.cells.map((c) => c.text.trim()).filter(Boolean).join(' | '))
        .filter(Boolean);
      if (lines.length === 0) return '';
      return `--- Page ${idx + 1} ---\n${lines.join('\n')}`;
    })
    .filter(Boolean);

  if (pageTexts.length === 0) {
    return [];
  }

  const chunks: string[] = [];
  let current = '';
  for (const pageText of pageTexts) {
    if (current && current.length + pageText.length + 2 > MAX_CHUNK_CHARS) {
      chunks.push(current);
      current = pageText;
    } else {
      current = current ? `${current}\n\n${pageText}` : pageText;
    }
  }
  if (current) {
    chunks.push(current);
  }
  return chunks;
}

export function buildPdfExtractionPrompt(
  statementText: string,
  defaultCurrency: CurrencyCode,
): string {
  return [
    'Extract every bank/card transaction from the statement text below.',
    'Return ONLY valid JSON matching this exact shape (no markdown, no explanation):',
    '{"transactions":[{"date":"YYYY-MM-DD","description":"merchant or narration","debit":123.45,"credit":null,"type":"debit","currency":"INR"}]}',
    '',
    'Rules:',
    '- Skip headers, page numbers, Opening Balance, Closing Balance, Brought Forward, Carried Forward, and summary totals.',
    '- Keep the original date if unsure, or format as YYYY-MM-DD.',
    '- For withdrawals/money out: set "debit" to the positive number, "credit" to null, "type" to "debit".',
    '- For deposits/money in: set "credit" to the positive number, "debit" to null, "type" to "credit".',
    '- NEVER put the running Balance column into "debit" or "credit".',
    `- Use "${defaultCurrency}" for "currency" unless the statement specifies another 3-letter code.`,
    '',
    'Statement text:',
    statementText,
  ].join('\n');
}

function stripThinkingAndFences(raw: string): string {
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

function fixTrailingCommas(jsonText: string): string {
  return jsonText.replace(/,\s*([}\]])/g, '$1');
}

function tryParseJson(candidate: string): unknown | undefined {
  for (const attempt of [candidate, fixTrailingCommas(candidate)]) {
    try {
      return JSON.parse(attempt);
    } catch {
      // try next
    }
  }
  return undefined;
}

/**
 * Extracts complete `{...}` objects from a truncated `"transactions": [...]`
 * response when a small local model hits its token limit mid-output.
 */
function extractCompleteObjectsFromTruncated(text: string): unknown[] {
  const results: unknown[] = [];
  let inString = false;
  let escaped = false;
  let depth = 0;
  let objStart = -1;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) {
        objStart = i;
      }
      depth += 1;
    } else if (ch === '}') {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && objStart !== -1) {
          const parsed = tryParseJson(text.slice(objStart, i + 1));
          if (parsed && typeof parsed === 'object') {
            if (Array.isArray((parsed as { transactions?: unknown }).transactions)) {
              results.push(
                ...(parsed as { transactions: unknown[] }).transactions,
              );
            } else {
              results.push(parsed);
            }
          }
          objStart = -1;
        }
      }
    }
  }

  return results;
}

function parseAiPayload(rawText: string): unknown[] {
  const cleaned = stripThinkingAndFences(rawText);
  const direct = tryParseJson(cleaned);
  if (direct !== undefined) {
    if (Array.isArray(direct)) return direct;
    if (
      direct &&
      typeof direct === 'object' &&
      Array.isArray((direct as { transactions?: unknown }).transactions)
    ) {
      return (direct as { transactions: unknown[] }).transactions;
    }
  }

  const firstObj = cleaned.indexOf('{');
  const firstArr = cleaned.indexOf('[');
  const start =
    firstObj !== -1 && (firstArr === -1 || firstObj < firstArr)
      ? firstObj
      : firstArr;

  if (start === -1) {
    throw new Error('Model did not return JSON.');
  }

  const end =
    start === firstObj ? cleaned.lastIndexOf('}') : cleaned.lastIndexOf(']');
  if (end > start) {
    const sliced = tryParseJson(cleaned.slice(start, end + 1));
    if (sliced !== undefined) {
      if (Array.isArray(sliced)) return sliced;
      if (
        sliced &&
        typeof sliced === 'object' &&
        Array.isArray((sliced as { transactions?: unknown }).transactions)
      ) {
        return (sliced as { transactions: unknown[] }).transactions;
      }
    }
  }

  // Fallback for truncated JSON output: recover any complete transaction objects.
  const arrayKeyIdx = cleaned.indexOf('"transactions"');
  const searchFrom =
    arrayKeyIdx !== -1
      ? Math.max(start, cleaned.indexOf('[', arrayKeyIdx))
      : start;
  const recovered = extractCompleteObjectsFromTruncated(
    cleaned.slice(searchFrom),
  );
  if (recovered.length > 0) {
    return recovered;
  }

  throw new Error('Model returned invalid JSON.');
}

function toAmountField(value: unknown): string | number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value !== 0) {
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed && trimmed.toLowerCase() !== 'null') {
      return trimmed;
    }
  }
  return undefined;
}

/**
 * Parses an LLM JSON response into standardized `RawStatementRow[]` that can
 * be passed directly to `normalizeStatementRows`.
 */
export function parseAiExtractionJson(rawText: string): RawStatementRow[] {
  const items = parseAiPayload(rawText);

  const rows: RawStatementRow[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const dateRaw =
      typeof record.date === 'string' || typeof record.date === 'number'
        ? String(record.date).trim()
        : '';
    if (!dateRaw) continue;

    const debitRaw = toAmountField(record.debit);
    const creditRaw = toAmountField(record.credit);
    const amountRaw = toAmountField(record.amount);
    if (debitRaw == null && creditRaw == null && amountRaw == null) {
      continue;
    }

    const description =
      typeof record.description === 'string' && record.description.trim()
        ? record.description.trim()
        : 'PDF statement item';
    const typeRaw =
      typeof record.type === 'string' && record.type.trim()
        ? record.type.trim()
        : undefined;
    const currencyRaw =
      typeof record.currency === 'string' && record.currency.trim()
        ? record.currency.trim()
        : undefined;

    rows.push({
      dateRaw,
      description,
      debitRaw,
      creditRaw,
      amountRaw,
      typeRaw,
      currencyRaw,
    });
  }

  return rows;
}

export async function extractPdfRowsWithAi(
  pages: readonly PdfTextPage[],
  config: LlmConfig,
  defaultCurrency: CurrencyCode,
  options: AiPdfExtractionOptions = {},
): Promise<RawStatementRow[]> {
  const chunks = formatPdfPagesForAi(pages);
  if (chunks.length === 0) {
    return [];
  }

  const chat = options.runChat ?? runLlmChat;
  const allRows: RawStatementRow[] = [];

  for (const chunk of chunks) {
    const reply = await chat(config, {
      messages: [
        {
          role: 'system',
          content:
            'You are a precise financial statement parser. Output only valid JSON.',
        },
        {
          role: 'user',
          content: buildPdfExtractionPrompt(chunk, defaultCurrency),
        },
      ],
      temperature: 0,
      maxTokens: 4096,
      timeoutMs: AI_EXTRACTION_TIMEOUT_MS,
    });

    const rows = parseAiExtractionJson(reply);
    allRows.push(...rows);
  }

  return allRows;
}
