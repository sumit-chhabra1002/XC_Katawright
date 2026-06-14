import { scanProject } from './parsers/projectScanner.js';
import fs from 'node:fs';

const ROOT = 'C:/Katawright/_sample_katalon/Katalon Claims';
const proj = scanProject(ROOT, { testCaseFilter: (ln) => ln.includes('Desktop Attach Script') });
const tc = proj.testCases.find((t) => t.steps.length)!;
console.log('=== UNKNOWN steps (first 15) ===');
for (const s of tc.steps.filter((x) => x.kind === 'unknown').slice(0, 15)) console.log('  ', (s as any).raw);

console.log('\n=== keyword classes with 0 methods: raw class head ===');
for (const k of proj.keywords.filter((k) => k.methods.length === 0)) {
  const head = k.raw.split(/\r?\n/).filter((l) => /def |@Keyword|public |class /.test(l)).slice(0, 4).join(' | ');
  console.log(`  ${k.className}: ${head}`);
}
