import { scanProject } from './parsers/projectScanner.js';

const ROOT = 'C:/Katawright/_sample_katalon/Katalon Claims';
const proj = scanProject(ROOT, { testCaseFilter: (ln) => ln.startsWith('Test Cases/Smoke/') });
const smoke = proj.testCases.filter((t) => t.logicalName.startsWith('Test Cases/Smoke/') && t.steps.length);

const webui: Record<string, number> = {};
const ws: Record<string, number> = {};
const instMethods: Record<string, number> = {};
const ckMethods: Record<string, number> = {};
for (const tc of smoke) {
  for (const s of tc.steps) {
    if (s.kind === 'webui') webui[s.keyword] = (webui[s.keyword] ?? 0) + 1;
    if (s.kind === 'ws') ws[s.keyword] = (ws[s.keyword] ?? 0) + 1;
    if (s.kind === 'instanceCall') instMethods[s.method] = (instMethods[s.method] ?? 0) + 1;
    if (s.kind === 'customKeyword') ckMethods[`${s.className}.${s.method}`] = (ckMethods[`${s.className}.${s.method}`] ?? 0) + 1;
  }
}
const sort = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1]);
console.log('=== WebUI keywords used (smoke) ===');
for (const [k, n] of sort(webui)) console.log(`  ${n}\t${k}`);
console.log('\n=== instance-call methods (top 25) ===');
for (const [k, n] of sort(instMethods).slice(0, 25)) console.log(`  ${n}\t${k}`);
console.log('\n=== CustomKeywords.* (top 20) ===');
for (const [k, n] of sort(ckMethods).slice(0, 20)) console.log(`  ${n}\t${k}`);
console.log('\n=== WS keywords ===');
for (const [k, n] of sort(ws)) console.log(`  ${n}\t${k}`);
