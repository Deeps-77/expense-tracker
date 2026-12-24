import * as XLSX from 'xlsx/dist/xlsx.full.min.js';

import { extractRowsFromTable } from '@/features/statements/normalizer';
import type { RawStatementRow } from '@/features/statements/types';

export function parseExcelStatement(bytes: Uint8Array): RawStatementRow[] {
  const workbook = XLSX.read(bytes, { type: 'array' });

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const table = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, {
      header: 1,
      raw: true,
      defval: '',
    });

    const rows = extractRowsFromTable(table);
    if (rows.length > 0) {
      return rows;
    }
  }

  return [];
}
