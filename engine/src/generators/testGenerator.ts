import type { KatalonTestCase, CopilotTask } from '../types/index.js';
import { mapStep, type MapContext } from './stepMapper.js';
import { convertSwitchBlocks, mergeMultiCatch, addMissingCatch } from './postProcess.js';
import { transpileExpr } from '../keywords/exprTranspile.js';
import { flowNameFromTestCase } from '../util/naming.js';

export interface FlowGenResult {
  logicalName: string;
  fnName: string;
  filePath: string;
  code: string;
  /** helper class simple-names this flow imports. */
  helperImports: string[];
  /** flow fn names this flow calls. */
  flowImports: { fn: string; logicalName: string }[];
  copilotTasks: CopilotTask[];
  stats: { total: number; converted: number; copilot: number; confidence: { high: number; medium: number; low: number } };
}

/**
 * Convert a Katalon test case into a reusable async flow function. callTestCase chains become
 * plain function calls, so the orchestration structure (Master -> Flow -> Module) is preserved
 * one-to-one. Control-flow braces drive indentation; helper classes and called flows are
 * collected for imports.
 */
export function generateFlow(
  tc: KatalonTestCase,
  keywordClasses: Set<string>,
  receivers: Map<string, string>,
): FlowGenResult {
  const fnName = flowNameFromTestCase(tc.logicalName);
  const folder = tc.folder ? tc.folder + '/' : '';
  const filePath = `flows/${folder}${fnName}.ts`;

  const declared = new Set<string>(['page', 'kw', 'repo', ...tc.variables.map((v) => v.name)]);
  const ctx: MapContext = { receivers, keywordClasses, declared };
  const helperSimple = new Set<string>();
  const calledFlows = new Map<string, string>(); // fn -> logicalName

  // Pre-pass: determine every keyword-class instance this flow needs, so we can declare them
  // ONCE at the top. This covers: instance-call receivers that match a keyword class (e.g.
  // `commonUtils` -> CommonUtils), CustomKeywords.* static calls, and `new X()` instantiations.
  // Declaring up front prevents "used before declaration" and "cannot find name" errors.
  const lcToClass = new Map<string, string>(); // instanceName -> ClassName
  for (const c of keywordClasses) lcToClass.set(c.charAt(0).toLowerCase() + c.slice(1), c);
  const instances = new Map<string, string>(); // varName -> ClassName (to declare at top)
  // Scan ALL step text (not just instanceCall steps) so receivers used inside if/while
  // conditions or expressions (e.g. `if (commonUtils.isElementDisplayed(...))`) are detected.
  const allText = tc.steps.map((s) => s.raw).join('\n');
  for (const [lcName, cls] of lcToClass) {
    if (new RegExp(`\\b${lcName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(allText)) instances.set(lcName, cls);
  }
  for (const step of tc.steps) {
    if (step.kind === 'customKeyword') {
      const simple = step.className.split('.').pop()!;
      if (keywordClasses.has(simple)) instances.set(simple.charAt(0).toLowerCase() + simple.slice(1), simple);
    }
    // Keyword-class instances created via `new X()` are hoisted to the top too; the in-body
    // `new` then becomes a reassignment (mapInstantiate sees the name already declared).
    if (step.kind === 'instantiate') {
      const simple = step.className.split('.').pop()!;
      if (keywordClasses.has(simple)) instances.set(step.varName, simple);
    }
  }
  // Class import aliases: when an instance var name equals its class name (e.g. lowercase
  // class `filldataExcel`), importing the class under that name would shadow the instance
  // (`const filldataExcel = new filldataExcel()` is a TDZ self-reference). Alias such imports.
  const classAlias = new Map<string, string>(); // ClassName -> import alias used in `new`
  for (const [name, cls] of instances) {
    declared.add(name);
    helperSimple.add(cls);
    if (name === cls) classAlias.set(cls, `${cls}$KW`);
  }
  const copilotTasks: CopilotTask[] = []; // retained for type compatibility; always empty now

  const bodyLines: string[] = [];
  let depth = 2; // inside function (1) + standard indent
  let converted = 0;
  let copilot = 0; // count of best-effort/review lines (no longer Copilot stubs)
  const provLabel = tc.logicalName.replace(/^Test Cases\//, '');
  const confCounts = { high: 0, medium: 0, low: 0 };
  // metaClass closures (e.g. WebUI.metaClass.invokeMethod = { String name, args -> ... }) have no
  // JS equivalent. When the metaClass line starts a multi-step closure body, skip those body steps
  // until the closure is closed, so leaked Groovy closure params (like `name`) don't cause
  // ReferenceError at runtime.
  let metaClassSkipDepth = 0;

  for (const step of tc.steps) {
    // Skip the body of any open metaClass closure we're currently inside.
    if (metaClassSkipDepth > 0) {
      metaClassSkipDepth += rawBraceDelta(step.raw);
      if (metaClassSkipDepth <= 0) metaClassSkipDepth = 0;
      continue;
    }

    const mapped = mapStep(step, ctx);

    // After mapping a metaClass step, if its raw text opened a closure (unmatched `{`), skip the
    // closure body steps.  The comment already documents the removed hook; the body is pure Groovy.
    if (/\.metaClass\b/.test(step.raw)) {
      const openBraces = rawBraceDelta(step.raw);
      if (openBraces > 0) metaClassSkipDepth = openBraces;
    }

    // collect helper imports
    for (const n of mapped.needs) if (keywordClasses.has(n)) helperSimple.add(n);
    if (step.kind === 'customKeyword') helperSimple.add(step.className.split('.').pop()!);
    if (step.kind === 'instantiate' && keywordClasses.has(step.className.split('.').pop()!)) helperSimple.add(step.className.split('.').pop()!);
    if (step.kind === 'callTestCase' && step.testCase) {
      const fn = flowNameFromTestCase(step.testCase);
      calledFlows.set(fn, step.testCase.replace(/^Test Cases\//, ''));
    }

    if (mapped.code.length) converted++;
    const conf = mapped.confidence ?? 'high';
    confCounts[conf]++;

    // indentation: dedent closing-brace lines relative to the running depth
    let firstStmt = true;
    for (const line of mapped.code) {
      const trimmed = line.trim();
      const isClose = /^[}\)]/.test(trimmed);
      const d = isClose ? Math.max(1, depth - 1) : depth;
      // source-map provenance + confidence marker on the first real statement of each step
      let out = '  '.repeat(d) + line;
      // Provenance markers go on real action statements only — NOT structural control-flow lines
      // (switch/case/if/for/while/braces), whose exact form later passes depend on.
      const isStructural = step.kind === 'controlFlow' || /^(switch|case |default|if|for|while|do|try|}|{|else)\b/.test(trimmed) || /[{}]\s*$/.test(trimmed);
      if (firstStmt && trimmed && !trimmed.startsWith('//') && !isStructural) {
        out += `  // ⟵ ${provLabel}:${step.line} ·${conf}`;
        firstStmt = false;
      }
      bodyLines.push(out);
      depth += braceDelta(line);
      if (depth < 1) depth = 1;
    }
  }

  // Post-scan the emitted body for any keyword-class instance name (covers instances the source
  // assumed from a shared setup, used only in conditions, etc.) and declare whatever is missing.
  const bodyJoined = bodyLines.join('\n');
  for (const cls of keywordClasses) {
    const lc = cls.charAt(0).toLowerCase() + cls.slice(1);
    // Inline `new Cls(...)` -> ensure the class is imported (don't auto-instance).
    if (new RegExp(`\\bnew\\s+${cls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(bodyJoined)) helperSimple.add(cls);
    if (instances.has(lc) || ctx.declared.has(lc)) continue;
    if (new RegExp(`\\b${lc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(bodyJoined)) {
      instances.set(lc, cls);
      declared.add(lc);
      helperSimple.add(cls);
      if (lc === cls) classAlias.set(cls, `${cls}$KW`);
    }
  }

  // Declare keyword-class instances at the top, using the exact receiver names the body uses.
  const autoInstances: string[] = [];
  for (const [name, cls] of instances) {
    autoInstances.push(`  const ${name} = new ${classAlias.get(cls) ?? cls}(page, kw, repo);`);
  }

  const params = tc.variables.map((v) => `${jsKey(v.name)}: ${guessType(v.defaultValue)}`).join('; ');
  const destructure = tc.variables.length
    ? `  let { ${tc.variables.map((v) => `${v.name} = ${defaultLiteral(v.defaultValue)}`).join(', ')} } = vars as any;`
    : '';

  // switch→if/else, merge duplicate catch clauses (TS allows only one catch per try).
  let body2 = mergeMultiCatch(convertSwitchBlocks(bodyLines));
  bodyLines.length = 0;
  bodyLines.push(...body2);

  // If the source reuses a reserved param name (page/kw/repo) as its own variable (i.e. assigns
  // to it), alias it to `_name` throughout the body so it no longer clashes with the typed param.
  for (const r of ['page', 'kw', 'repo']) {
    const joined = bodyLines.join('\n');
    if (new RegExp(`\\b${r}\\s*=(?!=)`).test(joined)) {
      for (let k = 0; k < bodyLines.length; k++) bodyLines[k] = bodyLines[k].replace(new RegExp(`\\b${r}\\b`, 'g'), `_${r}`);
      bodyLines.unshift(`  var _${r}: any;`);
    }
  }

  // Safety net: guarantee the emitted body is brace-balanced so the file always parses.
  let netBraces = 0;
  for (const line of bodyLines) netBraces += braceDelta(line);
  if (netBraces > 0) {
    for (let k = 0; k < netBraces; k++) bodyLines.push('  '.repeat(Math.max(1, depth - 1 - k)) + '}');
  } else if (netBraces < 0) {
    for (let k = 0; k < -netBraces; k++) bodyLines.unshift('  {'); // extra closers -> open matching blocks
  }

  const importLines = buildImports(filePath, helperSimple, calledFlows, classAlias);

  const code = `${importLines}

/**
 * Flow converted from Katalon test case: ${tc.logicalName}
 * Steps: ${tc.steps.length} | converted: ${converted}
 */
export async function ${fnName}(
  page: Page,
  kw: Kw,
  repo: ObjectRepository,
  vars: { ${params} } | Record<string, any> = {},
): Promise<void> {
${destructure ? destructure + '\n' : ''}${autoInstances.length ? autoInstances.join('\n') + '\n' : ''}
${bodyLines.join('\n')}
}
`;

  return {
    logicalName: tc.logicalName,
    fnName,
    filePath,
    code,
    helperImports: [...helperSimple],
    flowImports: [...calledFlows].map(([fn, logicalName]) => ({ fn, logicalName })),
    copilotTasks,
    stats: { total: tc.steps.length, converted, copilot, confidence: confCounts },
  };
}

function buildImports(filePath: string, helpers: Set<string>, flows: Map<string, string>, classAlias: Map<string, string>): string {
  const depth = filePath.split('/').length - 1; // flows/.../x.ts
  const up = '../'.repeat(depth);
  const lines = [
    `import { Page } from '@playwright/test';`,
    `import { Kw } from '${up}support/keywords';`,
    `import { ObjectRepository } from '${up}support/objectRepository';`,
    `import { G } from '${up}config/globals';`,
    `import { TestData } from '${up}support/testData';`,
    `import { eq, eqIgnoreCase, truthy, Arrays, LocalDate, LocalDateTime, DateTimeFormatter, SimpleDateFormat, JDate, formatDate, JavaFile, XSSFWorkbook, XSSFSheet } from '${up}support/util';`,
  ];
  for (const h of helpers) {
    const alias = classAlias.get(h);
    lines.push(`import { ${alias ? `${h} as ${alias}` : h} } from '${up}utils/${h}';`);
  }
  for (const [fn, logical] of flows) {
    const folder = logical.includes('/') ? logical.slice(0, logical.lastIndexOf('/')) + '/' : '';
    lines.push(`import { ${fn} } from '${up}flows/${folder}${fn}';`);
  }
  return lines.join('\n');
}

/** Net change in block depth contributed by a line's unescaped braces. */
function braceDelta(line: string): number {
  let d = 0;
  let inStr: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
    if (c === "'" || c === '"' || c === '`') { inStr = c; continue; }
    if (c === '/' && line[i + 1] === '/') break;
    if (c === '{') d++;
    else if (c === '}') d--;
  }
  return d;
}

/** Net brace delta of a raw Groovy statement (string-aware), for skipping method bodies. */
function rawBraceDelta(line: string): number {
  let d = 0;
  let inStr: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
    if (c === "'" || c === '"') { inStr = c; continue; }
    if (c === '{') d++;
    else if (c === '}') d--;
  }
  return d;
}

const lcFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const jsKey = (k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k));
function guessType(def: string): string {
  const v = (def ?? '').replace(/^'|'$/g, '');
  if (/^-?\d+$/.test(v)) return 'number';
  return 'any';
}
/** Render a Katalon test-case variable's default value as a valid TS default expression. */
function defaultLiteral(def: string): string {
  const v = (def ?? '').trim();
  if (v === '' || v === "''" || v === '""') return "''";
  if (/^-?\d+(\.\d+)?$/.test(v)) return v;
  if (v === 'true' || v === 'false' || v === 'null') return v;
  if (v === '[:]') return '{}';
  // Groovy list/map literal or already-quoted string -> transpile (keeps inner quotes valid)
  if (v.startsWith('[') || v.startsWith('{') || /^'.*'$/.test(v) || /^".*"$/.test(v)) {
    try { return transpileExpr(v); } catch { return "''"; }
  }
  // bare token / expression -> treat as a string literal
  return JSON.stringify(v.replace(/^['"]|['"]$/g, ''));
}
