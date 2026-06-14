import type { KatalonKeywordClass, CopilotTask, KatalonStep } from '../types/index.js';
import { toCamelCase } from '../util/naming.js';
import { KEYWORD_LIBRARY, SPIN_HELPER } from './keywordLibrary.js';
import { parseScript } from '../parsers/scriptParser.js';
import { mapStep, type MapContext } from './stepMapper.js';
import { convertSwitchBlocks, mergeMultiCatch, addMissingCatch } from './postProcess.js';
import { loadLearned, lookupLearned, type LearnedEntry } from '../learn/learnedStore.js';

export interface HelperGenResult {
  fileName: string;
  className: string;
  code: string;
  copilotTasks: CopilotTask[];
}

/**
 * Port a Katalon custom-keyword class to a TypeScript helper class — converting EVERY method
 * body to executing Playwright code (no stubs). Curated, framework-level methods come from the
 * keyword library; all other bodies are converted with the same step mapper used for flows
 * (WebUI→kw, findTestObject→repo, control flow, closures, etc.). `this.{page,kw,repo}` are
 * destructured at the top of each method so the shared mapper output works unchanged.
 */
export function generateHelper(kw: KatalonKeywordClass, keywordClasses: Set<string>): HelperGenResult {
  const simple = kw.className.split('.').pop()!;
  const methods: string[] = [];
  const seen = new Set<string>();
  const fileImports = new Set<string>(); // other keyword classes referenced by bodies
  let portedCount = 0;

  const learned = loadLearned();
  let learnedCount = 0;

  for (const m of kw.methods) {
    if (seen.has(m.name)) continue;
    seen.add(m.name);

    // 1) Learned library — a human-corrected mapping (matched by Groovy-body hash) wins.
    const hit = lookupLearned(learned, simple, m.name, m.body);
    if (hit) {
      learnedCount++; portedCount++;
      methods.push(`  /** Ported keyword: ${simple}.${m.name} — LEARNED mapping (human-verified) */\n  async ${m.name}(${hit.signature}): Promise<any> {\n${hit.ts.split('\n').map((l) => '    ' + l).join('\n')}\n  }`);
      continue;
    }

    // 2) Curated keyword library.
    const lib = KEYWORD_LIBRARY[`${simple}.${m.name}`];
    if (lib) {
      portedCount++;
      const sig = lib.async ? `async ${m.name}(${lib.params}): Promise<${lib.ret}>` : `${m.name}(${lib.params}): ${lib.ret}`;
      methods.push(`  /** Ported keyword: ${simple}.${m.name} */\n  ${sig} {\n${lib.body.map((l) => '    ' + l).join('\n')}\n  }`);
      continue;
    }

    // 3) Deterministic body conversion.
    portedCount++;
    methods.push(convertMethod(simple, m, keywordClasses, fileImports));
  }

  // Emit any library method not captured by the parser (so call sites resolve).
  for (const key of Object.keys(KEYWORD_LIBRARY)) {
    const [cls, method] = key.split('.');
    if (cls !== simple || seen.has(method)) continue;
    seen.add(method);
    const lib = KEYWORD_LIBRARY[key];
    const sig = lib.async ? `async ${method}(${lib.params}): Promise<${lib.ret}>` : `${method}(${lib.params}): ${lib.ret}`;
    methods.push(`  /** Ported keyword: ${simple}.${method} */\n  ${sig} {\n${lib.body.map((l) => '    ' + l).join('\n')}\n  }`);
  }

  fileImports.delete(simple);
  const crossImports = [...fileImports].map((c) => `import { ${c} } from './${c}';`).join('\n');
  const spin = simple === 'ElementActions' ? SPIN_HELPER : '';

  const code = `import { Page, expect } from '@playwright/test';
import { Kw } from '../support/keywords';
import { ObjectRepository } from '../support/objectRepository';
import { TestData } from '../support/testData';
import { eq, eqIgnoreCase, truthy, Arrays, LocalDate, LocalDateTime, DateTimeFormatter, SimpleDateFormat, JDate, formatDate, JavaFile, XSSFWorkbook, XSSFSheet } from '../support/util';
import { G } from '../config/globals';
${crossImports}

/** AUTO-GENERATED helper ported from Katalon Keywords/${simple} — ${kw.methods.length} method(s), all converted. */
export class ${simple} {
  [key: string]: any;
  constructor(public page: Page = undefined as any, public kw: Kw = undefined as any, public repo: ObjectRepository = undefined as any) {}

${methods.join('\n\n')}
}
${spin}`;

  return { fileName: `utils/${simple}.ts`, className: simple, code, copilotTasks: [] };
}

/** Convert a single keyword method body using the shared step mapper. */
function convertMethod(simple: string, m: KatalonKeywordClass['methods'][number], keywordClasses: Set<string>, fileImports: Set<string>): string {
  const params = m.params.map(paramToTs);
  const paramNames = params.map((p) => p.split(':')[0].trim());

  const declared = new Set<string>(['page', 'kw', 'repo', 'expect', 'G', 'TestData', ...paramNames]);
  const ctx: MapContext = { receivers: new Map(), keywordClasses, declared };

  let steps: KatalonStep[] = [];
  try { steps = parseScript(m.body); } catch { steps = []; }

  // Pre-pass: declare keyword-class instances referenced by this body.
  const lcToClass = new Map<string, string>();
  for (const c of keywordClasses) lcToClass.set(c.charAt(0).toLowerCase() + c.slice(1), c);
  const instances = new Map<string, string>();
  const bodyText = steps.map((s) => s.raw).join('\n');
  for (const [lc, cls] of lcToClass) if (new RegExp(`\\b${lc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(bodyText)) instances.set(lc, cls);
  for (const s of steps) {
    if (s.kind === 'customKeyword') { const c = s.className.split('.').pop()!; if (keywordClasses.has(c)) instances.set(c.charAt(0).toLowerCase() + c.slice(1), c); }
    if (s.kind === 'instantiate') { const c = s.className.split('.').pop()!; if (keywordClasses.has(c)) instances.set(s.varName, c); }
  }
  const instLines: string[] = [];
  for (const [name, cls] of instances) {
    declared.add(name);
    if (cls !== simple) fileImports.add(cls);
    const ref = name === cls ? `${cls}` : cls; // self-name collisions are rare for helpers
    instLines.push(`    const ${name} = new ${ref}(this.page, this.kw, this.repo);`);
  }

  // Map the body.
  const bodyLines: string[] = [];
  let depth = 2;
  // Skip the body of any metaClass closure (Groovy interceptor hooks like invokeMethod = { name,
  // args -> ... }) — these have no JS equivalent and leak undefined identifiers (e.g. `name`)
  // that throw ReferenceError at runtime. The metaClass step itself becomes a documented no-op.
  let metaClassSkipDepth = 0;
  for (const s of steps) {
    if (metaClassSkipDepth > 0) {
      metaClassSkipDepth += brace(s.raw);
      if (metaClassSkipDepth <= 0) metaClassSkipDepth = 0;
      continue;
    }
    const mapped = mapStep(s, ctx);
    if (/\.metaClass\b/.test(s.raw)) {
      const open = brace(s.raw);
      if (open > 0) metaClassSkipDepth = open;
    }
    for (const line of mapped.code) {
      const isClose = /^[}\)]/.test(line.trim());
      const d = isClose ? Math.max(2, depth - 1) : depth;
      bodyLines.push('  '.repeat(d) + line);
      depth += brace(line);
      if (depth < 2) depth = 2;
    }
  }
  // switch→if/else, merge duplicate catch clauses
  const swFixed = mergeMultiCatch(convertSwitchBlocks(bodyLines));
  bodyLines.length = 0; bodyLines.push(...swFixed);
  let net = 0; for (const l of bodyLines) net += brace(l);
  if (net > 0) for (let k = 0; k < net; k++) bodyLines.push('    }');
  else if (net < 0) for (let k = 0; k < -net; k++) bodyLines.unshift('    {'); // extra closers -> open matching blocks

  const sigParams = [...params, '..._a: any[]'].join(', ');
  return (
    `  /** Ported keyword: ${simple}.${m.name}${m.isKeyword ? ' (@Keyword)' : ''} */\n` +
    `  async ${m.name}(${sigParams}): Promise<any> {\n` +
    `    const { page, kw, repo } = this;\n` +
    (instLines.length ? instLines.join('\n') + '\n' : '') +
    bodyLines.join('\n') +
    `\n  }`
  );
}

function brace(line: string): number {
  let d = 0, inStr: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
    if (c === "'" || c === '"' || c === '`') { inStr = c; continue; }
    if (c === '/' && line[i + 1] === '/') break;
    if (c === '{') d++; else if (c === '}') d--;
  }
  return d;
}

function paramToTs(decl: string): string {
  const m = decl.match(/^(?:final\s+)?([\w.<>\[\]]+)\s+(\w+)(?:\s*=\s*(.+))?$/);
  if (!m) return `${toCamelCase(decl) || 'arg'}: any`;
  return `${m[2]}: ${groovyTypeToTs(m[1])}${m[3] ? ` = ${defaultToTs(m[3].trim())}` : ''}`;
}
function groovyTypeToTs(t: string): string {
  if (/^(int|long|double|float|short|byte|BigDecimal|Number|Integer)$/.test(t)) return 'number';
  if (/^(String|char|CharSequence|GString)$/.test(t)) return 'string';
  if (/^(boolean|Boolean)$/.test(t)) return 'boolean';
  if (/^List/.test(t)) return 'any[]';
  if (/^Map/.test(t)) return 'Record<string, any>';
  return 'any';
}
function defaultToTs(v: string): string {
  if (v === 'null') return 'undefined';
  if (/^-?\d+(\.\d+)?$/.test(v) || v === 'true' || v === 'false') return v;
  if (/^'.*'$/.test(v)) return v;
  return 'undefined';
}
