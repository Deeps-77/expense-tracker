import { getSetting, setSetting } from '@/features/settings/repository';
import type { PdfColumnTemplate } from './parsers/pdfColumns';

export const PDF_TEMPLATES_SETTING_KEY = 'pdf_column_templates_v1';
const MAX_TEMPLATES = 20;

export async function loadPdfTemplates(): Promise<PdfColumnTemplate[]> {
  try {
    const raw = await getSetting(PDF_TEMPLATES_SETTING_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is PdfColumnTemplate =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof (entry as PdfColumnTemplate).id === 'string' &&
        typeof (entry as PdfColumnTemplate).name === 'string' &&
        typeof (entry as PdfColumnTemplate).fingerprint === 'string' &&
        typeof (entry as PdfColumnTemplate).mapping === 'object',
    );
  } catch {
    return [];
  }
}

export async function savePdfTemplates(
  templates: readonly PdfColumnTemplate[],
): Promise<void> {
  await setSetting(
    PDF_TEMPLATES_SETTING_KEY,
    JSON.stringify(templates.slice(0, MAX_TEMPLATES)),
  );
}

export async function upsertPdfTemplate(
  template: Omit<PdfColumnTemplate, 'id' | 'createdAt' | 'updatedAt'> & {
    id?: string;
  },
): Promise<PdfColumnTemplate> {
  const templates = await loadPdfTemplates();
  const now = Date.now();
  const existing = template.id
    ? templates.find((entry) => entry.id === template.id)
    : undefined;
  const saved: PdfColumnTemplate = {
    id: existing?.id ?? `tmpl_${now}_${Math.random().toString(36).slice(2, 8)}`,
    name: template.name,
    fingerprint: template.fingerprint,
    mapping: template.mapping,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  const next = existing
    ? templates.map((entry) => (entry.id === saved.id ? saved : entry))
    : [saved, ...templates];
  await savePdfTemplates(next);
  return saved;
}
