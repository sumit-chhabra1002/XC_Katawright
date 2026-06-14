import { scanProject } from './parsers/projectScanner.js';

const ROOT = 'C:/Katawright/_sample_katalon/Katalon Claims';

const proj = scanProject(ROOT, {
  testCaseFilter: (ln) => ln.startsWith('Test Cases/Smoke/'),
  onProgress: (m) => console.log('[scan]', m),
});

const smoke = proj.testCases.filter((t) => t.logicalName.startsWith('Test Cases/Smoke/') && t.steps.length);
console.log(`\n=== SMOKE TEST CASES PARSED: ${smoke.length} ===`);

const totals: Record<string, number> = {};
let stepCount = 0;
const unknowns: string[] = [];
for (const tc of smoke) {
  for (const s of tc.steps) {
    totals[s.kind] = (totals[s.kind] ?? 0) + 1;
    stepCount++;
    if (s.kind === 'unknown') unknowns.push(`${tc.name}: ${(s as any).raw}`);
  }
}
console.log('total steps:', stepCount);
console.log('by kind:', JSON.stringify(totals, null, 2));
const unknownPct = ((unknowns.length / stepCount) * 100).toFixed(1);
console.log(`\nUNKNOWN: ${unknowns.length} (${unknownPct}%)`);
for (const u of unknowns.slice(0, 25)) console.log('  ?', u);

// keyword method coverage
console.log('\n=== KEYWORD METHODS ===');
for (const k of proj.keywords) {
  const kw = k.methods.filter((m) => m.isKeyword).length;
  console.log(`  ${k.className}: ${k.methods.length} methods (${kw} @Keyword)`);
}
