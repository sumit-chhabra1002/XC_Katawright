import { XMLParser } from 'fast-xml-parser';
import XLSX from 'xlsx';
import fs from 'node:fs';
import path from 'node:path';
import type { KatalonTestData } from '../types/index.js';

const xml = new XMLParser({ ignoreAttributes: true, parseTagValue: false, trimValues: true });

/**
 * Export Katalon test-data files to JSON so the generated `TestData.find(id)` resolver has
 * data at runtime. Each `.dat` is an XML descriptor pointing at an Excel sheet
 * (`dataSourceUrl` + `sheetName`); we read that sheet into an array of header-keyed rows.
 *
 * Returns a map of output-relative path -> JSON content (one file per data file id, keyed by
 * the logical name with `/` -> `__`, matching the runtime resolver).
 */
export function exportTestData(
  projectRoot: string,
  testData: KatalonTestData[],
  onProgress?: (m: string) => void,
): Map<string, string> {
  const out = new Map<string, string>();
  const log = onProgress ?? (() => {});
  let exported = 0;

  for (const td of testData) {
    try {
      const descriptor = fs.readFileSync(td.sourcePath, 'utf8');
      const doc = xml.parse(descriptor) as Record<string, any>;
      const e = doc.DataFileEntity ?? {};
      const driver = String(e.driver ?? '');
      const dataSourceUrl = String(e.dataSourceUrl ?? '');
      const sheetName = e.sheetName ? String(e.sheetName) : undefined;
      if (!/Excel/i.test(driver) || !dataSourceUrl) continue;

      const xlsxPath = path.join(projectRoot, ...dataSourceUrl.split('/'));
      if (!fs.existsSync(xlsxPath)) {
        log(`  ! data source missing for ${td.name}: ${dataSourceUrl}`);
        continue;
      }
      const wb = XLSX.readFile(xlsxPath);
      const sheet = sheetName && wb.Sheets[sheetName] ? wb.Sheets[sheetName] : wb.Sheets[wb.SheetNames[0]];
      if (!sheet) continue;
      const rows = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false });

      const key = td.logicalName.replace(/[\\/]/g, '__');
      out.set(`data/${key}.json`, JSON.stringify(rows, null, 2));
      exported++;
    } catch (err) {
      log(`  ! failed exporting data ${td.name}: ${(err as Error).message}`);
    }
  }
  log(`Exported ${exported} test-data file(s) to JSON`);
  return out;
}
