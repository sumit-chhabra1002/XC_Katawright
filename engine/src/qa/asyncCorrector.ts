/**
 * Post-processes generated TypeScript to fix async correctness issues:
 * 1. Collapses double-await: await (await expr) -> await expr
 * 2. Adds missing await to known-async expression statements
 *
 * Operates on raw file content (string), not the filesystem.
 * Returns { content: string, fixes: string[] } where fixes lists what was changed.
 */

export interface AsyncCorrectorResult {
  content: string;
  fixes: string[];  // human-readable list of what was auto-fixed
}

/** Collapse await (await expr) -> await expr, handling nested parens. */
export function collapseDoubleAwait(content: string): AsyncCorrectorResult {
  const fixes: string[] = [];
  let out = content;
  // Pattern: await ( await ... ) where inner await is the first non-whitespace after (
  // Use a line-by-line approach for safety
  const lines = out.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const original = lines[i];
    // Match: prefix + "await (" + optional-space + "await " + rest
    const m = original.match(/^(\s*(?:var|let|const|return)?\s*(?:[\w$]+\s*=\s*)?)await\s+\(\s*await\s+(.+)\)\s*(;?)\s*(\/\/.*)?$/);
    if (!m) continue;
    const prefix = m[1];
    const inner = m[2];
    const semi = m[3];
    const comment = m[4] || '';
    // Verify inner doesn't itself have unbalanced parens (i.e., the outer ) actually closes it)
    let depth = 0;
    for (const c of inner) { if (c === '(') depth++; else if (c === ')') depth--; }
    if (depth !== 0) continue; // outer ) closes something inside inner - skip
    lines[i] = prefix + 'await ' + inner + semi + (comment ? '  ' + comment : '');
    if (lines[i] !== original) fixes.push('double-await collapsed on line ' + (i + 1));
  }
  return { content: lines.join('\n'), fixes };
}

/** Add missing await to expression statements calling known-async methods. */
export function addMissingAwaits(content: string, fileName: string): AsyncCorrectorResult {
  const fixes: string[] = [];
  // Only apply to generated flows/ and utils/ files
  if (!fileName.startsWith('flows/') && !fileName.startsWith('utils/')) {
    return { content, fixes };
  }
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trimStart();
    const indent = lines[i].slice(0, lines[i].length - trimmed.length);
    // Skip: already awaited, assignments, declarations, control flow, comments
    if (/^(await|var |let |const |return |if |for |while |do |try |catch |throw |\/\/|\*|\/\*)/.test(trimmed)) continue;
    // Skip empty or pure comment lines
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('/*')) continue;
    // Match: expression statement that is a method call on a known-async receiver
    // Known async call patterns (these are always Promise-returning):
    const isAsyncCall = (
      // kw.* calls
      /^kw\.[a-zA-Z]/.test(trimmed) ||
      // page.* Playwright calls
      /^page\.(goto|click|fill|check|uncheck|hover|press|type|selectOption|waitFor|evaluate|screenshot|reload|goBack|goForward|waitForLoadState|waitForNavigation)\b/.test(trimmed) ||
      // repo.find(...).click() etc - locator action chains
      /^repo\.find\(.*\)\.[a-zA-Z]/.test(trimmed) ||
      // new ClassName(page, kw, repo).method() - keyword helper calls
      /^new [A-Z][\w]*\(page, kw, repo\)\./.test(trimmed) ||
      // Existing helper var calls: commonUtils.method(), click_AND_...method()
      /^[a-z][\w]*\.[a-z][\w]*(Text|Click|Check|Select|Verify|Wait|scroll|focus|send|upload|submit|set|clear)/.test(trimmed)
    );
    if (!isAsyncCall) continue;
    // Check the line ends as a statement (ends with ; or line ends without = before the call)
    if (!trimmed.endsWith(';') && !trimmed.match(/\);\s*(\/\/.*)?$/)) continue;
    lines[i] = indent + 'await ' + trimmed;
    fixes.push('added await on line ' + (i + 1) + ': ' + trimmed.slice(0, 80));
  }
  return { content: lines.join('\n'), fixes };
}

/** Run all async corrections on a file. */
export function correctAsync(fileName: string, content: string): AsyncCorrectorResult {
  const r1 = collapseDoubleAwait(content);
  const r2 = addMissingAwaits(r1.content, fileName);
  return { content: r2.content, fixes: [...r1.fixes, ...r2.fixes] };
}
