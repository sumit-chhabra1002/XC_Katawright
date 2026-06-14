import type { KatalonStep, FingerprintAction } from '../types/index.js';

/**
 * Behavioral fingerprinting for round-trip verification.
 *
 * We extract an ordered list of "behavioral actions" (verb + target + value) from BOTH the
 * Katalon source steps and the generated Playwright code, then compare them. Because the
 * converter is deterministic, a clean conversion yields near-identical fingerprints; any
 * source action missing from the output is **semantic drift** (a step that was dropped or
 * downgraded), which we surface per-flow — catching regressions a compile check cannot.
 */

const VERB: Record<string, string> = {
  click: 'click', enhancedClick: 'click', doubleClick: 'click', rightClick: 'click', submit: 'click',
  visibleClickableClick: 'click', clickElementFast: 'click', tryClicking: 'click',
  setText: 'fill', setEncryptedText: 'fill', setFormElementText: 'fill', clearText: 'fill',
  sendKeys: 'fill', setTextByChecking: 'fill', sendKeysByChecking: 'fill',
  selectOptionByLabel: 'select', selectOptionByValue: 'select', selectOptionByIndex: 'select',
  selectValueFromDropdown: 'select', selectValueFromDropdownWithText: 'select', selectValueFromDropdownWithScroll: 'select',
  check: 'check', uncheck: 'check',
  waitForElementVisible: 'wait', waitForElementPresent: 'wait', waitForElementClickable: 'wait',
  waitForElementNotVisible: 'wait', waitForElementNotPresent: 'wait', waitForPageLoad: 'wait',
  delay: 'wait', waitForSpinner: 'wait', spinBack: 'wait', spinner: 'wait', waitLoad: 'wait',
  verifyElementVisible: 'verify', verifyElementPresent: 'verify', verifyElementText: 'verify',
  verifyElementNotVisible: 'verify', verifyElementAttributeValue: 'verify', verifyElementChecked: 'verify',
  switchToFrame: 'frame', switchToDefaultContent: 'frame', switchToMainFrame: 'frame', checkAndSwitchToFrame: 'frame',
  navigateToUrl: 'navigate', openBrowser: 'navigate', back: 'navigate', forward: 'navigate', refresh: 'navigate',
};

/** Normalize a target to a casing/punctuation-insensitive key (so leaf names align both sides). */
const norm = (n: string) => ((n || '').split('/').filter(Boolean).pop() ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Pull the first findTestObject(...) / repo.find(...) element name out of a raw statement. */
function firstObj(raw: string): string {
  const m = raw.match(/findTestObject\(\s*'([^']*)'/) || raw.match(/repo\.find\('([^']*)'/);
  return m ? m[1] : '';
}

/** Fingerprint the Katalon source (the ground truth). Recurses into `exec` closures. */
export function fingerprintKatalon(steps: KatalonStep[]): FingerprintAction[] {
  const out: FingerprintAction[] = [];
  for (const s of steps) {
    if (s.kind === 'webui') {
      out.push({ verb: VERB[s.keyword] ?? 'other', target: norm(s.objectRef?.logicalName ?? '') });
    } else if (s.kind === 'callTestCase') {
      out.push({ verb: 'call', target: norm(s.testCase) });
    } else if (s.kind === 'instanceCall') {
      if (s.method === 'exec') continue; // exec is a wrapper; its inner actions surface in the output, not here
      out.push({ verb: VERB[s.method] ?? 'kw', target: norm(firstObj(s.raw) || s.objectRefs[0]?.logicalName || s.method) });
    } else if (s.kind === 'customKeyword') {
      out.push({ verb: VERB[s.method] ?? 'kw', target: norm(firstObj(s.raw) || s.method) });
    }
  }
  return out;
}

/** Fingerprint the generated Playwright flow code. */
export function fingerprintPlaywright(code: string): FingerprintAction[] {
  const out: FingerprintAction[] = [];
  for (const raw of code.split('\n')) {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (!line.startsWith('await ')) continue;
    let m = line.match(/^await kw\.(\w+)\((?:repo\.(?:find|sel)\('([^']*)'|.*)/);
    if (m) { out.push({ verb: VERB[m[1]] ?? 'other', target: norm(m[2] ?? '') }); continue; }
    m = line.match(/^await (\w+)\(page, kw, repo/); // flow call: await someFlow(page, kw, repo, {...})
    if (m) { out.push({ verb: 'call', target: norm(m[1]) }); continue; }
    m = line.match(/^await ([a-zA-Z_]\w*)\.(\w+)\(/); // helper/instance call
    if (m && m[1] !== 'kw' && m[1] !== 'expect') {
      const objRef = line.match(/repo\.find\('([^']*)'/);
      out.push({ verb: VERB[m[2]] ?? 'kw', target: norm(objRef ? objRef[1] : m[2]) });
    }
  }
  return out;
}

export interface DriftResult {
  flow: string;
  sourceActions: number;
  outputActions: number;
  matched: number;
  coverage: number; // 0..100 — multiset presence (is every source action somewhere in the output?)
  orderScore: number; // 0..100 — sequence fidelity (are the actions in the SAME ORDER?)
  drift: FingerprintAction[]; // source actions not found in output
}

/**
 * Longest-common-subsequence length between two action-key sequences. Multiset coverage can
 * be 100% while the converted flow performs actions in the wrong order (a real behavioral
 * bug a compile check can never see) — LCS catches reordering. Sequences are capped to bound
 * the O(n*m) DP for pathological flows.
 */
function lcsLength(a: string[], b: string[]): number {
  const CAP = 400;
  if (a.length > CAP) a = a.slice(0, CAP);
  if (b.length > CAP) b = b.slice(0, CAP);
  const m = a.length, n = b.length;
  if (!m || !n) return 0;
  let prev = new Array<number>(n + 1).fill(0);
  let cur = new Array<number>(n + 1).fill(0);
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[n];
}

/** Compare fingerprints via multiset matching on (verb,target); unmatched source = drift. */
export function diffFingerprints(flow: string, source: FingerprintAction[], output: FingerprintAction[]): DriftResult {
  const pool = new Map<string, number>();
  const k = (a: FingerprintAction) => `${a.verb}:${a.target}`;
  for (const a of output) pool.set(k(a), (pool.get(k(a)) ?? 0) + 1);
  const drift: FingerprintAction[] = [];
  let matched = 0;
  for (const a of source) {
    const key = k(a);
    const n = pool.get(key) ?? 0;
    if (n > 0) { pool.set(key, n - 1); matched++; }
    else drift.push(a);
  }
  const coverage = source.length ? Math.round((matched / source.length) * 100) : 100;
  const orderScore = source.length
    ? Math.round((lcsLength(source.map(k), output.map(k)) / Math.min(source.length, 400)) * 100)
    : 100;
  return { flow, sourceActions: source.length, outputActions: output.length, matched, coverage, orderScore: Math.min(orderScore, 100), drift };
}
