import type { Category } from '@/db/schema';
import {
  isLlmConfigured,
  type LlmConfig,
} from '@/features/llm/configSchema';
import { normalizeStatementRows } from '@/features/statements/normalizer';
import { parseCsvStatement } from '@/features/statements/parsers/csv';
import { parseExcelStatement } from '@/features/statements/parsers/excel';
import { parsePdfPages } from '@/features/statements/parsers/pdf';
import {
  extractPdfRowsWithAi,
  type AiPdfExtractionOptions,
} from '@/features/statements/parsers/pdfAi';
import {
  buildColumnClusters,
  buildRowsFromMapping,
  columnFingerprint,
  findMatchingTemplate,
  type PdfColumnCluster,
  type PdfColumnMapping,
  type PdfColumnTemplate,
} from '@/features/statements/parsers/pdfColumns';
import {
  extractPdfStatementHints,
  type PdfTextPage,
} from '@/features/statements/parsers/pdfLayout';
import type {
  ParsedStatement,
  StatementFormat,
} from '@/features/statements/types';
import type { CurrencyCode } from '@/lib/constants';

export interface StatementFileInput {
  name: string;
  mimeType?: string | null;
  textContent?: string;
  bytes?: Uint8Array;
}

export interface ParseStatementOptions {
  /** Injection point for tests; production loads unpdf lazily. */
  extractPdfPages?: (bytes: Uint8Array) => Promise<readonly PdfTextPage[]>;
}

async function extractPdfPagesWithUnpdf(
  bytes: Uint8Array,
): Promise<readonly PdfTextPage[]> {
  const { extractPdfPages } = await import(
    '@/features/statements/parsers/pdfExtractor'
  );
  return extractPdfPages(bytes);
}

export function detectStatementFormat(
  name: string,
  mimeType?: string | null,
): StatementFormat | null {
  const lowerName = name.toLowerCase();
  const lowerMime = mimeType?.toLowerCase() ?? '';

  if (lowerName.endsWith('.csv') || lowerMime.includes('csv')) {
    return 'csv';
  }
  if (
    lowerName.endsWith('.xlsx') ||
    lowerName.endsWith('.xls') ||
    lowerMime.includes('spreadsheet') ||
    lowerMime.includes('excel')
  ) {
    return 'excel';
  }
  if (lowerName.endsWith('.pdf') || lowerMime.includes('pdf')) {
    return 'pdf';
  }
  return null;
}

export async function parseStatementFile(
  input: StatementFileInput,
  existingCategories: readonly Category[],
  defaultCurrency: CurrencyCode,
  options: ParseStatementOptions = {},
): Promise<ParsedStatement> {
  const format = detectStatementFormat(input.name, input.mimeType);
  if (!format) {
    throw new Error(
      'Unsupported file format. Please upload a PDF, Excel (.xlsx/.xls), or CSV statement.',
    );
  }

  if (format === 'csv') {
    const text = input.textContent ?? '';
    const { rows, hints } = parseCsvStatement(text);
    return normalizeStatementRows(
      rows,
      'csv',
      existingCategories,
      defaultCurrency,
      hints,
    );
  }

  if (!input.bytes || input.bytes.length === 0) {
    throw new Error('The selected file is empty or could not be read.');
  }

  if (format === 'excel') {
    const { rows, hints } = parseExcelStatement(input.bytes);
    return normalizeStatementRows(
      rows,
      'excel',
      existingCategories,
      defaultCurrency,
      hints,
    );
  }

  let pages: readonly PdfTextPage[];
  try {
    pages = await (options.extractPdfPages ?? extractPdfPagesWithUnpdf)(
      input.bytes,
    );
  } catch {
    throw new Error(
      'This PDF could not be read. It may be password-protected or damaged. Try exporting a CSV or Excel statement instead.',
    );
  }

  const { rows, extractedLineCount, diagnostics, hints } = parsePdfPages(pages);
  if (extractedLineCount === 0) {
    throw new Error(
      'No selectable text was found in this PDF. Scanned image PDFs cannot be parsed offline—try exporting a CSV or Excel statement instead.',
    );
  }

  return {
    ...normalizeStatementRows(
      rows,
      'pdf',
      existingCategories,
      defaultCurrency,
      hints,
    ),
    pdfDiagnostics: diagnostics,
  };
}

export interface PdfImportPreparation {
  pages: PdfTextPage[];
  clusters: PdfColumnCluster[];
  mapping: PdfColumnMapping;
  template: PdfColumnTemplate | null;
  statement: ParsedStatement;
}

export function mappingFromTemplate(
  clusters: readonly PdfColumnCluster[],
  template: PdfColumnTemplate,
): PdfColumnMapping {
  const mapping: PdfColumnMapping = {};
  clusters.forEach((cluster, index) => {
    const byId = template.mapping[cluster.id];
    const byIndex = template.mapping[`col-${index}`];
    mapping[cluster.id] = byId ?? byIndex ?? cluster.guessedRole;
  });
  return mapping;
}

export function statementFromPdfMapping(
  pages: readonly PdfTextPage[],
  clusters: readonly PdfColumnCluster[],
  mapping: PdfColumnMapping,
  existingCategories: readonly Category[],
  defaultCurrency: CurrencyCode,
  diagnostics?: ParsedStatement['pdfDiagnostics'],
): ParsedStatement {
  const rows = buildRowsFromMapping(pages, clusters, mapping);
  const hints = extractPdfStatementHints(pages);
  return {
    ...normalizeStatementRows(
      rows,
      'pdf',
      existingCategories,
      defaultCurrency,
      hints,
    ),
    pdfDiagnostics: diagnostics,
  };
}

export async function preparePdfImport(
  bytes: Uint8Array,
  existingCategories: readonly Category[],
  defaultCurrency: CurrencyCode,
  options: ParseStatementOptions & {
    templates?: readonly PdfColumnTemplate[];
  } = {},
): Promise<PdfImportPreparation> {
  let pages: readonly PdfTextPage[];
  try {
    pages = await (options.extractPdfPages ?? extractPdfPagesWithUnpdf)(bytes);
  } catch {
    throw new Error(
      'This PDF could not be read. It may be password-protected or damaged. Try exporting a CSV or Excel statement instead.',
    );
  }

  const clusters = buildColumnClusters(pages);
  const { rows, extractedLineCount, diagnostics, hints } = parsePdfPages(pages);
  if (extractedLineCount === 0) {
    throw new Error(
      'No selectable text was found in this PDF. Scanned image PDFs cannot be parsed offline—try exporting a CSV or Excel statement instead.',
    );
  }

  const autoStatement: ParsedStatement = {
    ...normalizeStatementRows(
      rows,
      'pdf',
      existingCategories,
      defaultCurrency,
      hints,
    ),
    pdfDiagnostics: diagnostics,
  };

  const template = findMatchingTemplate(clusters, options.templates ?? []);
  if (!template) {
    const mapping: PdfColumnMapping = {};
    for (const cluster of clusters) {
      mapping[cluster.id] = cluster.guessedRole;
    }
    return { clusters, mapping, pages: [...pages], statement: autoStatement, template: null };
  }

  const mapping = mappingFromTemplate(clusters, template);
  const mappedStatement = statementFromPdfMapping(
    pages,
    clusters,
    mapping,
    existingCategories,
    defaultCurrency,
    diagnostics,
  );
  return {
    clusters,
    mapping,
    pages: [...pages],
    statement: mappedStatement.expenses.length > 0 ? mappedStatement : autoStatement,
    template: mappedStatement.expenses.length > 0 ? template : null,
  };
}

export interface PdfAiImportPreparation extends PdfImportPreparation {
  extractionSource: 'ai' | 'template';
  aiStatement: ParsedStatement | null;
  fallbackStatement: ParsedStatement;
  aiModel: string | null;
  aiFallbackReason: string | null;
}

/**
 * Primary PDF import path: tries the configured LLM (Ollama / OpenAI-compatible)
 * to extract standardized rows and runs them through `normalizeStatementRows`.
 * Falls back automatically to template/column mapping if AI is unconfigured,
 * fails, or yields no transactions, while also keeping `fallbackStatement`
 * ready in case the user chooses to switch manually.
 */
export async function preparePdfImportWithAiFallback(
  bytes: Uint8Array,
  existingCategories: readonly Category[],
  defaultCurrency: CurrencyCode,
  options: ParseStatementOptions &
    AiPdfExtractionOptions & {
      templates?: readonly PdfColumnTemplate[];
      llmConfig?: LlmConfig;
    } = {},
): Promise<PdfAiImportPreparation> {
  const prep = await preparePdfImport(
    bytes,
    existingCategories,
    defaultCurrency,
    options,
  );

  const llmConfig =
    options.llmConfig ??
    (await (await import('@/features/llm/config'))
      .loadLlmConfig()
      .catch(() => null));
  if (!llmConfig || !isLlmConfigured(llmConfig)) {
    return {
      ...prep,
      extractionSource: 'template',
      aiStatement: null,
      fallbackStatement: prep.statement,
      aiModel: null,
      aiFallbackReason: null,
    };
  }

  try {
    const aiRows = await extractPdfRowsWithAi(
      prep.pages,
      llmConfig,
      defaultCurrency,
      { runChat: options.runChat },
    );
    const aiNormalized = normalizeStatementRows(
      aiRows,
      'pdf',
      existingCategories,
      defaultCurrency,
      extractPdfStatementHints(prep.pages),
    );
    if (aiNormalized.expenses.length === 0) {
      return {
        ...prep,
        extractionSource: 'template',
        aiStatement: null,
        fallbackStatement: prep.statement,
        aiModel: llmConfig.model,
        aiFallbackReason: 'AI returned no valid transactions',
      };
    }

    const aiStatement: ParsedStatement = {
      ...aiNormalized,
      ...(aiNormalized.balances == null && prep.statement.balances != null
        ? { balances: prep.statement.balances }
        : {}),
      pdfDiagnostics: prep.statement.pdfDiagnostics,
    };

    return {
      ...prep,
      statement: aiStatement,
      extractionSource: 'ai',
      aiStatement,
      fallbackStatement: prep.statement,
      aiModel: llmConfig.model,
      aiFallbackReason: null,
    };
  } catch (reason: unknown) {
    return {
      ...prep,
      extractionSource: 'template',
      aiStatement: null,
      fallbackStatement: prep.statement,
      aiModel: llmConfig.model,
      aiFallbackReason:
        reason instanceof Error ? reason.message : 'AI extraction failed',
    };
  }
}

export { columnFingerprint };
