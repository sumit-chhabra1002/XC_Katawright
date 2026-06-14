/** Naming helpers shared by parsers and generators. Deterministic, no I/O. */

/** Strip a logical-name prefix like `Object Repository/` or `Test Cases/`. */
export function stripPrefix(logicalName: string, prefix: string): string {
  return logicalName.startsWith(prefix) ? logicalName.slice(prefix.length) : logicalName;
}

/** Turn arbitrary text into a safe camelCase TS identifier. */
export function toCamelCase(input: string): string {
  const cleaned = input
    .replace(/&/g, ' and ')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'item';
  const out = parts
    .map((p, i) => (i === 0 ? p.charAt(0).toLowerCase() + p.slice(1) : p.charAt(0).toUpperCase() + p.slice(1)))
    .join('');
  // identifiers cannot start with a digit
  return /^[0-9]/.test(out) ? '_' + out : out;
}

/** Turn arbitrary text into a safe PascalCase TS identifier. */
export function toPascalCase(input: string): string {
  const c = toCamelCase(input);
  return c.charAt(0).toUpperCase() + c.slice(1);
}

/** Derive a Page Object class name from an Object Repository folder. */
export function pageClassNameFromFolder(folder: string): string {
  if (!folder || folder === '.') return 'CommonPage';
  // Use the last path segment, e.g. `Add Additional E&P Details` -> `AddAdditionalEPDetailsPage`
  const last = folder.split('/').filter(Boolean).pop() ?? folder;
  return toPascalCase(last) + 'Page';
}

/** Derive a flow/function name from a test-case logical name. */
export function flowNameFromTestCase(logicalName: string): string {
  const leaf = logicalName.split('/').filter(Boolean).pop() ?? logicalName;
  return toCamelCase(leaf);
}

/** Derive a spec file name from a test-case logical name. */
export function specFileName(logicalName: string): string {
  const leaf = logicalName.split('/').filter(Boolean).pop() ?? logicalName;
  return toCamelCase(leaf) + '.spec.ts';
}

/** Escape a string for safe inclusion inside a single-quoted TS string literal. */
export function singleQuote(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

/** Escape a string for safe inclusion inside a TS template literal. */
export function templateLiteral(value: string): string {
  return '`' + value.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${') + '`';
}
