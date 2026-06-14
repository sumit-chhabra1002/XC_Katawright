import fs from 'node:fs';
const file = process.argv[2];
const src = fs.readFileSync(file, 'utf8').split(/\r?\n/);
let depth = 0;
let inBlock = false;
for (let ln = 0; ln < src.length; ln++) {
  let line = src[ln];
  let out = '';
  let inStr: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inBlock) { if (c === '*' && line[i + 1] === '/') { inBlock = false; i++; } continue; }
    if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
    if (c === '/' && line[i + 1] === '/') break;
    if (c === '/' && line[i + 1] === '*') { inBlock = true; i++; continue; }
    if (c === "'" || c === '"' || c === '`') { inStr = c; continue; }
    out += c;
  }
  const before = depth;
  for (const ch of out) { if (ch === '{') depth++; else if (ch === '}') depth--; }
  if (depth < before && before - depth > 1) {} // noop
  if (depth - before !== 0) {
    // print lines that change depth oddly near the end
  }
  if (ln >= src.length - 1 || depth < 0) console.log(`line ${ln + 1}: depth ${before}->${depth}  ${line.slice(0, 80)}`);
}
console.log('FINAL DEPTH (code only):', depth);
