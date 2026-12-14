import { and, desc, eq, isNull, or } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import { db } from '@/db/client';
import { statementTemplates } from '@/db/schema';
import { getSetting } from '@/features/settings/repository';
import type {
  PdfColumnMapping,
  PdfColumnTemplate,
} from './parsers/pdfColumns';

const LEGACY_TEMPLATES_SETTING_KEY = 'pdf_column_templates_v1';

function isMapping(value: unknown): value is PdfColumnMapping {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseMapping(raw: string): PdfColumnMapping | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return isMapping(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Templates saved before accounts existed lived in the settings key/value
 * table. They stay readable as global templates so an upgrade never loses a
 * mapping the user spent time building.
 */
async function loadLegacyTemplates(): Promise<PdfColumnTemplate[]> {
  try {
    const raw = await getSetting(LEGACY_TEMPLATES_SETTING_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed.flatMap((entry): PdfColumnTemplate[] => {
      if (typeof entry !== 'object' || entry === null) return [];
      const candidate = entry as Partial<PdfColumnTemplate>;
      if (
        typeof candidate.id !== 'string' ||
        typeof candidate.name !== 'string' ||
        typeof candidate.fingerprint !== 'string' ||
        !isMapping(candidate.mapping)
      ) {
        return [];
      }
      return [
        {
          id: candidate.id,
          accountId: null,
          name: candidate.name,
          fingerprint: candidate.fingerprint,
          mapping: candidate.mapping,
          createdAt: candidate.createdAt ?? 0,
          updatedAt: candidate.updatedAt ?? 0,
        },
      ];
    });
  } catch {
    return [];
  }
}

/**
 * Reads saved PDF column templates. With an account id, only that account's
 * templates and global templates are returned; a mapping saved for a different
 * bank is never applied automatically.
 */
export async function loadPdfTemplates(
  accountId?: string | null,
): Promise<PdfColumnTemplate[]> {
  const conditions = [isNull(statementTemplates.deletedAt)];
  if (accountId) {
    conditions.push(
      or(
        eq(statementTemplates.accountId, accountId),
        isNull(statementTemplates.accountId),
      )!,
    );
  }

  const rows = await db
    .select()
    .from(statementTemplates)
    .where(and(...conditions))
    .orderBy(desc(statementTemplates.updatedAt));

  const saved = rows.flatMap((row): PdfColumnTemplate[] => {
    const mapping = parseMapping(row.mapping);
    if (!mapping) return [];
    return [
      {
        id: row.id,
        accountId: row.accountId,
        name: row.name,
        fingerprint: row.fingerprint,
        mapping,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      },
    ];
  });

  const legacy = await loadLegacyTemplates();
  const byId = new Map<string, PdfColumnTemplate>();
  for (const template of [...legacy, ...saved]) {
    const existing = byId.get(template.id);
    if (!existing || template.updatedAt >= existing.updatedAt) {
      byId.set(template.id, template);
    }
  }

  return Array.from(byId.values()).sort(
    (a, b) => b.updatedAt - a.updatedAt,
  );
}

/**
 * Creates or updates a template for the account being imported into. Saving
 * the same layout twice updates the existing row instead of piling up
 * duplicates. Editing a legacy settings template copies it into the database
 * under the same id, which keeps the visible template stable.
 */
export async function upsertPdfTemplate(
  template: Omit<PdfColumnTemplate, 'id' | 'createdAt' | 'updatedAt'> & {
    id?: string;
  },
): Promise<PdfColumnTemplate> {
  const now = Date.now();
  const accountId = template.accountId ?? null;
  const mappingJson = JSON.stringify(template.mapping);

  const [byId] = template.id
    ? await db
        .select()
        .from(statementTemplates)
        .where(eq(statementTemplates.id, template.id))
        .limit(1)
    : [];

  if (byId) {
    await db
      .update(statementTemplates)
      .set({
        accountId,
        name: template.name,
        fingerprint: template.fingerprint,
        mapping: mappingJson,
        updatedAt: now,
      })
      .where(eq(statementTemplates.id, byId.id));

    return {
      id: byId.id,
      accountId,
      name: template.name,
      fingerprint: template.fingerprint,
      mapping: template.mapping,
      createdAt: byId.createdAt,
      updatedAt: now,
    };
  }

  const [sameLayout] = await db
    .select()
    .from(statementTemplates)
    .where(
      and(
        isNull(statementTemplates.deletedAt),
        eq(statementTemplates.fingerprint, template.fingerprint),
        accountId
          ? eq(statementTemplates.accountId, accountId)
          : isNull(statementTemplates.accountId),
      ),
    )
    .limit(1);

  if (sameLayout) {
    await db
      .update(statementTemplates)
      .set({ name: template.name, mapping: mappingJson, updatedAt: now })
      .where(eq(statementTemplates.id, sameLayout.id));

    return {
      id: sameLayout.id,
      accountId,
      name: template.name,
      fingerprint: template.fingerprint,
      mapping: template.mapping,
      createdAt: sameLayout.createdAt,
      updatedAt: now,
    };
  }

  const id = template.id ?? randomUUID();
  await db.insert(statementTemplates).values({
    id,
    accountId,
    name: template.name,
    fingerprint: template.fingerprint,
    mapping: mappingJson,
    createdAt: now,
    updatedAt: now,
  });

  return {
    id,
    accountId,
    name: template.name,
    fingerprint: template.fingerprint,
    mapping: template.mapping,
    createdAt: now,
    updatedAt: now,
  };
}
