import type { KatalonStep, MappedStep } from '../types/index.js';
import { transpileExpr, normalizeGroovyApi, groovyMapToObject } from '../keywords/exprTranspile.js';
import { mapWebUiStep, mapWsStep, SUPPORTED_WEBUI as SUPPORTED_WEBUI_FOR_CONF } from '../keywords/keywordTable.js';
import { flowNameFromTestCase } from '../util/naming.js';
import { parseScript } from '../parsers/scriptParser.js';
import { extractCallArgs, splitArgs } from '../parsers/groovyLex.js';

/**
 * Context passed through mapping so receivers (keyword-class instances) and indentation can
 * be resolved per test case.
 */
export interface MapContext {
  /** instance var name -> helper field accessor, e.g. `ActObj` -> `this.action` / `action`. */
  receivers: Map<string, string>;
  /** simple-class-name set for custom keyword classes (to know they are ported helpers). */
  keywordClasses: Set<string>;
  /** identifiers already in scope (params + earlier declarations) to avoid TS redeclaration. */
  declared: Set<string>;
}

/** Map one step to TypeScript, attaching a conversion-confidence rating. */
export function mapStep(step: KatalonStep, ctx: MapContext): MappedStep {
  const r = mapStepInner(step, ctx);
  if (r.confidence === undefined) r.confidence = confidenceFor(step, r);
  return r;
}

/** Heuristic confidence per step kind / mapping outcome. */
function confidenceFor(step: KatalonStep, r: MappedStep): 'high' | 'medium' | 'low' {
  if (r.needsCopilot) return 'low';
  switch (step.kind) {
    case 'webui':
      return SUPPORTED_WEBUI_FOR_CONF.has((step as any).keyword) ? 'high' : 'medium';
    case 'callTestCase': case 'controlFlow': case 'comment': case 'log':
    case 'globalSet': case 'instantiate': case 'localVar':
      return 'high';
    case 'instanceCall': case 'customKeyword': case 'ws':
      return 'medium'; // depends on a ported helper / api surface
    case 'mobile': case 'unknown':
      return 'low';
    default:
      return 'medium';
  }
}

function mapStepInner(step: KatalonStep, ctx: MapContext): MappedStep {
  // Groovy meta-programming hooks (metaClass.invokeMethod, ExpandoMetaClass, etc.) have no JS
  // equivalent — emit a safe, documented no-op so the file parses and runs.
  if (/\.metaClass\b/.test(step.raw)) {
    return { code: [`// [katawright] review: Groovy metaClass hook removed (no JS equivalent): ${oneLine(step.raw)}`], needs: [], needsCopilot: false, confidence: 'low', original: step.raw };
  }
  switch (step.kind) {
    case 'webui':
      return mapWebUiStep(step);
    case 'ws':
      return mapWsStep(step);
    case 'comment':
      return { code: step.text.trim() ? [`// ${step.text.trim()}`] : [], needs: [], needsCopilot: false, original: step.raw };
    case 'log':
      return mapLog(step);
    case 'globalSet': {
      const rhs = transpileExpr(step.value);
      const aw = /\b(repo\.find|kw\.|api\.|data\.find)|\.textContent\(\)/.test(rhs) && !/^\s*new\b/.test(rhs) ? 'await ' : '';
      return { code: [`G.${step.name} = ${aw}${rhs};`], needs: ['G'], needsCopilot: false, original: step.raw };
    }
    case 'instantiate':
      return mapInstantiate(step, ctx);
    case 'localVar':
      return mapLocalVar(step, ctx);
    case 'instanceCall':
      return mapInstanceCall(step, ctx);
    case 'customKeyword':
      return mapCustomKeyword(step);
    case 'callTestCase':
      return mapCallTestCase(step);
    case 'controlFlow':
      return mapControlFlow(step);
    case 'mobile':
      // Mobile keywords have no web-browser equivalent; emit an inert, documented line.
      return { code: [`// mobile step (no web equivalent): ${oneLine(step.raw)}`], needs: [], needsCopilot: false, original: step.raw };
    case 'unknown':
    default:
      return mapUnknown(step);
  }
}

/** Best-effort conversion of an otherwise-unrecognized statement (no TODO markers). */
function mapUnknown(step: Extract<KatalonStep, { kind: 'unknown' }>): MappedStep {
  const raw = step.raw.trim();
  if (raw === '' || raw === '/' || /^\*+\/?$/.test(raw)) return { code: [], needs: [], needsCopilot: false, original: step.raw };
  // Increment/decrement statements (`attempt++`, `--i`) are already valid TS — emit verbatim.
  if (/^(\+\+|--)?[\w.$\[\]]+(\+\+|--)?;?$/.test(raw) && /(\+\+|--)/.test(raw)) {
    return { code: [`${raw.replace(/;?$/, ';')}`], needs: [], needsCopilot: false, confidence: 'high', original: step.raw };
  }
  // Try a faithful transpile; if it yields a plausible statement, emit it, else document inertly.
  const t = transpileExpr(raw);
  const looksLikeStatement = (/[)\]"'\w]$/.test(t) || /(\+\+|--);?$/.test(t)) && !/[{}]/.test(t) && t.length < 400;
  if (looksLikeStatement) {
    return { code: [`${t.replace(/;?$/, ';')}`], needs: [], needsCopilot: false, original: step.raw };
  }
  return { code: [`// unconverted (review): ${oneLine(step.raw)}`], needs: [], needsCopilot: false, original: step.raw };
}

function mapLog(step: Extract<KatalonStep, { kind: 'log' }>): MappedStep {
  const msg = step.message ? transpileExpr(step.message) : "''";
  if (step.level === 'markFailed') return { code: [`throw new Error(${msg || "'markFailed'"});`], needs: [], needsCopilot: false, original: step.raw };
  // logInfo/markPassed/markWarning/println -> test.step-style console log (keeps trace readable)
  return { code: [`console.log(${msg});`], needs: [], needsCopilot: false, original: step.raw };
}

/** Java/Selenium class names remapped to runtime shims when instantiated. */
const CLASS_REMAP: Record<string, string> = { File: 'JavaFile' };

function mapInstantiate(step: Extract<KatalonStep, { kind: 'instantiate' }>, ctx: MapContext): MappedStep {
  const simple = CLASS_REMAP[step.className.split('.').pop()!] ?? step.className.split('.').pop()!;
  const declared = ctx.declared.has(step.varName);
  const lead = declared ? `${step.varName} =` : `let ${step.varName} =`;
  ctx.declared.add(step.varName);
  if (ctx.keywordClasses.has(simple)) {
    return {
      code: [`${lead} new ${simple}(page, kw, repo);`],
      needs: [simple, 'page', 'kw', 'repo'],
      needsCopilot: false,
      original: step.raw,
    };
  }
  const args = step.args.map(transpileExpr).join(', ');
  return { code: [`${lead} new ${simple}(${args});`], needs: [simple], needsCopilot: false, original: step.raw };
}

const CLOSURE_COLLECTION_METHODS = new Set(['each', 'eachWithIndex', 'collect', 'findAll', 'find', 'any', 'every', 'collectEntries']);

/** Extract a trailing/embedded Groovy closure `{ params -> body }` from a statement's raw text. */
function extractClosure(raw: string): { params: string; body: string } | null {
  const open = raw.indexOf('{');
  if (open === -1) return null;
  // balanced-brace match
  let depth = 0;
  let inStr: string | null = null;
  let end = -1;
  for (let i = open; i < raw.length; i++) {
    const c = raw[i];
    if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
    if (c === "'" || c === '"') { inStr = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  if (end === -1) return null;
  let inner = raw.slice(open + 1, end);
  let params = 'it';
  const arrow = inner.match(/^\s*([A-Za-z_,\s\w]+?)\s*->/);
  if (arrow) { params = arrow[1].trim(); inner = inner.slice(inner.indexOf('->') + 2); }
  return { params, body: inner.trim() };
}

function mapLocalVar(step: Extract<KatalonStep, { kind: 'localVar' }>, ctx: MapContext): MappedStep {
  const already = ctx.declared.has(step.name);
  ctx.declared.add(step.name);
  if (step.rhs === '') {
    return { code: already ? [] : [`var ${step.name}: any;`], needs: [], needsCopilot: false, original: step.raw };
  }
  const lead0 = already ? `${step.name} =` : `var ${step.name}: any =`;
  // Multi-line closure opener: `name = { Type p -> ` (or `name = {`) — body is on the following
  // steps, closed by a later `}`. Emit an OPEN async arrow; the body/closing brace complete it.
  const openClosure = step.rhs.match(/^\{\s*(?:([A-Za-z_][\w,\s<>]*?)\s*->)?\s*$/);
  if (openClosure) {
    const params = (openClosure[1] ?? '').split(',').map((p) => p.trim().split(/\s+/).pop()).filter(Boolean);
    params.forEach((p) => ctx.declared.add(p!));
    return { code: [`${lead0} async (${params.join(', ')}) => {`], needs: [], needsCopilot: false, confidence: 'medium', original: step.raw };
  }
  // Single-line closure literal: `{ x -> expr }` -> `(x) => expr`.
  if (step.rhs.startsWith('{') && /->/.test(step.rhs)) {
    const closure = extractClosure(step.rhs);
    if (closure) {
      const params = closure.params.split(',').map((p) => p.trim().split(/\s+/).pop()).filter(Boolean).join(', ') || 'it';
      const body = closure.body.trim();
      if (body && !/[;\n]/.test(body)) {
        return { code: [`${lead0} (${params}) => ${transpileExpr(body)};`], needs: [], needsCopilot: false, confidence: 'medium', original: step.raw };
      }
      return { code: [`${lead0} (${params}: any) => { /* [katawright] review: Groovy closure body */ };`], needs: [], needsCopilot: false, confidence: 'low', original: step.raw };
    }
  }
  const rhs = transpileExpr(step.rhs).replace(/;+\s*$/, '');
  if (already && rhs.trim() === step.name) return { code: [], needs: [], needsCopilot: false, original: step.raw }; // no-op self-assign
  // `var` (function-scoped) is used for converted locals so vars referenced across the extra
  // block scopes introduced by switch->if/else conversion don't fall out of scope.
  // `: any` on new declarations prevents TS from inferring a narrow type from the first value
  // (which would reject later reassignments of a different type in the converted code).
  const lead = already ? `${step.name} =` : `var ${step.name}: any =`;
  // If rhs is already wrapped in (await ...), don't double-wrap. rewriteNamespaceCallsInExpr
  // produces (await kw.foo()) for WebUI.foo() calls; adding another await produces the
  // await (await kw.foo())) double-await + extra paren bug.
  const alreadyAwaited = /^\s*\(\s*await\s/.test(rhs) || /^\s*await\s/.test(rhs);
  const needsAwait = !alreadyAwaited && /\b(repo\.find|kw\.|api\.|data\.find)|\.textContent\(\)/.test(rhs) && !/^\s*new\b/.test(rhs);
  return { code: [`${lead} ${needsAwait ? 'await ' : ''}${rhs};`], needs: [], needsCopilot: false, original: step.raw };
}

function mapInstanceCall(step: Extract<KatalonStep, { kind: 'instanceCall' }>, ctx: MapContext): MappedStep {
  const receiver = ctx.receivers.get(step.receiver) ?? step.receiver;

  // Java Throwable.printStackTrace() — has no JS equivalent and crashes the catch block at
  // runtime (e.printStackTrace is not a function). Map to console.error (keeps the diagnostic).
  if (step.method === 'printStackTrace') {
    return { code: [`console.error(${receiver}?.stack ?? ${receiver});`], needs: [], needsCopilot: false, original: step.raw };
  }

  // exec({ block }, value) — run block only when value is truthy. Convert to a real if-guard.
  if (step.method === 'exec') return mapExecClosure(step, ctx);

  // Collection closures: coll.each { x -> body } -> for (const x of coll) { ...body... }
  if (CLOSURE_COLLECTION_METHODS.has(step.method) && /\{/.test(step.raw)) {
    return mapCollectionClosure(receiver, step.method, step, ctx);
  }

  const args = step.args.map(transpileExpr).join(', ');
  return { code: [`await ${receiver}.${step.method}(${args});`], needs: [], needsCopilot: false, original: step.raw };
}

/** Convert `coll.each/collect/findAll { p -> body }` to an equivalent loop / array op. */
function mapCollectionClosure(receiver: string, method: string, step: Extract<KatalonStep, { kind: 'instanceCall' }>, ctx: MapContext): MappedStep {
  const cl = extractClosure(step.raw);
  if (!cl) return { code: [`await ${receiver}.${method}();`], needs: [], needsCopilot: false, original: step.raw };
  const param = cl.params.split(',')[0].trim() || 'it';
  ctx.declared.add(param);

  let subSteps: KatalonStep[];
  try { subSteps = parseScript(cl.body); } catch { subSteps = []; }
  const bodyLines: string[] = [];
  const needs: string[] = [];
  for (const s of subSteps) {
    const m = mapStep(s, ctx);
    needs.push(...m.needs);
    bodyLines.push(...m.code);
  }
  // each/eachWithIndex -> for-of; others (collect/findAll/...) also iterate (faithful traversal).
  const idx = cl.params.includes(',') ? cl.params.split(',')[1].trim() : null;
  const header = idx ? `for (const [${param}, ${idx}] of ${receiver}.entries()) {` : `for (const ${param} of ${receiver}) {`;
  return { code: [header, ...bodyLines, '}'], needs, needsCopilot: false, original: step.raw };
}

/**
 * Convert `receiver.exec({ body }, value, flag)` into `if (truthy(value)) { ...body... }`.
 * The closure body retains its newlines (multi-line raw), so it re-parses into real statements.
 */
function mapExecClosure(step: Extract<KatalonStep, { kind: 'instanceCall' }>, ctx: MapContext): MappedStep {
  const inner = extractCallArgs(step.raw, step.raw.indexOf('.exec') + 4);
  if (inner === null) return { code: [], needs: [], needsCopilot: false, original: step.raw };
  const args = splitArgs(inner);
  const closure = (args[0] ?? '').trim();
  if (!closure.startsWith('{')) {
    // not a closure form — emit the call as-is
    return { code: [`await ${step.receiver}.exec(${args.map(transpileExpr).join(', ')});`], needs: [], needsCopilot: false, original: step.raw };
  }
  const body = closure.replace(/^\{/, '').replace(/\}$/, '').trim();
  const gateRaw = (args[1] ?? '').trim();
  const gate = gateRaw ? transpileExpr(gateRaw) : 'true';

  let subSteps: KatalonStep[];
  try { subSteps = parseScript(body); } catch { subSteps = []; }

  const code: string[] = [`if (truthy(${gate})) {`];
  const needs: string[] = [];
  for (const s of subSteps) {
    const m = mapStep(s, ctx);
    needs.push(...m.needs);
    for (const line of m.code) code.push(line);
  }
  code.push('}');
  return { code, needs, needsCopilot: false, original: step.raw };
}

function mapCustomKeyword(step: Extract<KatalonStep, { kind: 'customKeyword' }>): MappedStep {
  // CustomKeywords.'pkg.Class.method'(args) -> helpers.Class.method(args) via the ported helper.
  const simple = step.className.split('.').pop()!;
  const instance = lcFirst(simple);
  const args = step.args.map(transpileExpr).join(', ');
  return {
    code: [`await ${instance}.${step.method}(${args});`],
    needs: [simple],
    needsCopilot: false,
    original: step.raw,
  };
}

function mapCallTestCase(step: Extract<KatalonStep, { kind: 'callTestCase' }>): MappedStep {
  const fn = flowNameFromTestCase(step.testCase);
  const keys = Object.keys(step.bindings);
  let argObj = '{}';
  if (keys.length) {
    const parts = keys.map((k) => `${jsKey(k)}: ${transpileExpr(step.bindings[k])}`);
    argObj = `{ ${parts.join(', ')} }`;
  }
  return {
    code: [`await ${fn}(page, kw, repo, ${argObj});`],
    needs: [fn],
    needsCopilot: false,
    original: step.raw,
  };
}

/**
 * Map Groovy control-flow lines to TS. Most are syntactically identical (if/for/while/switch/
 * try/catch and braces). We transpile the embedded expressions (GlobalVariable, GStrings,
 * .equals) so conditions reference the generated `G`/`repo` objects.
 */
function mapControlFlow(step: Extract<KatalonStep, { kind: 'controlFlow' }>): MappedStep {
  let t = step.raw;

  // closing/opening braces and the simplest passthroughs
  if (t === '}' || t === '{' || t === '} else {' || /^}\s*finally\s*\{?$/.test(t)) {
    return { code: [t], needs: [], needsCopilot: false, original: step.raw };
  }
  if (/^(break|continue)\b/.test(t)) return { code: [t.replace(/;?$/, ';')], needs: [], needsCopilot: false, original: step.raw };
  if (/^return\b/.test(t)) return { code: [normalizeGroovyApi(transpileExpr(t)).replace(/;?$/, ';')], needs: [], needsCopilot: false, original: step.raw };
  if (/^throw\b/.test(t)) return { code: [normalizeGroovyApi(transpileExpr(t)).replace(/;?$/, ';')], needs: [], needsCopilot: false, original: step.raw };

  // local method definition (with optional return type) -> nested async function.
  //   `int parseIterator(x) {`, `def String getSafeValue(...) {`, `List<String> f(...) {`
  const def = t.match(/^(?:(?:public|private|protected|static|final|def)\s+)*(?:[\w.<>\[\], ]+?\s+)?(\w+)\s*\(([^)]*)\)\s*\{$/);
  if (def && !/^(if|for|while|switch|catch)$/.test(def[1])) {
    const params = def[2].trim() ? def[2].split(',').map((p) => declToTsParam(p.trim())).join(', ') : '';
    return { code: [`async function ${def[1]}(${params}) {`], needs: [], needsCopilot: false, original: step.raw };
  }

  // catch (Exception e) { and } catch (Exception e) { -> catch (e) {
  t = t.replace(/catch\s*\(\s*[\w.]+\s+(\w+)\s*\)/, 'catch ($1)');
  // for (Type x : list) and for (x in list) -> for (const x of list)
  t = t.replace(/\bfor\s*\(\s*(?:final\s+)?(?:def|[\w.<>\[\]]+)\s+(\w+)\s*:\s*(.+?)\)\s*\{?$/, 'for (const $1 of $2) {');
  t = t.replace(/\bfor\s*\(\s*(?:def|[\w.<>\[\]]+)\s+(\w+)\s+in\s+(.+?)\)/, 'for (const $1 of $2)');
  t = t.replace(/\bfor\s*\(\s*(?:int|long|def)\s+/, 'for (let ');

  // switch/case/if/else/while: transpile the inner expression + normalize Groovy stdlib APIs
  t = normalizeGroovyApi(transpileExpr(t));

  return { code: [t], needs: [], needsCopilot: false, original: step.raw };
}

function declToTsParam(decl: string): string {
  // `Object sNoValue` -> `sNoValue: any`; `String x = null` -> `x: string = null`
  const m = decl.match(/^(?:final\s+)?([\w.<>\[\]]+)\s+(\w+)(\s*=\s*.+)?$/);
  if (!m) return decl;
  const tsType = grooveyTypeToTs(m[1]);
  return `${m[2]}: ${tsType}${m[3] ? ' ' + transpileExpr(m[3].replace(/^=/, '').trim()).replace(/^/, '= ') : ''}`;
}

function grooveyTypeToTs(t: string): string {
  if (/^(int|long|double|float|short|byte|BigDecimal|Number)$/.test(t)) return 'number';
  if (/^(String|char|CharSequence)$/.test(t)) return 'string';
  if (/^(boolean|Boolean)$/.test(t)) return 'boolean';
  if (/^def$/.test(t)) return 'any';
  return 'any';
}

const lcFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const jsKey = (k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : `'${k}'`);
const oneLine = (s: string) => s.replace(/\s+/g, ' ').slice(0, 200);
