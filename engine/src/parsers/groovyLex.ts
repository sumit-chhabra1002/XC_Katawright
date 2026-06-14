/**
 * Lightweight Groovy lexing helpers.
 *
 * A full Groovy AST is overkill: Katalon test scripts and keyword classes use a small,
 * regular subset (keyword calls, callTestCase, assignments, standard control flow). These
 * helpers give the parsers what they need — string-aware comment stripping, top-level
 * comma splitting, and assembly of multi-line statements into single "logical lines" —
 * without a heavyweight grammar.
 */

/** Remove `/* *​/` block comments while preserving line count (so reported lines stay accurate). */
export function stripBlockComments(src: string): string {
  let out = '';
  let i = 0;
  let inString: string | null = null;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (inString) {
      out += c;
      if (c === '\\') {
        out += src[i + 1] ?? '';
        i += 2;
        continue;
      }
      if (c === inString) inString = null;
      i++;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      inString = c;
      out += c;
      i++;
      continue;
    }
    if (c === '/' && n === '*') {
      // replace comment body with spaces/newlines to keep offsets & line numbers
      let j = i + 2;
      while (j < src.length && !(src[j] === '*' && src[j + 1] === '/')) j++;
      const chunk = src.slice(i, j + 2);
      out += chunk.replace(/[^\n]/g, ' ');
      i = j + 2;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/** Strip a trailing `// line comment` from a single line (string-aware). */
export function stripLineComment(line: string): string {
  let inString: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inString) {
      if (c === '\\') {
        i++;
        continue;
      }
      if (c === inString) inString = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      inString = c;
      continue;
    }
    if (c === '/' && line[i + 1] === '/') return line.slice(0, i);
  }
  return line;
}

/** A logical statement assembled from one or more physical lines. */
export interface LogicalLine {
  /** Space-joined form — used for classification regexes that assume a single line. */
  text: string;
  /** Newline-preserved form — used when a statement must be re-parsed (closures, exec blocks). */
  raw: string;
  /** 1-based line number of the first physical line. */
  line: number;
}

/**
 * Assemble physical lines into logical lines. Continuation is detected when `()` or `[]`
 * are unbalanced at end of a physical line (multi-line argument lists / maps), or when a
 * line ends with an operator/comma/dot. Braces `{}` are treated as block delimiters and
 * left on their own logical lines so control-flow can be detected.
 */
/**
 * Convert Groovy triple-quoted strings to TypeScript template literals BEFORE line assembly —
 * they span lines and contain quotes/JS that would otherwise wreck the lexer.
 *   '''...'''  (no interpolation in Groovy)  -> `...`  with `${` escaped to `\${`
 *   """..."""  (GString interpolation)       -> `...`  keeping `${...}`
 *   ''''/''''''/"""" (empty/degenerate runs)  -> '' / ""
 * Newlines inside the literal are replaced with \n so the result stays on one logical line.
 */
export function normalizeTripleQuotes(src: string): string {
  // collapse degenerate empty runs first (e.g. the converter's `''''` from an empty heredoc)
  let s = src.replace(/''''''/g, "''").replace(/""""""/g, '""').replace(/''''/g, "''").replace(/""""/g, '""');
  let out = '';
  let i = 0;
  while (i < s.length) {
    const triple = s.startsWith("'''", i) ? "'''" : s.startsWith('"""', i) ? '"""' : null;
    if (triple) {
      const j = s.indexOf(triple, i + 3);
      if (j === -1) { out += '``'; i += 3; continue; }
      let content = s.slice(i + 3, j).replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\r?\n/g, '\\n');
      if (triple === "'''") content = content.replace(/\$\{/g, '\\${'); // no interpolation for single-quoted heredoc
      out += '`' + content + '`';
      i = j + 3;
      continue;
    }
    // copy a normal single/double quoted string verbatim so an inner triple isn't misread
    const c = s[i];
    if (c === "'" || c === '"') {
      let k = i + 1;
      while (k < s.length) { if (s[k] === '\\') { k += 2; continue; } if (s[k] === c) { k++; break; } if (s[k] === '\n') break; k++; }
      out += s.slice(i, k);
      i = k;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

export function toLogicalLines(src: string): LogicalLine[] {
  const noBlock = stripBlockComments(normalizeTripleQuotes(src));
  const physical = noBlock.split(/\r?\n/);
  const out: LogicalLine[] = [];
  let buf = '';
  let rawBuf = '';
  let startLine = 0;
  let paren = 0;
  let bracket = 0;

  const depthScan = (s: string) => {
    let inString: string | null = null;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (inString) {
        if (c === '\\') {
          i++;
          continue;
        }
        if (c === inString) inString = null;
        continue;
      }
      if (c === "'" || c === '"' || c === '`') {
        inString = c;
        continue;
      }
      if (c === '(') paren++;
      else if (c === ')') paren--;
      else if (c === '[') bracket++;
      else if (c === ']') bracket--;
    }
  };

  for (let idx = 0; idx < physical.length; idx++) {
    const rawLine = stripLineComment(physical[idx]);
    const trimmed = rawLine.trim();
    if (buf === '') {
      if (trimmed === '') continue;
      startLine = idx + 1;
      buf = trimmed;
      rawBuf = rawLine;
    } else {
      buf += ' ' + trimmed;
      rawBuf += '\n' + rawLine;
    }
    depthScan(rawLine);

    // NOTE: a trailing `:` is excluded so `case 'X':` / `default:` labels terminate the line;
    // a trailing `?` DOES continue (multi-line ternary). We also look ahead: if the next
    // non-empty line *starts* with a continuation token (`?`, `:`, `.`, an operator, `)`/`]`),
    // the current line is part of a multi-line expression (ternary / method chain) and must not
    // flush yet.
    let nextStart = '';
    for (let j = idx + 1; j < physical.length; j++) { const t = stripLineComment(physical[j]).trim(); if (t) { nextStart = t; break; } }
    const nextIsContinuation = /^([?:.)\]*/&|]|&&|\|\||==|!=|<=|>=|\?\.)/.test(nextStart);
    // Allman-style brace: a header line ending with `)` (method def / if / for / while / catch)
    // whose `{` sits on the *next* physical line. Merge so the header is recognised with its brace
    // instead of leaking as a bare `def String foo(...)` (which is invalid TS).
    const nextIsOpenBrace = /^\{/.test(nextStart) && (/\)$/.test(trimmed) || /=>\s*$/.test(trimmed));
    // A trailing single `+`/`-` continues; `++`/`--` do NOT (they are complete statements).
    const trailingArith = /(?<![+\-])[+\-]$/.test(trimmed);
    const endsContinuation =
      /[,.*/&|?]$/.test(trimmed) || trailingArith || /(=|&&|\|\||=>)$/.test(trimmed) || /\b(extends|implements)$/.test(trimmed) || nextIsContinuation || nextIsOpenBrace;
    if (paren <= 0 && bracket <= 0 && !endsContinuation) {
      out.push({ text: buf.trim(), raw: rawBuf.replace(/^\s+/, ''), line: startLine });
      buf = '';
      rawBuf = '';
      paren = 0;
      bracket = 0;
    }
  }
  if (buf.trim()) out.push({ text: buf.trim(), raw: rawBuf.replace(/^\s+/, ''), line: startLine });
  return out;
}

/** Split a comma-separated argument string at top level, respecting (), [], {}, and strings. */
export function splitArgs(argStr: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  let inString: string | null = null;
  for (let i = 0; i < argStr.length; i++) {
    const c = argStr[i];
    if (inString) {
      cur += c;
      if (c === '\\') {
        cur += argStr[i + 1] ?? '';
        i++;
        continue;
      }
      if (c === inString) inString = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      inString = c;
      cur += c;
      continue;
    }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    if (c === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Extract the argument substring inside the FIRST top-level `(...)` of a call expression. */
export function extractCallArgs(expr: string, afterIndex = 0): string | null {
  const open = expr.indexOf('(', afterIndex);
  if (open === -1) return null;
  let depth = 0;
  let inString: string | null = null;
  for (let i = open; i < expr.length; i++) {
    const c = expr[i];
    if (inString) {
      if (c === '\\') {
        i++;
        continue;
      }
      if (c === inString) inString = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      inString = c;
      continue;
    }
    if (c === '(') depth++;
    else if (c === ')') {
      depth--;
      if (depth === 0) return expr.slice(open + 1, i);
    }
  }
  return null;
}

/** Pull the first single/double quoted string literal out of an expression. */
export function firstStringLiteral(expr: string): string | null {
  const m = expr.match(/'([^']*)'|"([^"]*)"/);
  if (!m) return null;
  return m[1] !== undefined ? m[1] : m[2] ?? null;
}
