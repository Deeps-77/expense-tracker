import * as XLSX from 'xlsx/dist/xlsx.full.min.js';

import {
  extractTableData,
  type StatementTableData,
} from '@/features/statements/normalizer';

export function parseExcelStatement(bytes: Uint8Array): StatementTableData {
  const workbook = XLSX.read(bytes, { type: 'array' });

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const table = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, {
      header: 1,
      raw: true,
      defval: '',
    });

    const data = extractTableData(table);
    if (data.rows.length > 0) {
      return data;
    }
  }

  return { hints: {}, rows: [] };
}
