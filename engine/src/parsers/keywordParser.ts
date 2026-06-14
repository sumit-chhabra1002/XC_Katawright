import type { KatalonKeywordClass, KatalonKeywordMethod } from '../types/index.js';
import { stripBlockComments, splitArgs } from './groovyLex.js';

/**
 * Parse a custom keyword class (`Keywords/**.groovy`).
 *
 * We extract: package, imports, class name, fields, and every `@Keyword`-annotated method
 * with its full body (via brace matching). Method bodies are kept raw — the generator
 * decides whether a method maps cleanly to TS or becomes a Copilot TODO.
 */
export function parseKeywordClass(sourcePath: string, content: string): KatalonKeywordClass {
  const src = stripBlockComments(content);

  const packageName = (src.match(/^\s*package\s+([\w.]+)/m)?.[1] ?? '').trim();
  const imports = [...src.matchAll(/^\s*import\s+(?:static\s+)?([\w.*]+)(?:\s+as\s+\w+)?/gm)].map((m) => m[1]);
  const classMatch = src.match(/\bclass\s+(\w+)/);
  const simpleName = classMatch?.[1] ?? sourcePath.replace(/\\/g, '/').split('/').pop()?.replace(/\.groovy$/, '') ?? 'Keyword';
  const className = packageName ? `${packageName}.${simpleName}` : simpleName;

  const methods = extractKeywordMethods(src);
  const fields = extractFields(src);

  return {
    className,
    packageName,
    sourcePath,
    imports,
    fields,
    methods,
    raw: content,
  };
}

/**
 * Extract every method in the class (not just `@Keyword`-annotated ones): public callable
 * keywords AND internal helpers, since test scripts call both. We match method headers of
 * the forms `def name(...)`, `<Type> name(...)`, with optional modifiers, then capture the
 * body via brace matching. A method is flagged `isKeyword` when a `@Keyword` annotation
 * precedes it within the preceding ~120 chars.
 */
function extractKeywordMethods(src: string): KatalonKeywordMethod[] {
  const out: KatalonKeywordMethod[] = [];
  // header: optional modifiers, then `def name(` OR `<returnType> name(`
  const headerRe =
    /(?:^|\n)[ \t]*(?:(?:public|private|protected|static|final|synchronized)\s+)*(def|[\w.<>\[\],]+)\s+(\w+)\s*\(([^)]*)\)\s*(?:throws\s+[\w.,\s]+)?\{/g;
  let m: RegExpExecArray | null;
  while ((m = headerRe.exec(src)) !== null) {
    const rawReturn = m[1].trim();
    const name = m[2];
    // skip control-flow keywords that look like methods (if/for/while/switch/catch)
    if (['if', 'for', 'while', 'switch', 'catch', 'synchronized'].includes(name)) continue;
    if (['if', 'for', 'while', 'switch', 'catch'].includes(rawReturn)) continue;
    const paramStr = m[3];
    const braceIndex = src.indexOf('{', m.index + m[0].length - 1);
    const body = matchBraces(src, braceIndex);
    const params = paramStr.trim() ? splitArgs(paramStr).map((p) => p.trim()) : [];
    const preceding = src.slice(Math.max(0, m.index - 120), m.index);
    out.push({
      name,
      params,
      returnType: rawReturn === 'def' ? 'any' : rawReturn,
      body: body.inner,
      raw: src.slice(m.index, body.end + 1),
      isKeyword: /@Keyword\b/.test(preceding),
    });
  }
  return out;
}

/** Given the index of an opening `{`, return the inner body and the index of the matching `}`. */
function matchBraces(src: string, openIndex: number): { inner: string; end: number } {
  let depth = 0;
  let inString: string | null = null;
  for (let i = openIndex; i < src.length; i++) {
    const c = src[i];
    if (inString) {
      if (c === '\\') {
        i++;
        continue;
      }
      if (c === inString) inString = null;
      continue;
    }
    if (c === "'" || c === '"') {
      inString = c;
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return { inner: src.slice(openIndex + 1, i), end: i };
    }
  }
  return { inner: src.slice(openIndex + 1), end: src.length - 1 };
}

/** Capture class-level field declarations (rough; for the migration report + helper porting). */
function extractFields(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(/^\s*(?:public|private|protected)\s+(?:static\s+)?[\w<>\[\].]+\s+\w+\s*(?:=.*)?$/gm)) {
    out.push(m[0].trim());
  }
  return out;
}
