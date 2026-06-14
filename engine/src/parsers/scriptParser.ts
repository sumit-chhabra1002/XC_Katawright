import type { KatalonStep, ObjectRef } from '../types/index.js';
import { toLogicalLines, splitArgs, extractCallArgs, firstStringLiteral } from './groovyLex.js';

/**
 * Control-flow line starters preserved verbatim as structure. Word boundaries are essential:
 * without them, `do` matches the start of `double`, `if` matches `ifaceVar`, etc., which would
 * misclassify ordinary declarations/assignments as control flow.
 */
const CONTROL_RE =
  /^(if\b|else\b|for\b|while\b|switch\b|case\b|default\s*:|do\b|try\b|catch\b|finally\b|break\b|continue\b|return\b|throw\b|}|\{)/;

/** Parse a Katalon test-case script body into typed steps. */
export function parseScript(rawScript: string): KatalonStep[] {
  const lines = toLogicalLines(rawScript);
  const steps: KatalonStep[] = [];

  for (const ll of lines) {
    const text = ll.text;
    const rawML = ll.raw; // multi-line original (used as step.raw so closures keep structure)
    const line = ll.line;

    if (/^(import|package)\b/.test(text)) continue;

    // standalone string literal used as a Katalon "log step" label
    if (/^'[^']*'$/.test(text) || /^"[^"]*"$/.test(text)) {
      steps.push({ kind: 'comment', text: text.replace(/^['"]|['"]$/g, ''), raw: text, line });
      continue;
    }

    // KeywordUtil.logInfo/markPassed/markFailed/markWarning(...)
    let m = text.match(/^KeywordUtil\.(\w+)\s*\(/);
    if (m) {
      const args = parseArgs(text);
      steps.push({ kind: 'log', level: m[1], message: args[0] ?? '', raw: text, line });
      continue;
    }

    // callTestCase
    if (/WebUI\.callTestCase\s*\(/.test(text)) {
      steps.push(parseCallTestCase(text, line));
      continue;
    }

    // WebUI.<kw>(...)
    m = text.match(/^WebUI\.(\w+)\s*\(/);
    if (m) {
      steps.push(buildWebUiStep(m[1], text, line));
      continue;
    }

    // WS.<kw>(...)
    m = text.match(/^WS\.(\w+)\s*\(/);
    if (m) {
      steps.push({ kind: 'ws', keyword: m[1], args: parseArgs(text), raw: text, line });
      continue;
    }

    // Mobile.<kw>(...)
    m = text.match(/^Mobile\.(\w+)\s*\(/);
    if (m) {
      steps.push({ kind: 'mobile', keyword: m[1], args: parseArgs(text), raw: text, line });
      continue;
    }

    // statement-level CustomKeywords.'Class.method'(...)
    m = text.match(/^CustomKeywords\.\s*['"]([\w.]+)\.(\w+)['"]\s*\(/);
    if (m) {
      steps.push({ kind: 'customKeyword', className: m[1], method: m[2], args: parseArgs(text), raw: rawML, line });
      continue;
    }

    // GlobalVariable.X = ...
    m = text.match(/^GlobalVariable\.(\w+)\s*=\s*(.+)$/);
    if (m) {
      steps.push({ kind: 'globalSet', name: m[1], value: m[2].trim(), raw: text, line });
      continue;
    }

    // print / println -> treat as a log step  (note: print(?:ln)? matches BOTH 'print' and 'println')
    m = text.match(/^print(?:ln)?\b\s*(.*)$/);
    if (m) {
      steps.push({ kind: 'log', level: 'println', message: m[1].trim(), raw: text, line });
      continue;
    }

    // local method definition inside a script — incl. a return type:
    //   `int parseIterator(x) {`, `def String getSafeValue(...) {`, `public static List<String> f(...) {`
    if (/^(?:(?:public|private|protected|static|final|def)\s+)*(?:[\w.<>\[\], ]+?\s+)?\w+\s*\([^)]*\)\s*\{$/.test(text) && /\)\s*\{$/.test(text) && !/^(if|for|while|switch|catch)\b/.test(text)) {
      steps.push({ kind: 'controlFlow', raw: rawML, line });
      continue;
    }

    // instance call: `receiver.method(args)` (receiver = a keyword-class instance / data object).
    // The anchored receiver.method( pattern cannot match an assignment (`x = ...`), so a `=`
    // inside (e.g. an `exec({ ... })` closure body) is fine and must NOT exclude the match.
    m = text.match(/^([a-zA-Z_]\w*)\.(\w+)\s*\(/);
    if (m && !/^(FailureHandling|Keys|System|Thread|Math|TestNGKW|CucumberKW|Windows|TestData|Checkpoint)$/.test(m[1])) {
      steps.push({
        kind: 'instanceCall',
        receiver: m[1],
        method: m[2],
        args: parseArgs(text),
        objectRefs: extractObjectRefs(text),
        raw: rawML,
        line,
      });
      continue;
    }

    // instantiation: `Type var = new Class(args)`  (also handles `def var = new Class()`)
    m = text.match(/^(?:def\s+|[\w.<>\[\]]+\s+)?(\w+)\s*=\s*new\s+([\w.]+)\s*\(/);
    if (m) {
      steps.push({ kind: 'instantiate', varName: m[1], className: m[2], args: parseArgs(text), raw: rawML, line });
      continue;
    }

    // local variable declaration/assignment, with optional modifiers + type:
    //   `def x = rhs` | `String t = rhs` | `final String OR = rhs` | `List<String,String> x = rhs` | `x = rhs`
    m = text.match(/^(?:(?:final|def|static)\s+)*(?:([A-Za-z_][\w.]*(?:<[^>]*>)?(?:\s*\[\s*\])?)\s+)?(\w+)\s*=\s*(.+)$/);
    if (m && !CONTROL_RE.test(text) && !/[=!<>]=/.test(text.slice(0, text.indexOf('=') + 2))) {
      // RHS taken from the multi-line raw (after the first `=`) so closures keep their newlines.
      const rhsML = rawML.slice(rawML.indexOf('=') + 1).trim();
      steps.push({ kind: 'localVar', declType: m[1] && m[1] !== 'def' ? m[1] : 'any', name: m[2], rhs: rhsML || m[3].trim(), raw: rawML, line });
      continue;
    }
    // bare / compound assignment: `x = rhs`, `wait += rhs`, etc. (already-declared var)
    m = text.match(/^(\w+)\s*([+\-*/]?=)\s*(.+)$/);
    if (m && !/[=!<>]=/.test(text.slice(0, text.indexOf('=') + 2)) && !CONTROL_RE.test(text)) {
      const rhsRaw = (rawML.includes('=') ? rawML.slice(rawML.indexOf('=') + 1) : m[3]).trim().replace(/;+\s*$/, '');
      const rhs = m[2] === '=' ? rhsRaw : `${m[1]} ${m[2][0]} (${rhsRaw})`;
      steps.push({ kind: 'localVar', declType: '', name: m[1], rhs, raw: rawML, line });
      continue;
    }

    // standalone declaration without initializer: `def x`, `String[] y`, `List<String,String> z`, `TestObject to`
    m = text.match(/^(def|[\w.]+(?:<[^>]*>)?(?:\s*\[\s*\])?)\s+(\w+)\s*;?$/);
    if (m && !/^(return|throw|break|continue|new|import|package|assert)$/.test(m[1])) {
      steps.push({ kind: 'localVar', declType: m[1] === 'def' ? 'any' : m[1], name: m[2], rhs: '', raw: text, line });
      continue;
    }

    if (CONTROL_RE.test(text)) {
      steps.push({ kind: 'controlFlow', raw: text, line });
      continue;
    }

    steps.push({ kind: 'unknown', raw: rawML, line });
  }

  return steps;
}

function parseArgs(text: string): string[] {
  const inner = extractCallArgs(text);
  return inner === null ? [] : splitArgs(inner);
}

/**
 * Build a WebUI step, extracting the `findTestObject(...)` object reference (incl. its
 * `[('k'):v]` binding map for parameterized objects) and peeling a trailing FailureHandling.
 */
function buildWebUiStep(keyword: string, text: string, line: number): KatalonStep {
  const args = parseArgs(text);
  let failureHandling: string | undefined;
  if (args.length && /FailureHandling\./.test(args[args.length - 1])) failureHandling = args.pop();

  let objectRef: ObjectRef | undefined;
  const ftoArg = args.find((a) => /findTestObject\s*\(/.test(a));
  if (ftoArg) objectRef = parseFindTestObject(ftoArg);

  return { kind: 'webui', keyword, args, objectRef, failureHandling, raw: text, line };
}

/** Find and parse every `findTestObject(...)` occurrence in a statement. */
function extractObjectRefs(text: string): ObjectRef[] {
  const refs: ObjectRef[] = [];
  let idx = text.indexOf('findTestObject');
  while (idx !== -1) {
    const sub = text.slice(idx);
    refs.push(parseFindTestObject(sub));
    idx = text.indexOf('findTestObject', idx + 14);
  }
  return refs;
}

/** Parse `findTestObject('logical/name', ['key':value, ...])`. */
function parseFindTestObject(expr: string): ObjectRef {
  const inner = extractCallArgs(expr, expr.indexOf('findTestObject')) ?? '';
  const parts = splitArgs(inner);
  const logicalName = firstStringLiteral(parts[0] ?? '') ?? '';
  const bindings: Record<string, string> = {};
  if (parts[1] && parts[1].trim().startsWith('[')) {
    const body = parts[1].trim().replace(/^\[/, '').replace(/\]$/, '');
    for (const pair of splitArgs(body)) {
      const pm = pair.match(/^\(?\s*['"]([^'"]+)['"]\s*\)?\s*:\s*(.+)$/s);
      if (pm) bindings[pm[1]] = pm[2].trim();
    }
  }
  return { logicalName, bindings };
}

/** Parse a `WebUI.callTestCase(findTestCase('...'), [('k'):v, ...], FailureHandling.X)` call. */
function parseCallTestCase(text: string, line: number): KatalonStep {
  const inner = extractCallArgs(text, text.indexOf('callTestCase')) ?? '';
  const args = splitArgs(inner);

  const testCase = firstStringLiteral(args[0] ?? '') ?? '';
  const bindings: Record<string, string> = {};
  let failureHandling: string | undefined;

  if (args[1] && args[1].trim().startsWith('[')) {
    const mapBody = args[1].trim().replace(/^\[/, '').replace(/\]$/, '');
    for (const pair of splitArgs(mapBody)) {
      const pm = pair.match(/^\(?\s*['"]([^'"]+)['"]\s*\)?\s*:\s*(.+)$/s);
      if (pm) bindings[pm[1]] = pm[2].trim();
    }
  }
  for (const a of args) if (/FailureHandling\./.test(a)) failureHandling = a.trim();

  return { kind: 'callTestCase', testCase, bindings, failureHandling, raw: text, line };
}
