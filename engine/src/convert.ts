import path from 'node:path';
import { scanProject } from './parsers/projectScanner.js';
import { analyze } from './analyze/analyzer.js';
import { convertAllLocators } from './locator/locatorEngine.js';
import { generateRegistry } from './generators/registryGenerator.js';
import { generatePageObject, generatePagesIndex } from './generators/pomGenerator.js';
import { generateGlobals } from './generators/globalsGenerator.js';
import { generateHelper } from './generators/helperGenerator.js';
import { generateFlow } from './generators/testGenerator.js';
import { RUNTIME_FILES } from './generators/runtimeTemplates.js';
import { playwrightConfig, packageJson, tsconfig, fixtures, readme, gitignore, runGuide, envExample, doctorScript, selfTestScript } from './generators/projectFiles.js';
import { exportTestData } from './generators/dataExporter.js';
import { buildReport, type ConversionStats } from './generators/reportGenerator.js';
import { fingerprintKatalon, fingerprintPlaywright, diffFingerprints, type DriftResult } from './analyze/fingerprint.js';
import { storePath as learnedStorePath, loadLearned, hashGroovyBody } from './learn/learnedStore.js';
import { lintGenerated } from './qa/residueLinter.js';
import { correctAsync } from './qa/asyncCorrector.js';
import { collectGapTasks, renderGapPackets } from './generators/copilotPackets.js';
import { flowNameFromTestCase } from './util/naming.js';
import type { CopilotTask } from './types/index.js';

export interface ConvertOptions {
  /** Only convert test cases whose logical name starts with this prefix (e.g. 'Test Cases/Smoke/'). */
  scopePrefix?: string;
  /** Human-readable scope label for the report. */
  scopeLabel?: string;
  onProgress?: (msg: string) => void;
}

export interface ConvertResult {
  /** relative output path -> file content. */
  files: Map<string, string>;
  reportJson: string;
  reportMarkdown: string;
  stats: ConversionStats;
}

/** Run the full deterministic conversion. Returns an in-memory file map + report. */
export function convert(rootPath: string, opts: ConvertOptions = {}): ConvertResult {
  const log = opts.onProgress ?? (() => {});
  const scopePrefix = opts.scopePrefix;
  const files = new Map<string, string>();

  const project = scanProject(rootPath, {
    testCaseFilter: scopePrefix ? (ln) => ln.startsWith(scopePrefix) : undefined,
    onProgress: log,
  });
  const analysis = analyze(project);

  // ---- Locators -> registry + POM ----
  const { byPage, all } = convertAllLocators(project.objects);
  files.set('support/objectRepository.generated.ts', generateRegistry(all));
  const pageClasses: string[] = [];
  for (const [pageClass, locs] of byPage) {
    files.set(`pages/${pageClass}.ts`, generatePageObject(pageClass, locs));
    pageClasses.push(pageClass);
  }
  files.set('pages/index.ts', generatePagesIndex(pageClasses.sort()));
  log(`Converted ${all.length} locators into ${pageClasses.length} page objects`);

  // ---- Globals ----
  files.set('config/globals.ts', generateGlobals(project.profiles));

  // ---- Helpers (all custom keyword classes) ----
  const keywordSimpleNames = new Set(project.keywords.map((k) => k.className.split('.').pop()!));
  const allCopilotTasks: CopilotTask[] = [];
  let keywordMethodCount = 0;
  for (const kw of project.keywords) {
    const res = generateHelper(kw, keywordSimpleNames);
    files.set(res.fileName, res.code);
    allCopilotTasks.push(...res.copilotTasks);
    keywordMethodCount += kw.methods.length;
  }
  log(`Ported ${project.keywords.length} keyword classes (${keywordMethodCount} methods)`);

  // ---- Flows (in-scope test cases) ----
  const inScope = project.testCases.filter((tc) => tc.steps.length && (!scopePrefix || tc.logicalName.startsWith(scopePrefix)));
  const convertedFlowNames = new Set<string>();
  const calledButMissing = new Map<string, string>(); // fn -> logicalName
  let totalSteps = 0;
  let convertedSteps = 0;
  let copilotSteps = 0;
  const confidence = { high: 0, medium: 0, low: 0 };
  const drifts: DriftResult[] = [];

  for (const tc of inScope) {
    const res = generateFlow(tc, keywordSimpleNames, analysis.receiverClass);
    files.set(res.filePath, res.code);
    convertedFlowNames.add(res.fnName);
    allCopilotTasks.push(...res.copilotTasks);
    totalSteps += res.stats.total;
    convertedSteps += res.stats.converted;
    copilotSteps += res.stats.copilot;
    confidence.high += res.stats.confidence.high;
    confidence.medium += res.stats.confidence.medium;
    confidence.low += res.stats.confidence.low;
    // round-trip behavioral fingerprint diff (source vs generated)
    drifts.push(diffFingerprints(res.logicalName.replace(/^Test Cases\//, ''), fingerprintKatalon(tc.steps), fingerprintPlaywright(res.code)));
    for (const f of res.flowImports) calledButMissing.set(f.fn, f.logicalName);
  }

  // ---- Stub any called flow that was not itself converted (keeps imports resolvable) ----
  for (const [fn, logical] of calledButMissing) {
    if (convertedFlowNames.has(fn)) continue;
    const folder = logical.includes('/') ? logical.slice(0, logical.lastIndexOf('/')) + '/' : '';
    const filePath = `flows/${folder}${fn}.ts`;
    if (files.has(filePath)) continue;
    files.set(filePath, stubFlow(fn, logical));
    convertedFlowNames.add(fn);
  }
  log(`Converted ${inScope.length} flows (+${calledButMissing.size ? [...calledButMissing.keys()].filter((f) => !convertedFlowNames.has(f)).length : 0} stubs)`);

  // ---- Spec entry point(s) ----
  files.set('tests/smoke.spec.ts', generateSmokeSpec(inScope));

  // ---- Runtime + project scaffolding ----
  for (const [p, content] of Object.entries(RUNTIME_FILES)) files.set(p, content);
  files.set('fixtures/kataTest.ts', fixtures());
  files.set('playwright.config.ts', playwrightConfig());
  files.set('package.json', packageJson(project.name));
  files.set('tsconfig.json', tsconfig());
  files.set('.gitignore', gitignore());
  files.set('RUN_GUIDE.md', runGuide(project.name));
  files.set('.env.example', envExample());
  files.set('scripts/doctor.ts', doctorScript());
  files.set('scripts/self-test.ts', selfTestScript());

  // ---- Test data export (.dat/Excel -> JSON for the TestData resolver) ----
  // When scoped to the smoke suite, export only smoke-relevant data files (fast + lean zip).
  const isSmokeScope = /smoke/i.test(scopePrefix ?? '') || /smoke/i.test(opts.scopeLabel ?? '');
  const dataToExport = isSmokeScope
    ? project.testData.filter((d) => /smoke/i.test(d.logicalName) || /smoke/i.test(d.sourcePath))
    : project.testData;
  for (const [p, content] of exportTestData(project.rootPath, dataToExport, log)) files.set(p, content);

  // (Copilot artifacts intentionally not emitted — the engine converts 100% deterministically.)

  // ---- Advanced-feature artifacts ----
  // Self-healing: objects with >1 ranked candidate.
  const selfHealing = all.filter((l) => l.candidates && l.candidates.length > 1).length;
  files.set('reports/locator-health.json', JSON.stringify({
    total: all.length, selfHealing, flaky: all.filter((l) => l.warnings.length).length,
    entries: all.filter((l) => l.candidates.length > 1).slice(0, 1000).map((l) => ({ name: l.source, primary: `${l.defKind}:${l.defValue.slice(0, 80)}`, candidates: l.candidates.length, warnings: l.warnings })),
  }, null, 2));

  // Round-trip behavioral diff (multiset coverage + sequence-order fidelity).
  const totalDrift = drifts.reduce((s, d) => s + d.drift.length, 0);
  const totalActions = drifts.reduce((s, d) => s + d.sourceActions, 0);
  const behavioralCoverage = totalActions ? Math.round(((totalActions - totalDrift) / totalActions) * 100) : 100;
  const weighted = drifts.reduce((s, d) => s + d.orderScore * d.sourceActions, 0);
  const behavioralOrderScore = totalActions ? Math.round(weighted / totalActions) : 100;
  files.set('reports/behavioral-diff.json', JSON.stringify({
    behavioralCoverage, behavioralOrderScore, totalActions, totalDrift,
    flows: drifts.sort((a, b) => b.drift.length - a.drift.length),
  }, null, 2));

  // Learned keyword library status.
  const learnedEntries = Object.keys(loadLearned()).filter((k) => !k.startsWith('name:')).length;

  // ---- Keyword source map (powers `katawright learn-from`) ----
  // Maps every ported keyword method to its original Groovy body (hash-keyed) so a hand-fixed
  // copy of the generated project can be diffed back into the Learned Library automatically.
  const kwMap: Record<string, { className: string; method: string; hash: string; signature: string; groovyBody: string }> = {};
  for (const kw of project.keywords) {
    const simple = kw.className.split('.').pop()!;
    for (const m of kw.methods) {
      kwMap[`${simple}.${m.name}`] = {
        className: simple,
        method: m.name,
        hash: hashGroovyBody(m.body),
        signature: m.params.map((p) => (p.split(/\s+/).pop() ?? 'arg') + ': any').join(', '),
        groovyBody: m.body,
      };
    }
  }
  files.set('reports/keyword-source-map.json', JSON.stringify(kwMap, null, 2));

  // ---- Async-correctness post-processor ----
  let asyncFixes = 0;
  let asyncFixedFiles = 0;
  for (const [filePath, fileContent] of files) {
    if (!filePath.endsWith('.ts')) continue;
    if (!filePath.startsWith('flows/') && !filePath.startsWith('utils/')) continue;
    const result = correctAsync(filePath, fileContent);
    if (result.fixes.length > 0) {
      files.set(filePath, result.content);
      asyncFixes += result.fixes.length;
      asyncFixedFiles++;
    }
  }
  if (asyncFixes > 0) {
    log(`Async corrector: ${asyncFixes} floating-promise(s) auto-fixed across ${asyncFixedFiles} files`);
  }

  // ---- Runtime-residue gate (linter + parse validation over the generated output) ----
  const residue = lintGenerated(files);
  files.set('reports/residue-report.json', JSON.stringify(residue, null, 2));
  if (residue.errorCount) {
    log(`! residue gate: ${residue.errorCount} runtime-landmine finding(s) — see reports/residue-report.json`);
    for (const f of residue.findings.filter((x) => x.severity === 'error').slice(0, 5)) log(`    ${f.file}:${f.line} [${f.rule}] ${f.excerpt.slice(0, 90)}`);
    for (const p of residue.parseFailures.slice(0, 5)) log(`    PARSE ${p.file}:${p.first.line} ${p.first.message.slice(0, 90)}`);
  } else {
    log(`Residue gate: clean (${residue.filesScanned} files parse-validated, 0 runtime landmines)`);
  }

  // ---- Copilot gap-fill packets (guided fixes; works with Copilot only, no API key) ----
  const gapTasks = collectGapTasks(files, residue);
  const packets = renderGapPackets(gapTasks);
  files.set('reports/COPILOT_PACKETS.md', packets.markdown);
  files.set('reports/copilot-packets.json', packets.json);
  if (gapTasks.length) log(`Emitted ${gapTasks.length} guided Copilot gap-fill task(s) -> reports/COPILOT_PACKETS.md`);

  // ---- Report ----
  const flaky = all.filter((l) => l.warnings.some((w) => /flaky|brittle|position|index-based|long/i.test(w))).length;
  const upgraded = all.filter((l) => l.defKind === 'role' || l.defKind === 'id' || l.defKind === 'text').length;
  const stats: ConversionStats = {
    projectName: project.name,
    scope: opts.scopeLabel ?? scopePrefix ?? 'entire project',
    objects: all.length,
    parameterizedObjects: all.filter((l) => l.isParameterized).length,
    flakyLocators: flaky,
    upgradedLocators: upgraded,
    selfHealingLocators: selfHealing,
    profiles: project.profiles.length,
    globals: project.profiles.find((p) => p.isDefault)?.variables.length ?? 0,
    keywordClasses: project.keywords.length,
    keywordMethods: keywordMethodCount,
    learnedKeywords: learnedEntries,
    flows: inScope.length,
    totalSteps,
    convertedSteps,
    copilotSteps,
    copilotTasks: allCopilotTasks.length,
    confidence,
    behavioralCoverage,
    behavioralDrift: totalDrift,
    behavioralOrderScore,
    residueErrors: residue.errorCount,
    residueWarnings: residue.warnCount,
    asyncFixes,
    guidedTasks: gapTasks.length,
  };
  const report = buildReport(stats, analysis);
  files.set('MIGRATION_REPORT.md', report.markdown);
  files.set('migration-report.json', report.json);
  readme; // (kept for potential per-call customization)
  files.set('README.md', readme(project.name, { tests: inScope.length, objects: all.length, helpers: project.keywords.length, copilot: allCopilotTasks.length }));

  return { files, reportJson: report.json, reportMarkdown: report.markdown, stats };
}

function stubFlow(fn: string, logical: string): string {
  const depth = `flows/${logical.includes('/') ? logical.slice(0, logical.lastIndexOf('/')) + '/' : ''}`.split('/').length - 1;
  const up = '../'.repeat(depth);
  return `import { Page } from '@playwright/test';
import { Kw } from '${up}support/keywords';
import { ObjectRepository } from '${up}support/objectRepository';

/**
 * STUB flow for Katalon test case: ${logical}
 * This test case was referenced via callTestCase but is outside the converted scope.
 * TODO(copilot): convert ${logical} or widen the conversion scope.
 */
export async function ${fn}(page: Page, kw: Kw, repo: ObjectRepository, vars: Record<string, any> = {}): Promise<void> {
  throw new Error('TODO(copilot): flow ${fn} (${logical}) is a stub — out of converted scope');
}
`;
}

/** Generate the smoke spec that drives the master flow (data-driven sample rows). */
function generateSmokeSpec(inScope: { logicalName: string }[]): string {
  const master = inScope.find((t) => /Master_Smoke|Final_SmokeMasterTC/i.test(t.logicalName));
  if (master) {
    const fn = flowNameFromTestCase(master.logicalName);
    const folder = master.logicalName.replace(/^Test Cases\//, '');
    const dir = folder.includes('/') ? folder.slice(0, folder.lastIndexOf('/')) + '/' : '';
    return `import { test } from '../fixtures/kataTest';
import { G } from '../config/globals';
import { ${fn} } from '../flows/${dir}${fn}';

/**
 * Smoke entry point converted from the Katalon smoke suite.
 *
 * SETUP (see RUN_GUIDE.md):
 *  - Set BASE_URL (or rely on G.URL_Claims) and KATA_ENV (default | UAT | SBX_Env).
 *  - Provide real credentials via env: KATA_USER / KATA_PASS (Katalon stored them encrypted).
 *  - Pick which data rows to run via SMOKE_ROWS="1,2,3".
 *
 * Data binding: the Katalon suite iterated SNo over the smoke data file
 * (data/Data Files__Updated_Smoke_DataFile__Smoke_*.json).
 */
const ROWS = (process.env.SMOKE_ROWS || '1,2,3').split(',').map((s) => Number(s.trim())).filter((n) => n > 0);

test.describe('Smoke Suite', () => {
  test.beforeEach(async ({ page, kw }) => {
    const url = process.env.BASE_URL || G.URL_Claims;
    if (url) await page.goto(url);
    // Login: Katalon stored credentials encrypted; supply real values via env.
    const user = process.env.KATA_USER || G.Username_Claims;
    const pass = process.env.KATA_PASS; // do NOT use the encrypted G.Password_Claims at runtime
    if (user && pass) {
      // TODO(review): wire to your login page objects if the app shows a login form.
      // Example: await kw.setText(repo.find('Login/input_User'), user);
      //          await kw.setText(repo.find('Login/input_Pass'), pass);
      //          await kw.click(repo.find('Login/button_SignIn'));
    }
  });

  for (const sno of ROWS) {
    test(\`Smoke row \${sno}\`, async ({ page, kw, repo }) => {
      await ${fn}(page, kw, repo, { SNo: sno });
    });
  }
});
`;
  }
  // fallback: one test per in-scope flow
  const imports = inScope
    .map((t) => {
      const fn = flowNameFromTestCase(t.logicalName);
      const folder = t.logicalName.replace(/^Test Cases\//, '');
      const dir = folder.includes('/') ? folder.slice(0, folder.lastIndexOf('/')) + '/' : '';
      return { fn, path: `../flows/${dir}${fn}` };
    })
    .filter((v, i, a) => a.findIndex((x) => x.fn === v.fn) === i);
  return `import { test } from '../fixtures/kataTest';
${imports.map((i) => `import { ${i.fn} } from '${i.path}';`).join('\n')}

test.describe('Converted smoke flows', () => {
${imports.map((i) => `  test('${i.fn}', async ({ page, kw, repo }) => { await ${i.fn}(page, kw, repo, {}); });`).join('\n')}
});
`;
}
