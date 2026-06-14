import { XMLParser } from 'fast-xml-parser';
import path from 'node:path';
import type { KatalonProfile, KatalonGlobalVariable } from '../types/index.js';

const xml = new XMLParser({ ignoreAttributes: true, parseTagValue: false, trimValues: true });

function asArray<T>(v: T | T[] | undefined): T[] {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

/**
 * Parse a Katalon profile `.glbl` file into a normalized profile with its GlobalVariables.
 * `valueType` may be absent in the XML (Katalon omits it for expression values like
 * `findTestData(...)` or `[:]`), so we infer EXPRESSION in that case.
 */
export function parseGlblFile(glblPath: string, content: string): KatalonProfile {
  const doc = xml.parse(content) as Record<string, any>;
  const root = doc.GlobalVariableEntities ?? {};
  const name = String(root.name ?? path.basename(glblPath, '.glbl'));
  const isDefault = String(root.defaultProfile ?? 'false') === 'true';

  const variables: KatalonGlobalVariable[] = [];
  for (const ge of asArray(root.GlobalVariableEntity)) {
    const initValue = ge.initValue === undefined || ge.initValue === null ? '' : String(ge.initValue);
    const declaredType = ge.valueType ? String(ge.valueType) : undefined;
    variables.push({
      name: String(ge.name ?? ''),
      description: String(ge.description ?? ''),
      initValue,
      valueType: declaredType ?? inferType(initValue),
      masked: String(ge.protected ?? 'false') === 'true',
    });
  }

  return { name, isDefault, sourcePath: glblPath, variables };
}

function inferType(initValue: string): KatalonGlobalVariable['valueType'] {
  const v = initValue.trim();
  if (v === '' ) return 'STRING';
  if (/^-?\d+(\.\d+)?$/.test(v)) return 'NUMBER';
  if (v === 'true' || v === 'false') return 'BOOLEAN';
  if (v === 'null') return 'NULL';
  if (v.startsWith("'") || v.startsWith('"')) return 'STRING';
  // [:], [], findTestData(...), method calls, etc.
  return 'EXPRESSION';
}
