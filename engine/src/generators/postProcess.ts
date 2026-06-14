/**
 * Post-process generated TS body lines to convert Groovy-style `switch` blocks into if/else
 * chains. Groovy switch supports things invalid in a TS `switch`: list-literal cases
 * (`case ['A','B']:` → membership test) and bare lexical declarations in a case body. Rewriting
 * to if/else makes all of them valid, runnable TypeScript. Each Katalon case is treated as an
 * independent branch (matching the common "case … break" usage; no fall-through).
 */

function codeBraceDelta(line: string): number {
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

let SW = 0;

export function convertSwitchBlocks(lines: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*)switch\s*\((.+)\)\s*\{\s*$/);
    if (!m) { out.push(lines[i]); continue; }

    const indent = m[1];
    const subj = m[2].trim();
    // find matching close brace
    let depth = 1, j = i + 1;
    for (; j < lines.length && depth > 0; j++) {
      depth += codeBraceDelta(lines[j]);
      if (depth === 0) break;
    }
    const inner = lines.slice(i + 1, j); // body lines between switch { and its }
    const converted = convertOneSwitch(indent, subj, convertSwitchBlocks(inner));
    out.push(...converted);
    i = j; // skip past the closing brace
  }
  return out;
}

function convertOneSwitch(indent: string, subj: string, inner: string[]): string[] {
  const sw = `__sw${SW++}`;
  // Tolerate `case X:`, `case (X):`, and `case(X):` (no space) — Groovy/transpile produce all.
  const caseRe = /^\s*(case\b\s*(.+?)|default)\s*:\s*(.*)$/;
  // group inner lines into branches keyed by their case condition(s)
  type Branch = { conds: string[]; isDefault: boolean; body: string[] };
  const branches: Branch[] = [];
  let cur: Branch | null = null;
  for (const line of inner) {
    const cm = line.match(caseRe);
    if (cm) {
      const isDefault = cm[1].trim() === 'default';
      const label = isDefault ? '' : cm[2].trim();
      // consecutive case labels with empty bodies fall through -> share a branch
      if (cur && cur.body.length === 0 && !isDefault && !cur.isDefault) {
        cur.conds.push(cond(sw, label));
      } else {
        cur = { conds: isDefault ? [] : [cond(sw, label)], isDefault, body: [] };
        branches.push(cur);
      }
      const trailing = cm[3].trim();
      if (trailing) cur.body.push(indent + '  ' + trailing);
      continue;
    }
    if (/^\s*break\s*;?\s*$/.test(line)) continue; // drop switch breaks
    if (cur) cur.body.push(line);
    // lines before any case (rare) are dropped
  }

  // Emit all non-default branches as if/else-if, then a SINGLE merged `default` as the final
  // `else` (Groovy allows multiple/midway defaults; an if/else chain permits exactly one, last).
  const nonDef = branches.filter((b) => !b.isDefault);
  const defBody = branches.filter((b) => b.isDefault).flatMap((b) => b.body);
  const res: string[] = [`${indent}{`, `${indent}  const ${sw} = ${subj};`];
  let first = true;
  for (const b of nonDef) {
    res.push(`${indent}  ${first ? 'if' : 'else if'} (${b.conds.join(' || ')}) {`);
    res.push(...b.body);
    res.push(`${indent}  }`);
    first = false;
  }
  if (defBody.length) {
    res.push(first ? `${indent}  {` : `${indent}  else {`);
    res.push(...defBody);
    res.push(`${indent}  }`);
  }
  res.push(`${indent}}`);
  return res;
}

function cond(sw: string, label: string): string {
  // list-literal case -> membership; otherwise strict equality
  if (/^\[.*\]$/.test(label)) return `${label}.includes(${sw})`;
  return `${sw} === ${label}`;
}

/**
 * TypeScript requires every try block to have a catch or finally clause. Groovy allows bare
 * `try { }` (exception swallowing without catch) which is a syntax error in TS. This pass finds
 * `try {` openers whose matching `}` is not followed by catch/finally and inserts an empty catch.
 *
 * Uses indent-based matching (reliable for well-formatted generated code): the `}` that closes
 * the try body shares the same indentation as the `try` keyword. If that line is `} catch/finally`,
 * the try already has a handler and nothing is inserted.
 */
export function addMissingCatch(lines: string[]): string[] {
  const insertions: Array<{ after: number; catchLine: string }> = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trimStart();
    if (!/^try\s*\{/.test(trimmed)) continue;
    const indent = lines[i].slice(0, lines[i].length - trimmed.length);

    // Find the first } at EXACTLY the same indent (generated code is consistently indented).
    // If it's "} catch/finally", the try already has a handler.
    let closeIdx = -1;
    let alreadyHandled = false;
    for (let j = i + 1; j < lines.length; j++) {
      const jt = lines[j].trimStart();
      const jIndent = lines[j].slice(0, lines[j].length - jt.length);
      if (jIndent !== indent) continue; // deeper or shallower — not our close brace
      if (/^\}\s*(catch|finally)\b/.test(jt)) { alreadyHandled = true; break; }
      if (/^\}\s*$/.test(jt) || /^\}\s+\/\//.test(jt)) { closeIdx = j; break; }
    }
    if (alreadyHandled || closeIdx === -1) continue;

    // Check if the next non-empty line after the close is catch or finally.
    let k = closeIdx + 1;
    while (k < lines.length && !lines[k].trim()) k++;
    const next = k < lines.length ? lines[k].trimStart() : '';
    const hasCatchOrFinally = /^(catch|finally)\b/.test(next) || /^\}\s*(catch|finally)\b/.test(next);
    if (!hasCatchOrFinally) {
      insertions.push({ after: closeIdx, catchLine: `${indent}catch (e: any) {}` });
    }
  }

  // Apply in reverse so indices stay valid.
  const result = [...lines];
  for (let k = insertions.length - 1; k >= 0; k--) {
    result.splice(insertions[k].after + 1, 0, insertions[k].catchLine);
  }
  return result;
}

/**
 * TypeScript only allows one catch clause per try. Groovy allows multiple catch clauses
 * (multi-catch), which the converter faithfully emits as separate `} catch (e) {` blocks.
 * This pass merges consecutive catch blocks at the same indentation level into a single
 * catch, preserving all body lines. Uses an indent-based stack so nested try/catch inside
 * a catch body are handled correctly without being treated as duplicates.
 */
export function mergeMultiCatch(lines: string[]): string[] {
  const result: string[] = [];
  // Stack of indents for currently-open catch blocks
  const catchStack: string[] = [];

  for (const line of lines) {
    const trimmed = line.trimStart();
    const indent = line.slice(0, line.length - trimmed.length);

    if (/^\}\s*catch\s*\(/.test(trimmed)) {
      const top = catchStack.length > 0 ? catchStack[catchStack.length - 1] : null;
      if (top !== null && indent === top) {
        // Duplicate catch at the same level — skip the header; its body merges into the
        // current catch block (which stays open until the matching closing brace below).
        continue;
      }
      catchStack.push(indent);
    } else if (trimmed === '}' && catchStack.length > 0 && indent === catchStack[catchStack.length - 1]) {
      catchStack.pop();
    } else if (/^\}\s*finally\s*\{/.test(trimmed) && catchStack.length > 0 && indent === catchStack[catchStack.length - 1]) {
      // finally closes the preceding catch at this indent level
      catchStack.pop();
    }

    result.push(line);
  }
  return result;
}
