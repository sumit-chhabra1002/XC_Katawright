import type { KatalonObject, PlaywrightLocator, SelectorKind, LocatorCandidate } from '../types/index.js';
import { toCamelCase, pageClassNameFromFolder } from '../util/naming.js';

/**
 * Convert a Katalon Object Repository entry into a structured Playwright locator definition.
 *
 * Design principle: **faithfulness beats cleverness** for first-run success. We preserve the
 * original XPath/CSS verbatim by default (so the converted test behaves exactly as it did in
 * Katalon) and only "upgrade" to a semantic locator (getByRole, id, getByText) when the
 * original selector is simple enough that the upgrade is provably equivalent. Risky selectors
 * are preserved and flagged in `warnings`.
 */
export function convertLocator(obj: KatalonObject): PlaywrightLocator {
  const chosen = pickSelector(obj);
  const isParam = obj.parameters.length > 0;
  const symbol = toCamelCase(obj.name);
  const page = pageClassNameFromFolder(obj.folder);
  const source = obj.logicalName.replace(/^Object Repository\//, '');
  const warnings: string[] = [];

  const value = chosen?.value ?? '';
  const method = (chosen?.method ?? obj.selectorMethod ?? 'XPATH').toUpperCase();

  let defKind: SelectorKind = 'xpath';
  let defValue = value;
  let defRole: string | undefined;

  if (!value) {
    warnings.push('Object has no usable selector value; placeholder emitted (needs manual attention).');
    return base(source, symbol, page, 'css', { defKind: 'css', defValue: 'TODO-empty-selector' }, obj, isParam, warnings, chosen);
  }

  const upgrade = !isParam ? tryUpgrade(method, value) : null;
  if (upgrade) {
    defKind = upgrade.kind;
    defValue = upgrade.value;
    defRole = upgrade.role;
  } else if (method === 'CSS') {
    defKind = 'css';
    defValue = value;
  } else {
    defKind = 'xpath';
    defValue = value;
  }

  warnings.push(...detectFlaky(method, value));

  const candidates = isParam ? [{ kind: defKind, value: defValue, role: defRole }] : buildCandidates(obj, { kind: defKind, value: defValue, role: defRole });
  return base(source, symbol, page, kindToStrategy(defKind), { defKind, defValue, defRole, candidates }, obj, isParam, warnings, chosen);
}

/**
 * Build a ranked list of self-healing candidates (primary first). Fallbacks are derived from
 * the entry's other selectors plus semantic alternatives mined from the XPath (id, role+name,
 * exact text). At runtime the resolver tries them in order via Playwright `.or()`.
 */
function buildCandidates(obj: KatalonObject, primary: LocatorCandidate): LocatorCandidate[] {
  const out: LocatorCandidate[] = [primary];
  const seen = new Set([key(primary)]);
  const add = (c: LocatorCandidate | null) => { if (c && !seen.has(key(c))) { seen.add(key(c)); out.push(c); } };

  for (const sel of obj.selectors) {
    if (!sel.value.trim() || /\$\{/.test(sel.value)) continue;
    const m = sel.method.toUpperCase();
    if (m === 'XPATH') {
      // mine semantic alternatives from the xpath
      add(idFromXpath(sel.value));
      add(roleFromXpath(sel.value));
      add(textFromXpath(sel.value));
      add({ kind: 'xpath', value: sel.value });
    } else if (m === 'CSS') {
      const idCss = sel.value.match(/^#([\w-]+)$/);
      add(idCss ? { kind: 'id', value: idCss[1] } : { kind: 'css', value: sel.value });
    }
  }
  return out.slice(0, 5);
}

function key(c: LocatorCandidate): string { return `${c.kind}|${c.role ?? ''}|${c.value}`; }
function idFromXpath(v: string): LocatorCandidate | null {
  const m = v.match(/@id\s*=\s*'([^']+)'/);
  return m ? { kind: 'id', value: m[1] } : null;
}
function roleFromXpath(v: string): LocatorCandidate | null {
  let m = v.match(/^\/\/(button|a|input)\b.*?normalize-space\(\.?\)\s*=\s*'([^']+)'/);
  if (m) return { kind: 'role', value: m[2], role: m[1] === 'a' ? 'link' : 'button' };
  m = v.match(/^\/\/a\[(?:normalize-space\(\.\)|text\(\))\s*=\s*'([^']+)'\]/);
  if (m) return { kind: 'role', value: m[1], role: 'link' };
  return null;
}
function textFromXpath(v: string): LocatorCandidate | null {
  const m = v.match(/(?:normalize-space\(\.?\)|text\(\))\s*=\s*'([^']+)'/);
  return m ? { kind: 'text', value: m[1] } : null;
}

function base(
  source: string,
  symbol: string,
  page: string,
  strategy: PlaywrightLocator['strategy'],
  def: { defKind: SelectorKind; defValue: string; defRole?: string; candidates?: LocatorCandidate[] },
  obj: KatalonObject,
  isParameterized: boolean,
  warnings: string[],
  chosen: { method: string; value: string } | undefined,
): PlaywrightLocator {
  return {
    source,
    symbol,
    page,
    strategy,
    defKind: def.defKind,
    defValue: def.defValue,
    defRole: def.defRole,
    candidates: def.candidates ?? [{ kind: def.defKind, value: def.defValue, role: def.defRole }],
    parameters: obj.parameters,
    isParameterized,
    warnings,
    originalMethod: chosen?.method ?? obj.selectorMethod,
    originalValue: chosen?.value ?? '',
  };
}

function kindToStrategy(k: SelectorKind): PlaywrightLocator['strategy'] {
  switch (k) {
    case 'role': return 'getByRole';
    case 'text': return 'getByText';
    case 'id': return 'id';
    case 'css': return 'css';
    default: return 'xpath';
  }
}

function pickSelector(obj: KatalonObject) {
  const want = (obj.selectorMethod ?? '').toUpperCase();
  const byMethod = obj.selectors.find((s) => s.method.toUpperCase() === want && s.value.trim());
  if (byMethod) return byMethod;
  return obj.selectors.find((s) => s.value.trim());
}

/** Attempt a provably-equivalent semantic upgrade (single simple predicate only). */
function tryUpgrade(method: string, value: string): { kind: SelectorKind; value: string; role?: string } | null {
  if (method !== 'XPATH') {
    const idCss = value.match(/^#([\w-]+)$/);
    if (idCss) return { kind: 'id', value: idCss[1] };
    return null;
  }
  const v = value.trim();
  if (v.includes('|')) return null; // union xpath — preserve

  let m = v.match(/^\/\/button\[normalize-space\(\.\)\s*=\s*'([^']+)'\]$/);
  if (m) return { kind: 'role', value: m[1], role: 'button' };

  m = v.match(/^\/\/a\[(?:normalize-space\(\.\)|text\(\))\s*=\s*'([^']+)'\]$/);
  if (m) return { kind: 'role', value: m[1], role: 'link' };

  m = v.match(/^\/\/[\w*]+\[@id\s*=\s*'([^']+)'\]$/);
  if (m) return { kind: 'id', value: m[1] };

  m = v.match(/^\/\/(?:span|label|div|h[1-6]|p)\[(?:normalize-space\(\.\)|text\(\))\s*=\s*'([^']+)'\]$/);
  if (m) return { kind: 'text', value: m[1] };

  return null;
}

/** Heuristics that flag locators likely to be flaky in Playwright. */
function detectFlaky(method: string, value: string): string[] {
  const w: string[] = [];
  if (method === 'XPATH') {
    if (/^\/html(\/|$)/i.test(value.trim())) w.push('Absolute XPath from /html is brittle; prefer a semantic locator.');
    if (/\[\d+\]/.test(value)) w.push('Index-based XPath predicate ([n]) is position-sensitive and may be flaky.');
    if (/\b(position\(\)|last\(\))/.test(value)) w.push('XPath uses position()/last(); review for stability.');
    if (value.length > 240) w.push('Very long XPath; consider a data-testid or role-based locator.');
  }
  if (/style\s*=/.test(value)) w.push('Selector matches on inline style; brittle if styling changes.');
  return w;
}

/** Convert all objects, returning locators grouped by page-object class name. */
export function convertAllLocators(objects: KatalonObject[]): {
  byPage: Map<string, PlaywrightLocator[]>;
  all: PlaywrightLocator[];
} {
  const byPage = new Map<string, PlaywrightLocator[]>();
  const all: PlaywrightLocator[] = [];
  for (const obj of objects) {
    if (obj.isApiRequest) continue;
    const loc = convertLocator(obj);
    all.push(loc);
    if (!byPage.has(loc.page)) byPage.set(loc.page, []);
    byPage.get(loc.page)!.push(loc);
  }
  return { byPage, all };
}
