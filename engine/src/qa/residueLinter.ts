import ts from 'typescript';

/**
 * Post-conversion QA gate. Three layers, all running on the GENERATED output (not the source):
 *
 *  1. Residue linter — a registry of "runtime landmine" tokens: identifiers/idioms that
 *     type-check fine (ambient `any`, index signatures) but are undefined or wrong at runtime.
 *     Every production incident so far (printStackTrace, WebUiCommonHelper, metaClass `name`
 *     leak, `new File`) was exactly this class of bug; this gate turns "colleague found it at
 *     execution time" into "the converter refuses to ship it silently".
 *
 *  2. Parse gate — every generated .ts file is parsed with the TypeScript compiler. A file
 *     that does not even parse (Groovy residue, unbalanced braces, Java long literals) is
 *     reported with its first syntax error, per file, without needing a full `tsc` install
 *     in the output project.
 *
 *  3. AST correctness gate — walks the TypeScript AST for each generated file and detects
 *     runtime correctness issues that token-only rules cannot see:
 *       - floating-promise  : async calls not wrapped in await
 *       - dead-expression   : standalone property access or string literal with no side-effect
 *       - empty-catch       : catch clause with an empty body
 *       - double-await      : `await await expr` — almost always a transcription error
 */

export interface ResidueFinding {
  file: string;
  line: number; // 1-based
  rule: string;
  severity: 'error' | 'warn';
  message: string;
  excerpt: string;
}

export interface ParseFailure {
  file: string;
  errors: number;
  first: { line: number; message: string };
}

export interface ResidueReport {
  findings: ResidueFinding[];
  parseFailures: ParseFailure[];
  errorCount: number;
  warnCount: number;
  filesScanned: number;
  /** Layer-3 AST finding counts (convenience for callers). */
  floatingPromises: number;
  deadExpressions: number;
  emptyCatches: number;
  doubleAwaits: number;
  clean: boolean;
}

interface Rule {
  id: string;
  re: RegExp;
  severity: 'error' | 'warn';
  message: string;
}

/**
 * Runtime-landmine registry. Each rule matches GENERATED TypeScript that would compile but
 * crash (or silently misbehave) at runtime. Grown from real execution failures — add a rule
 * every time a new pattern slips through.
 */
const RULES: Rule[] = [
  { id: 'java-printStackTrace', re: /\.printStackTrace\s*\(/, severity: 'error', message: 'Java printStackTrace() is not a function at runtime — should be console.error(e?.stack ?? e)' },
  { id: 'webui-common-helper', re: /\bWebUiCommonHelper\s*\./, severity: 'error', message: 'WebUiCommonHelper is undefined at runtime — should map to kw.isVisible/repo.find' },
  { id: 'metaclass-name-leak', re: /\beq\(\s*name\s*,/, severity: 'error', message: 'Leaked Groovy metaClass closure param `name` — body should have been skipped' },
  { id: 'metaclass-residue', re: /\.metaClass\b/, severity: 'warn', message: 'Groovy metaClass residue in executable code' },
  { id: 'java-new-file', re: /\bnew\s+File\s*\(/, severity: 'error', message: 'Java File is the DOM File type in TS — should be new JavaFile(...)' },
  { id: 'groovy-arrow', re: /\{\s*[\w,\s]+\s+->/, severity: 'error', message: 'Groovy closure arrow (->) residue — should be a JS arrow (=>)' },
  { id: 'groovy-triple-quote', re: /'''/, severity: 'error', message: "Groovy triple-quote string residue — should be a template literal" },
  { id: 'groovy-def', re: /^\s*def\s+\w/, severity: 'error', message: 'Groovy `def` declaration residue — should be var/let/const' },
  { id: 'java-long-literal', re: /\b\d+L\b/, severity: 'error', message: 'Java long literal (123L) is a TS syntax error — should drop the L suffix' },
  { id: 'java-io-inert', re: /\bnew\s+(FileInputStream|FileOutputStream)\s*\(/, severity: 'warn', message: 'Java IO stream runs as an inert shim (Excel write is a no-op) — wire to node:fs if real output is needed' },
  { id: 'crypto-util', re: /\bCryptoUtil\s*\./, severity: 'warn', message: 'Katalon CryptoUtil is undefined at runtime — credentials should come from env vars' },
  { id: 'delegate-residue', re: /\bdelegate\s*\./, severity: 'warn', message: 'Groovy `delegate` residue — undefined at runtime' },
  { id: 'string-format', re: /\bString\.format\s*\(/, severity: 'warn', message: 'String.format is polyfilled by legacy shims; verify installLegacyGlobals() runs first' },
  { id: 'mobile-residue', re: /\bMobile\.\w+\s*\(/, severity: 'warn', message: 'Mobile keyword has no web equivalent — runs against ambient undefined' },
];

/** Strip line comments and string contents so rules only fire on executable code. */
function executablePart(line: string): string {
  let out = '';
  let inStr: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inStr) {
      if (c === '\\') { i++; continue; }
      if (c === inStr) inStr = null;
      continue; // string contents are not executable
    }
    if (c === "'" || c === '"' || c === '`') { inStr = c; out += c; continue; }
    if (c === '/' && line[i + 1] === '/') break;
    out += c;
  }
  return out;
}

/** Directories whose files are conversion OUTPUT (vs hand-written runtime templates). */
const GENERATED_PREFIXES = ['flows/', 'utils/', 'tests/', 'pages/', 'config/'];

// ---------------------------------------------------------------------------
// Layer 3: AST correctness helpers
// ---------------------------------------------------------------------------

/**
 * Known async method names that, when called as a standalone expression statement
 * without `await`, are almost certainly a floating promise.
 *
 * The receiver check (kw.*, page.*, repo.*) is done separately in isAsyncCall().
 */
const ASYNC_METHOD_NAMES = new Set([
  // Playwright Locator / Page actions
  'click', 'fill', 'check', 'uncheck', 'hover', 'focus', 'press',
  'type', 'selectOption', 'setInputFiles', 'waitFor',
  // Page-level navigation / state
  'goto', 'reload', 'goBack', 'goForward', 'waitForNavigation',
  'waitForLoadState', 'waitForURL', 'waitForSelector', 'waitForTimeout',
  'waitForFunction', 'waitForEvent', 'waitForResponse', 'waitForRequest',
  'screenshot', 'pdf', 'evaluate', 'evaluateHandle', 'exposeFunction',
  'addScriptTag', 'addStyleTag', 'emulateMedia', 'setExtraHTTPHeaders',
  'setViewportSize', 'setContent', 'dispatchEvent', 'dragAndDrop',
  'tap', 'dblclick', 'selectText', 'scrollIntoViewIfNeeded', 'inputValue',
  // repo
  'find',
]);

/**
 * Known receiver names whose ANY method call should be treated as async.
 * Matches the first identifier in a member chain (kw.doSomething(), page.click(), …).
 */
const ASYNC_RECEIVERS = new Set(['kw', 'page', 'repo']);

/** Strip parentheses to find the real inner expression. */
function stripParens(node: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(node)) {
    node = node.expression;
  }
  return node;
}

/**
 * Return true when a CallExpression looks like a known async call.
 * Heuristics applied (in order):
 *   1. Receiver is kw / page / repo  → any method
 *   2. Method name is in ASYNC_METHOD_NAMES  → any receiver
 *   3. new SomeClass(...).method(...)  → method in ASYNC_METHOD_NAMES
 */
function isAsyncCall(call: ts.CallExpression): boolean {
  const expr = call.expression;

  if (ts.isPropertyAccessExpression(expr)) {
    const methodName = expr.name.text;
    const obj = stripParens(expr.expression);

    // kw.*, page.*, repo.*
    if (ts.isIdentifier(obj) && ASYNC_RECEIVERS.has(obj.text)) return true;

    // Any known async method name regardless of receiver
    if (ASYNC_METHOD_NAMES.has(methodName)) return true;

    // new SomeClass(...).asyncMethod()
    if (ts.isNewExpression(obj) && ASYNC_METHOD_NAMES.has(methodName)) return true;
  }

  return false;
}

/** Get a one-line excerpt from source text at the position of `node`. */
function excerptAt(node: ts.Node, sf: ts.SourceFile): string {
  const start = node.getStart(sf);
  const lineStart = sf.text.lastIndexOf('\n', start - 1) + 1;
  const lineEnd = sf.text.indexOf('\n', start);
  const raw = sf.text.slice(lineStart, lineEnd === -1 ? undefined : lineEnd);
  return raw.trim().slice(0, 160);
}

/** 1-based line number for a node. */
function lineOf(node: ts.Node, sf: ts.SourceFile): number {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}

/**
 * Recursive AST visitor that populates `findings` with Layer-3 issues.
 * Only called for generated files (flows/, utils/, tests/).
 */
function visitNode(node: ts.Node, sf: ts.SourceFile, file: string, findings: ResidueFinding[]): void {
  // --- floating-promise ---
  if (
    ts.isExpressionStatement(node) &&
    ts.isCallExpression(node.expression) &&
    isAsyncCall(node.expression)
  ) {
    // The expression statement's direct expression is the call (not wrapped in await).
    findings.push({
      file,
      line: lineOf(node, sf),
      rule: 'floating-promise',
      severity: 'error',
      message: 'Async call not wrapped in await — the returned Promise is ignored and the step will not be awaited at runtime',
      excerpt: excerptAt(node, sf),
    });
  }

  // --- dead-expression ---
  if (ts.isExpressionStatement(node)) {
    const expr = node.expression;
    if (ts.isPropertyAccessExpression(expr)) {
      findings.push({
        file,
        line: lineOf(node, sf),
        rule: 'dead-expression',
        severity: 'warn',
        message: `Standalone property access \`${expr.name.text}\` has no side-effect — likely a missing assignment or a stray statement`,
        excerpt: excerptAt(node, sf),
      });
    } else if (ts.isStringLiteral(expr)) {
      findings.push({
        file,
        line: lineOf(node, sf),
        rule: 'dead-expression',
        severity: 'warn',
        message: 'Standalone string literal as a statement has no effect — should be a comment or a throw',
        excerpt: excerptAt(node, sf),
      });
    }
  }

  // --- empty-catch ---
  if (ts.isCatchClause(node)) {
    if (node.block.statements.length === 0) {
      findings.push({
        file,
        line: lineOf(node, sf),
        rule: 'empty-catch',
        severity: 'warn',
        message: 'Empty catch block silently swallows errors — add at minimum console.error(e) or a rethrow',
        excerpt: excerptAt(node, sf),
      });
    }
  }

  // --- double-await ---
  if (ts.isAwaitExpression(node)) {
    const inner = stripParens(node.expression);
    if (ts.isAwaitExpression(inner)) {
      findings.push({
        file,
        line: lineOf(node, sf),
        rule: 'double-await',
        severity: 'warn',
        message: 'Double await (await await expr) — the outer await is redundant; remove one',
        excerpt: excerptAt(node, sf),
      });
    }
  }

  ts.forEachChild(node, (child) => visitNode(child, sf, file, findings));
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------

/** Run the residue rules + parse gate over a generated file map. */
export function lintGenerated(files: Map<string, string>): ResidueReport {
  const findings: ResidueFinding[] = [];
  const parseFailures: ParseFailure[] = [];
  let filesScanned = 0;

  for (const [file, content] of files) {
    if (!file.endsWith('.ts') || file.endsWith('.d.ts')) continue;
    const generated = GENERATED_PREFIXES.some((p) => file.startsWith(p));
    if (!generated && !file.startsWith('support/') && !file.startsWith('fixtures/')) continue;
    filesScanned++;

    // Layer 1: token rules (generated dirs only — runtime templates are hand-curated).
    if (generated) {
      const lines = content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const exec = executablePart(lines[i]);
        if (!exec.trim()) continue;
        for (const rule of RULES) {
          if (rule.re.test(exec)) {
            findings.push({
              file, line: i + 1, rule: rule.id, severity: rule.severity, message: rule.message,
              excerpt: lines[i].trim().slice(0, 160),
            });
          }
        }
      }
    }

    // Layer 2: parse gate (every shipped .ts, including support templates).
    const sf = ts.createSourceFile(file, content, ts.ScriptTarget.ES2022, false, ts.ScriptKind.TS);
    const diags: ts.Diagnostic[] = (sf as any).parseDiagnostics ?? [];
    if (diags.length) {
      const d = diags[0];
      const pos = d.start != null ? sf.getLineAndCharacterOfPosition(d.start) : { line: 0, character: 0 };
      parseFailures.push({
        file, errors: diags.length,
        first: { line: pos.line + 1, message: ts.flattenDiagnosticMessageText(d.messageText, ' ') },
      });
    }

    // Layer 3: AST correctness gate (generated dirs only).
    if (generated) {
      // Re-use the sf already created above (parse=true gives a full AST).
      visitNode(sf, sf, file, findings);
    }
  }

  const errorCount = findings.filter((f) => f.severity === 'error').length + parseFailures.length;
  const warnCount  = findings.filter((f) => f.severity === 'warn').length;

  const floatingPromises = findings.filter((f) => f.rule === 'floating-promise').length;
  const deadExpressions  = findings.filter((f) => f.rule === 'dead-expression').length;
  const emptyCatches     = findings.filter((f) => f.rule === 'empty-catch').length;
  const doubleAwaits     = findings.filter((f) => f.rule === 'double-await').length;

  const clean = errorCount === 0 && floatingPromises === 0;

  return {
    findings, parseFailures,
    errorCount, warnCount,
    filesScanned,
    floatingPromises, deadExpressions, emptyCatches, doubleAwaits,
    clean,
  };
}
