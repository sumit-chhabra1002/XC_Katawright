import { XMLParser } from 'fast-xml-parser';
import path from 'node:path';
import type { KatalonTestVariable } from '../types/index.js';

const xml = new XMLParser({ ignoreAttributes: true, parseTagValue: false, trimValues: true });

function asArray<T>(v: T | T[] | undefined): T[] {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

export interface ParsedTc {
  name: string;
  description: string;
  tags: string[];
  variables: KatalonTestVariable[];
}

/**
 * Parse a `.tc` test-case metadata file. The actual logic lives in the matching
 * `Scripts/**.groovy`; this only yields name, description, tags and declared variables
 * (used to type the generated flow function's parameters).
 */
export function parseTcFile(tcPath: string, content: string): ParsedTc {
  const doc = xml.parse(content) as Record<string, any>;
  const e = doc.TestCaseEntity ?? {};
  const tagRaw = String(e.tag ?? '').trim();
  const variables: KatalonTestVariable[] = asArray(e.variable).map((v: any) => ({
    id: String(v.id ?? ''),
    name: String(v.name ?? ''),
    defaultValue: v.defaultValue === undefined || v.defaultValue === null ? '' : String(v.defaultValue),
    masked: String(v.masked ?? 'false') === 'true',
  }));

  return {
    name: String(e.name ?? path.basename(tcPath, '.tc')),
    description: String(e.description ?? ''),
    tags: tagRaw ? tagRaw.split(',').map((t) => t.trim()).filter(Boolean) : [],
    variables,
  };
}
