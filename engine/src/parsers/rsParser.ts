import { XMLParser } from 'fast-xml-parser';
import path from 'node:path';
import type { KatalonObject, KatalonSelector } from '../types/index.js';

const xml = new XMLParser({
  ignoreAttributes: true,
  parseTagValue: false,
  trimValues: true,
});

/** Extract `${param}` placeholder names from a selector value. */
export function extractParameters(value: string): string[] {
  const out = new Set<string>();
  const re = /\$\{([^}]+)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value)) !== null) {
    // a param can be `${labelText}` or an expression; take the leading identifier
    const name = m[1].trim().split(/[^A-Za-z0-9_]/)[0];
    if (name) out.add(name);
  }
  return [...out];
}

/** Normalize fast-xml-parser's "maybe array" into an array. */
function asArray<T>(v: T | T[] | undefined): T[] {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

/**
 * Parse a single Object Repository `.rs` file.
 *
 * @param rsPath   absolute path to the .rs file
 * @param orRoot   absolute path to the `Object Repository` folder (to compute logical name)
 * @param content  file contents
 */
export function parseRsFile(rsPath: string, orRoot: string, content: string): KatalonObject {
  const doc = xml.parse(content) as Record<string, any>;
  const entity = doc.WebElementEntity ?? doc.WebServiceRequestEntity ?? doc.WindowsElementEntity ?? {};
  const isApiRequest = !!doc.WebServiceRequestEntity;

  const rel = path.relative(orRoot, rsPath).split(path.sep).join('/');
  const relNoExt = rel.replace(/\.rs$/i, '');
  const logicalName = 'Object Repository/' + relNoExt;
  const name = relNoExt.split('/').pop() ?? relNoExt;
  const folder = relNoExt.includes('/') ? relNoExt.slice(0, relNoExt.lastIndexOf('/')) : '';

  const selectors: KatalonSelector[] = [];
  for (const entry of asArray(entity.selectorCollection?.entry)) {
    const method = String(entry.key ?? '').trim();
    const value = entry.value === undefined || entry.value === null ? '' : String(entry.value);
    if (method) selectors.push({ method, value });
  }

  const allParams = new Set<string>();
  for (const s of selectors) extractParameters(s.value).forEach((p) => allParams.add(p));

  const obj: KatalonObject = {
    logicalName,
    name,
    folder,
    sourcePath: rsPath,
    description: String(entity.description ?? ''),
    guid: String(entity.elementGuidId ?? entity.webElementGuidId ?? ''),
    selectorMethod: String(entity.selectorMethod ?? 'XPATH'),
    selectors,
    parameters: [...allParams],
    isApiRequest,
  };

  if (isApiRequest) {
    obj.api = {
      method: entity.restRequestMethod ? String(entity.restRequestMethod) : undefined,
      url: entity.restUrl ? String(entity.restUrl) : undefined,
      body: entity.httpBody ? String(entity.httpBody) : undefined,
    };
  }

  return obj;
}
