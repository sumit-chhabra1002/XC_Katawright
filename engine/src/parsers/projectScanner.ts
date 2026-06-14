import fg from 'fast-glob';
import fs from 'node:fs';
import path from 'node:path';
import type {
  KatalonProject,
  KatalonObject,
  KatalonProfile,
  KatalonKeywordClass,
  KatalonTestCase,
  KatalonTestSuite,
  KatalonTestData,
} from '../types/index.js';
import { parseRsFile } from './rsParser.js';
import { parseGlblFile } from './glblParser.js';
import { parseKeywordClass } from './keywordParser.js';
import { parseTcFile } from './tcParser.js';
import { parseTsFile } from './tsParser.js';
import { parseScript } from './scriptParser.js';

const read = (p: string) => fs.readFileSync(p, 'utf8');
const toPosix = (p: string) => p.split(path.sep).join('/');

export interface ScanOptions {
  /** Optional include filter: only fully parse test cases whose logical name matches. */
  testCaseFilter?: (logicalName: string) => boolean;
  onProgress?: (msg: string) => void;
}

/**
 * Scan a Katalon project root and parse every artifact into the Katalon IR.
 * Heavy artifacts (Object Repository, scripts) are parsed eagerly because the dependency
 * analyzer and generators need the full graph; a `testCaseFilter` can scope the *script*
 * parse for fast slice runs while still inventorying everything.
 */
export function scanProject(rootPath: string, opts: ScanOptions = {}): KatalonProject {
  const root = path.resolve(rootPath);
  const log = opts.onProgress ?? (() => {});
  const name = path.basename(root);

  // ---- Object Repository (.rs) ----
  const orRoot = path.join(root, 'Object Repository');
  const objects: KatalonObject[] = [];
  if (fs.existsSync(orRoot)) {
    const rsFiles = fg.sync('**/*.rs', { cwd: orRoot, absolute: true });
    log(`Parsing ${rsFiles.length} object repository files`);
    for (const f of rsFiles) {
      try {
        objects.push(parseRsFile(f, orRoot, read(f)));
      } catch (e) {
        log(`  ! failed .rs ${toPosix(path.relative(root, f))}: ${(e as Error).message}`);
      }
    }
  }

  // ---- Profiles (.glbl) ----
  const profiles: KatalonProfile[] = [];
  const profRoot = path.join(root, 'Profiles');
  if (fs.existsSync(profRoot)) {
    for (const f of fg.sync('**/*.glbl', { cwd: profRoot, absolute: true })) {
      try {
        profiles.push(parseGlblFile(f, read(f)));
      } catch (e) {
        log(`  ! failed .glbl ${path.basename(f)}: ${(e as Error).message}`);
      }
    }
    log(`Parsed ${profiles.length} profiles`);
  }

  // ---- Custom Keywords ----
  const keywords: KatalonKeywordClass[] = [];
  const kwRoot = path.join(root, 'Keywords');
  if (fs.existsSync(kwRoot)) {
    for (const f of fg.sync('**/*.groovy', { cwd: kwRoot, absolute: true })) {
      try {
        keywords.push(parseKeywordClass(f, read(f)));
      } catch (e) {
        log(`  ! failed keyword ${path.basename(f)}: ${(e as Error).message}`);
      }
    }
    log(`Parsed ${keywords.length} custom keyword classes`);
  }

  // ---- Test Cases (.tc) joined with Scripts (.groovy) ----
  const tcRoot = path.join(root, 'Test Cases');
  const scriptsRoot = path.join(root, 'Scripts');
  const testCases: KatalonTestCase[] = [];
  if (fs.existsSync(tcRoot)) {
    const tcFiles = fg.sync('**/*.tc', { cwd: tcRoot, absolute: true });
    log(`Found ${tcFiles.length} test cases`);
    for (const tcFile of tcFiles) {
      const rel = toPosix(path.relative(tcRoot, tcFile)).replace(/\.tc$/i, '');
      const logicalName = 'Test Cases/' + rel;
      const folder = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
      const meta = parseTcFile(tcFile, read(tcFile));

      // matching script: Scripts/<rel>/Script*.groovy
      const scriptDir = path.join(scriptsRoot, ...rel.split('/'));
      let scriptPath: string | undefined;
      if (fs.existsSync(scriptDir)) {
        const found = fg.sync('Script*.groovy', { cwd: scriptDir, absolute: true });
        scriptPath = found[0];
      }

      const shouldParse = !opts.testCaseFilter || opts.testCaseFilter(logicalName);
      let rawScript = '';
      let steps: KatalonTestCase['steps'] = [];
      if (scriptPath && shouldParse) {
        rawScript = read(scriptPath);
        steps = parseScript(rawScript);
      }

      testCases.push({
        logicalName,
        name: meta.name,
        folder,
        tcPath: tcFile,
        scriptPath: scriptPath ?? '',
        description: meta.description,
        tags: meta.tags,
        variables: meta.variables,
        steps,
        rawScript,
        usedObjects: [],
        usedGlobals: [],
        callsTestCases: [],
        usedKeywords: [],
      });
    }
  }

  // ---- Test Suites (.ts) ----
  const tsRoot = path.join(root, 'Test Suites');
  const testSuites: KatalonTestSuite[] = [];
  if (fs.existsSync(tsRoot)) {
    for (const f of fg.sync('**/*.ts', { cwd: tsRoot, absolute: true })) {
      try {
        testSuites.push(parseTsFile(f, tsRoot, read(f)));
      } catch (e) {
        log(`  ! failed .ts ${path.basename(f)}: ${(e as Error).message}`);
      }
    }
    log(`Parsed ${testSuites.length} test suites`);
  }

  // ---- Test Data (.dat descriptors) ----
  const testData: KatalonTestData[] = [];
  const dataRoot = path.join(root, 'Data Files');
  if (fs.existsSync(dataRoot)) {
    for (const f of fg.sync('**/*.dat', { cwd: dataRoot, absolute: true })) {
      const rel = toPosix(path.relative(dataRoot, f)).replace(/\.dat$/i, '');
      testData.push({
        logicalName: 'Data Files/' + rel,
        name: rel.split('/').pop() ?? rel,
        sourcePath: f,
        type: 'EXCEL',
      });
    }
  }

  return {
    rootPath: root,
    name,
    objects,
    profiles,
    keywords,
    testCases,
    testSuites,
    testData,
    unclassified: [],
  };
}
