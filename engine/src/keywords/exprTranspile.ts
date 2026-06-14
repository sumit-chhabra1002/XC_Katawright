import { extractCallArgs, splitArgs, firstStringLiteral } from '../parsers/groovyLex.js';

/** Return true if character position `pos` in `s` falls inside a string literal. */
function isInStringAt(s: string, pos: number): boolean {
  let inStr: string | null = null;
  for (let i = 0; i < pos; i++) {
    const c = s[i];
    if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
    if (c === "'" || c === '"' || c === '`') inStr = c;
  }
  return inStr !== null;
}

/**
 * Transpile a Groovy expression (as it appears in a Katalon step argument or RHS) into an
 * equivalent TypeScript expression for the generated framework.
 *
 * Conventions in the generated code that this relies on:
 *   - `repo`  : the generated Object Repository resolver -> `repo.find(name, params?)` => Locator
 *   - `G`     : the generated global-variables object
 *   - `data`  : the current test-data row accessor (when present)
 *
 * The transpiler is deliberately conservative: it rewrites the constructs we can prove are
 * equivalent (findTestObject, GlobalVariable, GStrings, .equals, list/Keys) and otherwise
 * passes the text through. Anything it cannot confidently rewrite is still valid input to a
 * later "needs Copilot" decision by the caller.
 */
export function transpileExpr(expr: string): string {
  let s = expr.trim();
  if (s === '') return '';

  // findTestObject('X', [..]) -> repo.find('X', {..})
  s = rewriteFindTestObject(s);

  // GlobalVariable.X -> G.X
  s = s.replace(/\bGlobalVariable\.(\w+)/g, 'G.$1');

  // internal.GlobalVariable / CustomKeywords leftovers
  s = s.replace(/\binternal\.GlobalVariable\./g, 'G.');

  // CustomKeywords.'pkg.Class.method'(  ->  className.method(   (instance auto-declared in flow)
  s = s.replace(/CustomKeywords\.\s*['"]([\w.]+)['"]\s*\(/g, (_full, fqn: string) => {
    const parts = fqn.split('.');
    const method = parts.pop()!;
    const cls = parts.pop()!;
    return `${cls.charAt(0).toLowerCase() + cls.slice(1)}.${method}(`;
  });

  // findTestData(anything) -> TestData.find(anything)   (signature-compatible rename)
  s = s.replace(/\bfindTestData\(/g, 'TestData.find(');

  // Katalon's internal WebUiCommonHelper.findWebElement(locator, timeout) returns a Selenium
  // WebElement — undefined at runtime here (it's an ambient `any`), so any call throws TypeError.
  // It is almost always used as `.findWebElement(LOC, T).isDisplayed()` inside an if-condition.
  // Map to the Playwright locator + a boolean visibility query so the condition actually works.
  s = rewriteWebUiCommonHelper(s);

  // WebUI.* / WS.* used inside an expression (e.g. an `if (...)` condition) -> awaited kw/api
  // call. verify*/wait* map to boolean queries so they read naturally as conditions.
  s = rewriteNamespaceCallsInExpr(s);

  // a.equalsIgnoreCase(b) -> eqIgnoreCase(a, b)  (runtime helper, preserves caseless semantics)
  s = rewriteBinaryMethod(s, 'equalsIgnoreCase', 'eqIgnoreCase');

  // Groovy GString "...${expr}..." -> TS template literal `...${expr}...`
  s = groovyStringToTemplate(s);

  // Groovy collection closures in expressions: coll.collect { x -> e } -> coll.map((x) => e)
  s = convertClosuresToArrows(s);

  // a.equals(b) -> eq(a, b)  (boolean helper; avoids boolean/string comparison type errors)
  s = rewriteBinaryMethod(s, 'equals', 'eq');

  // Groovy Elvis operator `a ?: b` -> `a ?? b` (must run before generic processing; the
  // ternary `a ? b : c` is left intact because it has a value between `?` and `:`).
  s = s.replace(/\?\s*:/g, ' ?? ');

  // normalize common Groovy stdlib idioms so the result is valid TS
  s = normalizeGroovyApi(s);

  // Keys.ENTER etc. -> 'Enter' style handled by Kw.sendKeys; leave Keys.* as-is for runtime map
  return s.trim();
}

const CLOSURE_METHOD_MAP: Record<string, string> = {
  collect: 'map', each: 'forEach', findAll: 'filter', find: 'find', any: 'some', every: 'every', grep: 'filter',
};

/**
 * Convert Groovy collection closures used in expressions into JS arrow-function calls:
 * `coll.collect { x -> x.trim() }` -> `coll.map((x) => x.trim())`. The closure param is captured
 * so it is no longer an undefined identifier; single-expression bodies become arrow expressions,
 * multi-statement bodies are wrapped in a block.
 */
export function convertClosuresToArrows(s: string): string {
  let out = s;
  let guard = 0;
  const re = /\.(collect|each|findAll|find|any|every|grep)\s*\{/;
  while (guard++ < 60) {
    const m = re.exec(out);
    if (!m) break;
    const braceOpen = m.index + m[0].length - 1;
    // balanced-brace match for the closure
    let depth = 0, inStr: string | null = null, end = -1;
    for (let i = braceOpen; i < out.length; i++) {
      const c = out[i];
      if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
      if (c === "'" || c === '"' || c === '`') { inStr = c; continue; }
      if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    if (end === -1) break;
    let inner = out.slice(braceOpen + 1, end).trim();
    let param = 'it';
    const arrow = inner.match(/^([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*->/);
    if (arrow) { param = arrow[1].trim(); inner = inner.slice(inner.indexOf('->') + 2).trim(); }
    const jsMethod = CLOSURE_METHOD_MAP[m[1]];
    const body = /[;\n]/.test(inner) ? `{ ${inner} }` : inner;
    const replacement = `.${jsMethod}((${param}) => ${body})`;
    out = out.slice(0, m.index) + replacement + out.slice(end + 1);
  }
  return out;
}

/** Rewrite Groovy stdlib calls that have no direct TS equivalent into valid TS. */
export function normalizeGroovyApi(s: string): string {
  let out = s;
  // exception constructors -> Error
  out = out.replace(/\bnew\s+(?:IllegalArgumentException|IllegalStateException|RuntimeException|Exception|Throwable)\s*\(/g, 'new Error(');
  // Java boxed parsing -> Number(...) ; String.valueOf(x) -> String(x)
  out = out.replace(/\b(?:Double|Float|Long|Integer|Short|Byte)\.parse\w+\s*\(/g, 'Number(');
  out = out.replace(/\b(?:Integer|Long|Double|Float)\.valueOf\s*\(/g, 'Number(');
  out = out.replace(/\bString\.valueOf\s*\(/g, 'String(');
  // Math/Boolean stay as-is (valid in TS)
  // receiver.toInteger()/toLong()/toDouble()/toFloat() -> Number(receiver)
  out = rewriteReceiverMethod(out, /to(?:Integer|Long|Double|Float|BigDecimal)/, (recv) => `Number(${recv})`);
  // Selenium WebElement reads -> Playwright Locator equivalents
  out = out.replace(/\.getText\(\)/g, '.textContent()');
  // java.io.File -> JavaFile shim (avoids clash with the DOM File type)
  out = out.replace(/\bnew\s+File\s*\(/g, 'new JavaFile(');
  // Groovy/Java .contains() -> JS .includes() (works for strings and arrays)
  out = out.replace(/\.contains\(/g, '.includes(');
  // strip Java long-literal L suffix: 100000000000L -> 100000000000
  out = out.replace(/\b(\d+)L\b/g, '$1');
  // Groovy empty map literal [:]  ->  {}
  out = out.replace(/\[:\]/g, '{}');
  // Java package prefix in method calls: java.util.Arrays -> Arrays (shim handles the rest)
  out = out.replace(/\bjava\.(?:util|lang|io)\./g, '');
  // instanceof List / instanceof ArrayList -> Array.isArray(x)  (rewrite via receiver)
  // Note: handled as a suffix so chained calls work.
  out = out.replace(/\binstanceof\s+(?:List|ArrayList|Collection)\b/g, 'instanceof Array /* Array.isArray() preferred */');
  out = out.replace(/\binstanceof\s+(?:Map|HashMap|LinkedHashMap)\b/g, 'instanceof Object /* check: typeof x === "object" && !Array.isArray(x) */');
  // Groovy range-slice: arr[n..-1] -> arr.slice(n)  (from index n to end)
  //                     arr[n..-k] -> arr.slice(n, -(k-1))  (k >= 2, to k-1 from end)
  out = out.replace(/\[(\d+)\.\.-(\d+)\]/g, (_m, s, e) => Number(e) === 1 ? `.slice(${s})` : `.slice(${s}, -${Number(e) - 1})`);
  // strip Java primitive casts: `(long) x`, `(int) y`, `(String) z` -> `x` / `y` / `z`
  out = out.replace(/\((?:long|int|short|byte|double|float|boolean|char|String|Object)\)\s*/g, '');
  // strip Java class casts: `(JavascriptExecutor) driver`, `(List<String>) x` -> drop the cast
  out = out.replace(/\(\s*[A-Z][\w.]*(?:<[^>]*>)?(?:\s*\[\s*\])?\s*\)\s*(?=[A-Za-z_(])/g, '');
  // strip Groovy `x as long` / `x as Integer` casts
  out = out.replace(/\s+as\s+(?:long|int|short|byte|double|float|boolean|char|String|Object|Integer|Long|Double|Float|Boolean)\b/g, '');
  // Groovy print()/println() -> console.log()  (print(?:ln)? matches both)
  out = out.replace(/\bprint(?:ln)?\s*\(/g, 'console.log(');
  // Java Throwable.printStackTrace() -> console.error (valid JS; keeps diagnostic intent)
  out = out.replace(/\b(\w+)\.printStackTrace\(\)/g, 'console.error($1?.stack ?? $1)');
  // receiver.isEmpty() -> (receiver?.length === 0)
  out = rewriteReceiverMethod(out, /isEmpty/, (recv) => `(${recv}?.length === 0)`);
  // receiver.size() -> (receiver?.length)
  out = rewriteReceiverMethod(out, /size/, (recv) => `(${recv}?.length)`);
  return out;
}

/**
 * Rewrite `<receiver>.<method>()` (no args) into `fn(receiver)`. The receiver is captured by
 * scanning BACKWARD with balanced bracket matching, so chained calls like
 * `categoryValue.trim().isEmpty()` capture the full `categoryValue.trim()` receiver instead of
 * just the trailing `)` (which a greedy character-class regex would mishandle).
 */
function rewriteReceiverMethod(s: string, methodRe: RegExp, build: (recv: string) => string): string {
  const marker = new RegExp(`\\.(?:${methodRe.source})\\(\\)`, 'g');
  let cur = s;
  let guard = 0;
  while (guard++ < 50) {
    marker.lastIndex = 0;
    const m = marker.exec(cur);
    if (!m) break;
    const dotIdx = m.index; // position of '.'
    const start = scanReceiverBackward(cur, dotIdx);
    const receiver = cur.slice(start, dotIdx);
    const replacement = build(receiver);
    cur = cur.slice(0, start) + replacement + cur.slice(dotIdx + m[0].length);
  }
  return cur;
}

/** Scan left from a `.method()` dot to the start of the receiver expression (balanced). */
function scanReceiverBackward(s: string, dotIdx: number): number {
  let i = dotIdx - 1;
  let depth = 0;
  let inStr: string | null = null;
  while (i >= 0) {
    const c = s[i];
    if (inStr) {
      if (c === inStr && s[i - 1] !== '\\') inStr = null;
      i--;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') { inStr = c; i--; continue; }
    if (c === ')' || c === ']') { depth++; i--; continue; }
    if (c === '(' || c === '[') {
      if (depth === 0) break; // unbalanced opener => receiver starts after it
      depth--;
      i--;
      continue;
    }
    if (depth === 0 && !/[\w$.]/.test(c)) break; // operator/space => receiver boundary
    i--;
  }
  return i + 1;
}

/**
 * Rewrite `receiver.method(arg)` into `fn(receiver, arg)` using balanced-paren matching, so
 * caseless string comparisons keep their semantics via a runtime helper.
 */
function rewriteBinaryMethod(s: string, method: string, fn: string): string {
  const needle = '.' + method + '(';
  let out = s;
  let guard = 0;
  while (out.includes(needle) && guard++ < 50) {
    const at = out.indexOf(needle);
    // capture the full receiver via balanced backward scan (handles chained calls like
    // `x.getName().equals(y)` -> receiver `x.getName()`)
    const start = scanReceiverBackward(out, at);
    const receiver = out.slice(start, at);
    const argsInner = extractCallArgs(out, at + method.length); // from the '('
    if (argsInner === null) break;
    const callEnd = out.indexOf(argsInner, at) + argsInner.length + 1;
    out = out.slice(0, start) + `${fn}(${receiver}, ${argsInner})` + out.slice(callEnd);
  }
  return out;
}

/** Map a WebUI keyword used in an expression to its boolean/awaited kw equivalent. */
const WEBUI_EXPR_MAP: Record<string, string> = {
  verifyElementVisible: 'isVisible', verifyElementPresent: 'isPresent', verifyElementClickable: 'isClickable',
  verifyElementChecked: 'isCheckedNow', verifyElementNotVisible: 'isVisible' /* negated below */,
  verifyElementNotPresent: 'isPresent' /* negated */, verifyElementNotChecked: 'isCheckedNow' /* negated */,
  waitForElementVisible: 'isVisible', waitForElementPresent: 'isPresent', waitForElementClickable: 'isClickable',
  waitForElementNotVisible: 'isVisible', waitForElementNotPresent: 'isPresent',
};

/**
 * Rewrite `WebUI.<m>(...)` / `WS.<m>(...)` occurrences that sit inside an expression into
 * awaited runtime calls: `(await kw.<m'>(...))`. FailureHandling args are dropped. This is what
 * makes `if (WebUI.verifyElementVisible(obj, FailureHandling.OPTIONAL))` valid, runnable TS.
 */
function rewriteNamespaceCallsInExpr(s: string): string {
  let out = s;
  for (const ns of ['WebUI', 'WS']) {
    let guard = 0;
    while (guard++ < 50) {
      const re = new RegExp(`\\b${ns}\\.(\\w+)\\s*\\(`);
      const m = re.exec(out);
      if (!m) break;
      const callStart = m.index + m[0].length - 1; // at '('
      const inner = extractCallArgs(out, callStart);
      if (inner === null) break;
      // fullEnd = one past the closing ')'. Formula: callStart(at '(') + 1(inner starts) +
      // inner.length + 1(past ')') = callStart + inner.length + 2.
      // Using indexOf was off-by-one when inner==='' (empty args like getWindowIndex()).
      const fullEnd = callStart + inner.length + 2;
      const args = splitArgs(inner).filter((a) => !/FailureHandling\./.test(a)).map((a) => transpileExpr(a));
      const method = m[1];
      let repl: string;
      if (ns === 'WebUI') {
        const mapped = WEBUI_EXPR_MAP[method];
        if (mapped) {
          const neg = /Not(Visible|Present|Checked)/.test(method) ? '!' : '';
          repl = `(${neg}await kw.${mapped}(${args.join(', ')}))`;
        } else {
          repl = `(await kw.${method}(${args.join(', ')}))`;
        }
      } else {
        repl = `(await api.${method}(${args.join(', ')}))`;
      }
      out = out.slice(0, m.index) + repl + out.slice(fullEnd);
    }
  }
  return out;
}

/**
 * Rewrite Katalon's `WebUiCommonHelper.findWebElement(locator, timeout)` (and the common
 * `.isDisplayed()` / `.isEnabled()` chains on it) into Playwright equivalents:
 *   WebUiCommonHelper.findWebElement(LOC, T).isDisplayed()  ->  (await kw.isVisible(LOC))
 *   WebUiCommonHelper.findWebElement(LOC, T).isEnabled()    ->  (await kw.isEnabled(LOC))
 *   WebUiCommonHelper.findWebElement(LOC, T)                ->  (LOC)   // the Locator itself
 * The first arg is the locator (already a repo.find(...) Locator after earlier rewriting).
 */
function rewriteWebUiCommonHelper(s: string): string {
  let out = s;
  let guard = 0;
  const needle = 'WebUiCommonHelper.findWebElement';
  while (out.includes(needle) && guard++ < 50) {
    const at = out.indexOf(needle);
    if (isInStringAt(out, at)) break; // needle inside a string literal — leave untouched
    const parenAt = at + needle.length; // position of '('
    const inner = extractCallArgs(out, parenAt);
    if (inner === null) break;
    const callEnd = out.indexOf(inner, parenAt) + inner.length + 1; // just past ')'
    const loc = (splitArgs(inner)[0] ?? '').trim();
    // Look at the method chained immediately after the call.
    const rest = out.slice(callEnd);
    const chain = rest.match(/^\s*\.\s*(isDisplayed|isEnabled|isSelected)\s*\(\s*\)/);
    let repl: string;
    let consumeEnd = callEnd;
    if (chain) {
      const fn = chain[1] === 'isEnabled' ? 'isEnabled' : 'isVisible'; // isSelected ~ isVisible/checked
      repl = `(await kw.${fn}(${loc}))`;
      consumeEnd = callEnd + chain[0].length;
    } else {
      repl = `(${loc})`;
    }
    out = out.slice(0, at) + repl + out.slice(consumeEnd);
  }
  return out;
}

/** Rewrite every findTestObject(...) call into repo.find(...). */
function rewriteFindTestObject(s: string): string {
  let out = '';
  let idx = 0;
  while (true) {
    const at = s.indexOf('findTestObject', idx);
    if (at === -1) {
      out += s.slice(idx);
      break;
    }
    out += s.slice(idx, at);
    const inner = extractCallArgs(s, at + 'findTestObject'.length);
    if (inner === null) {
      out += s.slice(at);
      break;
    }
    const args = splitArgs(inner);
    const name = firstStringLiteral(args[0] ?? '') ?? '';
    let repl = `repo.find('${name.replace(/'/g, "\\'")}'`;
    if (args[1] && args[1].trim().startsWith('[')) {
      repl += `, ${groovyMapToObject(args[1].trim())}`;
    }
    repl += ')';
    out += repl;
    // advance past the whole findTestObject(...) call
    const callEnd = s.indexOf(inner, at) + inner.length + 1; // +1 for closing paren
    idx = callEnd;
  }
  return out;
}

/** Convert a Groovy map literal `[('k'):v, 'k2':v2]` to a TS object `{ k: v, k2: v2 }`. */
export function groovyMapToObject(map: string): string {
  const body = map.trim().replace(/^\[/, '').replace(/\]$/, '').trim();
  if (body === '' || body === ':') return '{}';
  const pairs = splitArgs(body);
  const parts: string[] = [];
  for (const p of pairs) {
    const m = p.match(/^\(?\s*('[^']*'|"[^"]*"|\w+)\s*\)?\s*:\s*(.+)$/s);
    if (!m) continue;
    let key = m[1].replace(/^['"]|['"]$/g, '');
    const val = transpileExpr(m[2].trim());
    parts.push(`'${key.replace(/'/g, "\\'")}': ${val}`);
  }
  return `{ ${parts.join(', ')} }`;
}

/**
 * Convert Groovy double-quoted GStrings to TS template literals — quote-aware so double
 * quotes appearing INSIDE a single-quoted string (e.g. an XPath `[@id="x"]`) are left
 * untouched. A double-quoted GString with `${...}` becomes a template literal; a plain one
 * becomes a single-quoted TS string with inner single quotes escaped.
 */
export function groovyStringToTemplate(s: string): string {
  let out = '';
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '`') {
      // copy backtick template-literal region verbatim (already produced by triple-quote conversion)
      const start = i;
      i++;
      while (i < s.length) {
        if (s[i] === '\\') { i += 2; continue; }
        if (s[i] === '`') { i++; break; }
        i++;
      }
      out += s.slice(start, i);
      continue;
    }
    if (c === "'") {
      // copy single-quoted region verbatim (it is already a valid TS string literal)
      const start = i;
      i++;
      while (i < s.length) {
        if (s[i] === '\\') { i += 2; continue; }
        if (s[i] === "'") { i++; break; }
        i++;
      }
      out += s.slice(start, i);
      continue;
    }
    if (c === '"') {
      // read the double-quoted region
      i++;
      let inner = '';
      while (i < s.length) {
        if (s[i] === '\\') { inner += s[i] + (s[i + 1] ?? ''); i += 2; continue; }
        if (s[i] === '"') { i++; break; }
        inner += s[i];
        i++;
      }
      if (inner.includes('${')) {
        out += '`' + inner.replace(/`/g, '\\`') + '`';
      } else {
        out += `'${inner.replace(/'/g, "\\'")}'`;
      }
      continue;
    }
    out += c;
    i++;
  }
  return out;
}
