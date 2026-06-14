import { XMLParser } from 'fast-xml-parser';
import path from 'node:path';
import type { KatalonTestSuite, KatalonSuiteRunEntry } from '../types/index.js';

const xml = new XMLParser({ ignoreAttributes: true, parseTagValue: false, trimValues: true });

function asArray<T>(v: T | T[] | undefined): T[] {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

/**
 * Parse a `.ts` test-suite file. Katalon uses two shapes:
 *  - TestSuiteEntity         : a suite that lists test-case logical names + run config
 *  - TestSuiteCollectionEntity: a "batch" that references other suites with profiles/browsers
 * Both are normalized into one model; `isCollection` distinguishes them.
 */
export function parseTsFile(tsPath: string, tsRoot: string, content: string): KatalonTestSuite {
  const doc = xml.parse(content) as Record<string, any>;
  const isCollection = !!doc.TestSuiteCollectionEntity;
  const e = doc.TestSuiteCollectionEntity ?? doc.TestSuiteEntity ?? {};

  const rel = path.relative(tsRoot, tsPath).split(path.sep).join('/').replace(/\.ts$/i, '');
  const logicalName = 'Test Suites/' + rel;
  const name = String(e.name ?? rel.split('/').pop() ?? rel);
  const folder = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';

  const entries: KatalonSuiteRunEntry[] = [];

  if (isCollection) {
    for (const rc of asArray(e.testSuiteRunConfigurations?.TestSuiteRunConfiguration)) {
      const cfg = rc.configuration ?? {};
      entries.push({
        testCaseOrSuite: String(rc.testSuiteEntity ?? ''),
        profileName: cfg.profileName ? String(cfg.profileName) : undefined,
        browser: cfg.runConfigurationId ? String(cfg.runConfigurationId) : undefined,
        enabled: String(rc.runEnabled ?? 'true') === 'true',
      });
    }
  } else {
    // TestSuiteEntity: <testCaseLink> entries referencing test cases
    for (const link of asArray(e.testCaseLink)) {
      entries.push({
        testCaseOrSuite: String(link.testCaseId ?? ''),
        enabled: String(link.isRun ?? 'true') === 'true',
      });
    }
  }

  return {
    logicalName,
    name,
    folder,
    sourcePath: tsPath,
    isCollection,
    executionMode: String(e.executionMode ?? 'SEQUENTIAL'),
    maxConcurrentInstances: Number(e.maxConcurrentInstances ?? 1),
    delayBetweenInstances: Number(e.delayBetweenInstances ?? 0),
    entries,
  };
}
