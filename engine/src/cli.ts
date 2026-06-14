#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import { convert } from './convert.js';
import { parseKeywordClass } from './parsers/keywordParser.js';
import { recordLearned, storePath as learnedStorePath } from './learn/learnedStore.js';

interface Args {
  input?: string;
  out: string;
  scope?: string;
  scopeLabel?: string;
}

function parseArgs(argv: string[]): Args {
  const a: Args = { out: 'output' };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === '-o' || t === '--out') a.out = argv[++i];
    else if (t === '--scope') a.scope = argv[++i];
    else if (t === '--scope-label') a.scopeLabel = argv[++i];
    else if (!t.startsWith('-')) a.input = t;
  }
  return a;
}

function writeFiles(outDir: string, files: Map<string, string>): number {
  // Clean previously generated sources (keep node_modules / reports / test-results) so the
  // output is a faithful, lean snapshot suitable for zipping/sharing.
  if (fs.existsSync(outDir)) {
    for (const entry of fs.readdirSync(outDir)) {
      if (['node_modules', 'reports', 'test-results', 'playwright-report', '.git'].includes(entry)) continue;
      fs.rmSync(path.join(outDir, entry), { recursive: true, force: true });
    }
  }
  for (const [rel, content] of files) {
    const target = path.join(outDir, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, 'utf8');
  }
  return files.size;
}

/**
 * `katawright learn <katalonProject> <ClassName> <methodName> <tsBodyFile> [--note "..."]`
 * Record a human-corrected keyword mapping so it auto-applies on future conversions everywhere.
 */
function learnCmd(argv: string[]) {
  const [proj, className, method, tsFile] = argv;
  const noteIdx = argv.indexOf('--note');
  const note = noteIdx >= 0 ? argv[noteIdx + 1] : undefined;
  if (!proj || !className || !method || !tsFile) {
    console.error(pc.red('Usage: katawright learn <katalonProject> <Class> <method> <tsBodyFile> [--note "..."]'));
    process.exit(1);
  }
  const kwDir = path.join(proj, 'Keywords');
  const gv = fgGroovyFiles(kwDir).map((f) => ({ f, src: fs.readFileSync(f, 'utf8') }));
  const cls = gv.find((x) => new RegExp(`\\bclass\\s+${className}\\b`).test(x.src));
  if (!cls) { console.error(pc.red(`Keyword class ${className} not found under ${kwDir}`)); process.exit(1); }
  const parsed = parseKeywordClass(cls.f, cls.src);
  const m = parsed.methods.find((x) => x.name === method);
  if (!m) { console.error(pc.red(`Method ${method} not found in ${className}`)); process.exit(1); }
  const ts = fs.readFileSync(tsFile, 'utf8');
  const sig = m.params.map((p) => p.split(/\s+/).pop() + ': any').join(', ');
  recordLearned({ className, method, signature: sig, ts, body: m.body, note });
  console.log(pc.green(`✓ Learned ${className}.${method} (hash-keyed). Stored at ${learnedStorePath()}`));
  console.log(pc.dim('  It will auto-apply to this and any identical keyword on the next conversion.'));
}

function fgGroovyFiles(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...fgGroovyFiles(p));
    else if (e.name.endsWith('.groovy')) out.push(p);
  }
  return out;
}

/* ---------------- learn-from: bulk-ingest a hand-fixed copy of a generated project ---------------- */

interface TsMethod { name: string; body: string; bodyDedented: string }

/** Extract `async name(...) { ... }` methods from a generated/fixed helper class file. */
function extractTsMethods(src: string): Map<string, TsMethod> {
  const out = new Map<string, TsMethod>();
  const lines = src.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const h = lines[i].match(/^  (?:async\s+)?([A-Za-z_]\w*)\s*\(.*\)(?:\s*:\s*[^{]+)?\s*\{\s*$/);
    if (!h || h[1] === 'constructor' || h[1] === 'if' || h[1] === 'for' || h[1] === 'while' || h[1] === 'switch' || h[1] === 'catch') continue;
    // brace-match from the header line to the matching close
    let depth = 0;
    let end = -1;
    for (let j = i; j < lines.length; j++) {
      depth += braceNet(lines[j]);
      if (j > i && depth <= 0) { end = j; break; }
    }
    if (end === -1) continue;
    const body = lines.slice(i + 1, end).join('\n');
    const nonEmpty = body.split('\n').filter((l) => l.trim());
    const minIndent = nonEmpty.length ? Math.min(...nonEmpty.map((l) => l.match(/^\s*/)![0].length)) : 0;
    const bodyDedented = body.split('\n').map((l) => l.slice(minIndent)).join('\n').trim();
    out.set(h[1], { name: h[1], body, bodyDedented });
    i = end;
  }
  return out;
}

function braceNet(line: string): number {
  let d = 0;
  let inStr: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
    if (c === "'" || c === '"' || c === '`') { inStr = c; continue; }
    if (c === '/' && line[i + 1] === '/') break;
    if (c === '{') d++; else if (c === '}') d--;
  }
  return d;
}

/** Normalize a TS body for change detection (drop comments/provenance + whitespace noise). */
function normalizeTs(body: string): string {
  return body
    .split('\n')
    .map((l) => l.replace(/\/\/.*$/, ''))
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * `katawright learn-from <generatedDir> <fixedDir> [--note "..."] [--dry-run]`
 *
 * Diffs a colleague's hand-fixed copy of a generated project against the original generation,
 * and records every changed keyword method into the Learned Library (hash-keyed by the
 * original Groovy body via reports/keyword-source-map.json). Next conversion of ANY project
 * containing the same Groovy emits the human-verified body automatically.
 */
function learnFromCmd(argv: string[]) {
  const positional = argv.filter((a) => !a.startsWith('--'));
  const [genDir, fixedDir] = positional;
  const dryRun = argv.includes('--dry-run');
  const noteIdx = argv.indexOf('--note');
  const note = noteIdx >= 0 ? argv[noteIdx + 1] : 'learned via learn-from (hand-fixed project diff)';
  if (!genDir || !fixedDir) {
    console.error(pc.red('Usage: katawright learn-from <generatedDir> <fixedDir> [--note "..."] [--dry-run]'));
    process.exit(1);
  }
  const mapFile = path.join(genDir, 'reports', 'keyword-source-map.json');
  if (!fs.existsSync(mapFile)) {
    console.error(pc.red(`No keyword source map at ${mapFile} — re-convert with the current engine first (it emits reports/keyword-source-map.json).`));
    process.exit(1);
  }
  const kwMap: Record<string, { className: string; method: string; signature: string; groovyBody: string }> = JSON.parse(fs.readFileSync(mapFile, 'utf8'));

  const genUtils = path.join(genDir, 'utils');
  const fixedUtils = path.join(fixedDir, 'utils');
  if (!fs.existsSync(fixedUtils)) {
    console.error(pc.red(`No utils/ directory in the fixed project: ${fixedUtils}`));
    process.exit(1);
  }

  let learned = 0;
  let unchanged = 0;
  let unmapped = 0;
  for (const f of fs.readdirSync(fixedUtils).filter((x) => x.endsWith('.ts'))) {
    const cls = path.basename(f, '.ts');
    const fixedMethods = extractTsMethods(fs.readFileSync(path.join(fixedUtils, f), 'utf8'));
    const genFile = path.join(genUtils, f);
    const genMethods = fs.existsSync(genFile) ? extractTsMethods(fs.readFileSync(genFile, 'utf8')) : new Map<string, TsMethod>();

    for (const [name, fixed] of fixedMethods) {
      const gen = genMethods.get(name);
      if (gen && normalizeTs(gen.body) === normalizeTs(fixed.body)) { unchanged++; continue; }
      const entry = kwMap[`${cls}.${name}`];
      if (!entry) { unmapped++; console.log(pc.yellow(`  ? ${cls}.${name} changed but has no source-map entry (skipped)`)); continue; }
      learned++;
      console.log(pc.green(`  ✓ ${cls}.${name}`) + pc.dim(` — ${gen ? 'modified' : 'new'} body (${fixed.bodyDedented.split('\n').length} line(s))`));
      if (!dryRun) {
        recordLearned({ className: cls, method: name, signature: entry.signature, ts: fixed.bodyDedented, body: entry.groovyBody, note });
      }
    }
  }

  console.log('');
  console.log(pc.bold(`${dryRun ? '[dry-run] would learn' : 'Learned'} ${learned} method(s)`) + pc.dim(` (${unchanged} unchanged, ${unmapped} unmapped)`));
  if (!dryRun && learned) console.log(pc.dim(`  Store: ${learnedStorePath()} — applies automatically to every future conversion.`));
}

function main() {
  const argv = process.argv.slice(2);
  if (argv[0] === 'learn') { learnCmd(argv.slice(1)); return; }
  if (argv[0] === 'learn-from') { learnFromCmd(argv.slice(1)); return; }
  const args = parseArgs(argv);
  if (!args.input) {
    console.error(pc.red('Usage: katawright <katalon-project-dir> -o <out-dir> [--scope "Test Cases/Smoke/"] [--scope-label "Smoke suite"]'));
    process.exit(1);
  }
  if (!fs.existsSync(args.input)) {
    console.error(pc.red(`Input not found: ${args.input}`));
    process.exit(1);
  }

  console.log(pc.cyan(pc.bold('\nKatawright — Katalon → Playwright converter\n')));
  console.log(`Input : ${args.input}`);
  console.log(`Output: ${args.out}`);
  if (args.scope) console.log(`Scope : ${args.scope}`);
  console.log('');

  const t0 = Date.now();
  const result = convert(args.input, {
    scopePrefix: args.scope,
    scopeLabel: args.scopeLabel,
    onProgress: (m) => console.log(pc.dim('  • ' + m)),
  });
  const n = writeFiles(args.out, result.files);
  const secs = ((Date.now() - t0) / 1000).toFixed(1);

  const s = result.stats;
  const rate = s.totalSteps ? ((s.convertedSteps / s.totalSteps) * 100).toFixed(1) : '0';
  console.log(pc.green(pc.bold('\n✓ Conversion complete')) + pc.dim(` (${secs}s, ${n} files)`));
  console.log(`  Objects          : ${s.objects} (${s.parameterizedObjects} parameterized, ${s.upgradedLocators} upgraded, ${s.flakyLocators} flaky)`);
  console.log(`  Keyword classes  : ${s.keywordClasses} (${s.keywordMethods} methods)`);
  console.log(`  Flows            : ${s.flows}`);
  console.log(`  Steps            : ${s.convertedSteps}/${s.totalSteps} auto-converted (${pc.bold(rate + '%')})`);
  console.log(`  Confidence       : ${pc.green(s.confidence.high + ' high')} / ${pc.yellow(s.confidence.medium + ' med')} / ${pc.red(s.confidence.low + ' low')}`);
  console.log(`  Behavioral diff  : ${pc.bold(s.behavioralCoverage + '%')} coverage, ${pc.bold(s.behavioralOrderScore + '%')} order fidelity (${s.behavioralDrift} drifted action(s))`);
  console.log(`  Residue gate     : ${s.residueErrors === 0 ? pc.green('CLEAN — 0 runtime landmines') : pc.red(s.residueErrors + ' error(s)')} (${s.residueWarnings} warning(s))`);
  console.log(`  Guided gap-fill  : ${s.guidedTasks === 0 ? pc.green('none needed') : pc.yellow(s.guidedTasks + ' Copilot packet(s) -> reports/COPILOT_PACKETS.md')}`);
  console.log(`  Self-healing     : ${s.selfHealingLocators} locators with ranked fallbacks`);
  console.log(`  Learned keywords : ${s.learnedKeywords} mapping(s) in the library`);
  console.log(`\n  Report: ${path.join(args.out, 'MIGRATION_REPORT.md')}`);
  console.log(`  Next  : cd ${args.out} && npm install && npm run typecheck\n`);
}

main();
