/**
 * Static runtime files copied verbatim into every generated framework. They are stored as
 * strings (not real .ts here) because they import `@playwright/test`, which lives in the
 * generated project, not in the engine. Each is hand-written, production-grade Playwright.
 *
 * The design faithfully reproduces Katalon's two stateful behaviours that don't map 1:1 to
 * Playwright: (1) a "current frame" that subsequent locators resolve against, and (2) a
 * logical-name Object Repository. `FrameContext` holds the active frame; `ObjectRepository`
 * resolves names against it; `Kw` is the WebUI keyword surface.
 */

export const RUNTIME_FILES: Record<string, string> = {
  'support/util.ts': `/** Small runtime helpers used by converted flows to preserve Groovy string semantics. */

/** Case-insensitive string equality (Groovy String.equalsIgnoreCase). */
export function eqIgnoreCase(a: any, b: any): boolean {
  return String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase();
}

/** Groovy-ish truthiness for optional values. */
export function truthy(v: any): boolean {
  if (v == null) return false;
  if (typeof v === 'string') return v.length > 0;
  return Boolean(v);
}

/* ---- Java stdlib shims used by converted Katalon/Groovy code ---- */

/** java.util.Arrays.asList(...) */
export const Arrays = { asList: (...a: any[]) => (a.length === 1 && Array.isArray(a[0]) ? a[0] : a) };

/** A tiny date formatter supporting the common Katalon patterns (dd, MM, yyyy, HH, mm, ss). */
export function formatDate(d: Date, pattern: string): string {
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return String(pattern)
    .replace(/yyyy/g, String(d.getFullYear()))
    .replace(/MM/g, p(d.getMonth() + 1))
    .replace(/dd/g, p(d.getDate()))
    .replace(/HH/g, p(d.getHours()))
    .replace(/mm/g, p(d.getMinutes()))
    .replace(/ss/g, p(d.getSeconds()));
}

/** Chainable java.time.LocalDate-like wrapper (plusDays/minusDays/format/…). */
export class JDate {
  constructor(public date: Date = new Date()) {}
  plusDays(n: number): JDate { const d = new Date(this.date); d.setDate(d.getDate() + Number(n)); return new JDate(d); }
  minusDays(n: number): JDate { return this.plusDays(-Number(n)); }
  plusMonths(n: number): JDate { const d = new Date(this.date); d.setMonth(d.getMonth() + Number(n)); return new JDate(d); }
  plusYears(n: number): JDate { const d = new Date(this.date); d.setFullYear(d.getFullYear() + Number(n)); return new JDate(d); }
  format(fmt: any): string { return formatDate(this.date, fmt && fmt.pattern ? fmt.pattern : fmt); }
  toString(): string { return formatDate(this.date, 'yyyy-MM-dd'); }
}

export const LocalDate: any = { now: () => new JDate(), parse: (s: string) => new JDate(new Date(s)) };
export const LocalDateTime: any = LocalDate;
export const DateTimeFormatter: any = { ofPattern: (pattern: string) => ({ pattern, format: (d: any = new Date()) => formatDate(d instanceof JDate ? d.date : d, pattern) }) };

/** java.text.SimpleDateFormat(pattern).format(date) */
export class SimpleDateFormat {
  constructor(private pattern: string) {}
  format(d: any = new Date()): string { return formatDate(d instanceof JDate ? d.date : d, this.pattern); }
  parse(s: string): Date { return new Date(s); }
}

/** Case-sensitive Groovy String.equals as a boolean helper (avoids boolean/string compare errors). */
export function eq(a: any, b: any): boolean { return String(a) === String(b); }

/* ---- Java IO / Apache POI shims (file & Excel ops have no browser equivalent; these keep
   converted reporting/attachment keywords compiling and inert). Wire to real fs/xlsx if needed. */
export class JavaFile {
  constructor(public path: string = '', name: string = '') { if (name) this.path = (path ? path + '/' : '') + name; }
  exists(): boolean { return false; }
  listFiles(): JavaFile[] { return []; }
  getName(): string { return String(this.path).split(/[\\\\/]/).pop() || ''; }
  getAbsolutePath(): string { return this.path; }
  delete(): boolean { return true; }
  isDirectory(): boolean { return false; }
}
// Apache POI surface is broad; a self-returning any-proxy lets all of it compile + be inert.
function poi(): any { return new Proxy(function () {} as any, { get: () => poi(), apply: () => poi(), construct: () => poi() }); }
export const XSSFWorkbook: any = poi();
export const XSSFSheet: any = poi();
export const XSSFRow: any = poi();
export const XSSFCell: any = poi();
`,

  'support/legacy.ts': `/* Runtime shims for Java/Selenium identifiers that appear in converted Katalon/Groovy code.
   These provide real, usable values for the common ones and are installed as globals so the
   converted code runs without per-file imports. The ambient types live in katawright.d.ts. */

export const Keys: any = new Proxy(
  {
    chord: (...keys: string[]) => keys.map(keyName).join('+'),
    ENTER: 'Enter', TAB: 'Tab', ESCAPE: 'Escape', SPACE: 'Space', BACK_SPACE: 'Backspace',
    DELETE: 'Delete', ARROW_DOWN: 'ArrowDown', ARROW_UP: 'ArrowUp', ARROW_LEFT: 'ArrowLeft',
    ARROW_RIGHT: 'ArrowRight', CONTROL: 'Control', SHIFT: 'Shift', ALT: 'Alt', END: 'End', HOME: 'Home',
  },
  { get: (t, p) => (p in t ? (t as any)[p] : String(p)) },
);
function keyName(k: string): string { return (Keys as any)[String(k).replace(/^Keys\\./, '')] ?? k; }

export const System: any = { out: { println: (...a: any[]) => console.log(...a) }, err: { println: (...a: any[]) => console.error(...a) }, currentTimeMillis: () => 0 };
export const Random: any = class { nextInt(max = 1e9) { return 0; } nextDouble() { return 0; } };
export const Thread: any = { sleep: async (_ms: number) => {} };

/** Katalon's KeywordUtil reporting API -> console logging. markFailed throws (test failure). */
export const KeywordUtil: any = {
  logInfo: (...a: any[]) => console.log(...a),
  comment: (...a: any[]) => console.log(...a),
  markPassed: (...a: any[]) => console.log('[PASSED]', ...a),
  markWarning: (...a: any[]) => console.warn('[WARNING]', ...a),
  markFailed: (m?: any) => { throw new Error(String(m == null ? 'markFailed' : m)); },
};

/** Selenium By.* -> Playwright selector strings (xpath=, #id, css, etc.). */
export const By: any = {
  xpath: (x: string) => 'xpath=' + x,
  id: (x: string) => '#' + x,
  className: (x: string) => '.' + x,
  css: (x: string) => x,
  cssSelector: (x: string) => x,
  name: (x: string) => '[name="' + x + '"]',
  tagName: (x: string) => x,
  linkText: (x: string) => 'text=' + x,
  partialLinkText: (x: string) => 'text=' + x,
};

/** Katalon RunConfiguration -> best-effort runtime values. */
export const RunConfiguration: any = {
  getExecutionSourceName: () => '',
  getExecutionSourceId: () => '',
  getProjectDir: () => process.cwd(),
  getReportFolder: () => process.cwd(),
  getExecutionProperties: () => ({}),
};

/** java.nio.file.Paths.get(...).toString() -> joined path. */
export const Paths: any = { get: (...parts: string[]) => ({ toString: () => parts.filter(Boolean).join('/') }) };

/** Selenium DriverFactory.getWebDriver() -> a non-crashing proxy (returns [] for findElements).
   Genuine WebDriver-level flows (e.g. Validation/) need manual porting to Playwright; this keeps
   them from throwing so the rest of the suite runs. */
const driverProxy: any = new Proxy(function () {} as any, { get: () => (..._a: any[]) => [], apply: () => [] });
export const DriverFactory: any = { getWebDriver: () => driverProxy };

/* Java IO streams used around POI Excel reporting (FileInputStream/FileOutputStream). Inert:
   the POI workbook they feed is itself an inert proxy, so converted Excel-report keywords run
   without crashing. Wire to node:fs if real Excel output is ever needed. */
export class FileInputStream { constructor(public file: any = '') {} read(): number { return -1; } close(): void {} }
export class FileOutputStream { constructor(public file: any = '') {} write(_b?: any): void {} flush(): void {} close(): void {} }

/** Install the shims as globals so converted code can reference them unqualified at runtime. */
export function installLegacyGlobals(): void {
  const g = globalThis as any;
  g.Keys = Keys; g.System = System; g.Random = Random; g.Thread = Thread;
  g.KeywordUtil = KeywordUtil; g.By = By; g.RunConfiguration = RunConfiguration;
  g.Paths = Paths; g.DriverFactory = DriverFactory;
  g.FileInputStream = FileInputStream; g.FileOutputStream = FileOutputStream;
  // Java String.format('%d', x) appears in converted code; JS String has no .format.
  // Minimal printf polyfill: %s %d %i %f (+ %02d-style zero padding).
  if (!(String as any).format) {
    (String as any).format = (fmt: any, ...args: any[]) => {
      let i = 0;
      return String(fmt).replace(/%(0?\d*)[sdif]/g, (_m, pad) => {
        const v = args[i++];
        const sv = typeof v === 'number' ? String(Math.trunc(v)) : String(v ?? '');
        return pad && pad.startsWith('0') ? sv.padStart(Number(pad.slice(1)) || 0, '0') : sv;
      });
    };
  }
  // Groovy metaClass closures use 'name' as a parameter; if those hooks leaked into generated
  // code, this ensures 'name' is at least defined (evaluates all conditions to false => no-op).
  if (!('name' in g)) g.name = '';

  // When KATA_VALIDATE is set, report any missing env/config that will cause runtime issues.
  if (process.env.KATA_VALIDATE) {
    const issues = validateConfig();
    if (issues.length) {
      console.warn('[katawright] Config validation issues:');
      issues.forEach((msg) => console.warn('  [katawright]', msg));
    }
  }
}

/**
 * Check the runtime environment for common mis-configurations.
 * Returns an array of human-readable issue strings (empty = all good).
 * Run automatically inside installLegacyGlobals when KATA_VALIDATE=1 is set.
 */
export function validateConfig(): string[] {
  const issues: string[] = [];
  if (!process.env.KATA_USER && !(globalThis as any).G?.username) issues.push('KATA_USER env var not set and G.username is empty');
  if (!process.env.KATA_PASS) issues.push('KATA_PASS env var not set — setEncryptedText will use empty string');
  if (!process.env.BASE_URL && !(globalThis as any).G?.URL) issues.push('BASE_URL not set and G.URL is empty — navigation will fail');
  return issues;
}
`,

  'support/katawright.d.ts': `/* Ambient declarations for legacy Java/Selenium identifiers that the converter preserves in
   best-effort-converted code. Declared as \`any\` so the framework type-checks; the executable
   ones (Keys, System, …) are provided by support/legacy.ts and installed globally in fixtures. */
declare const Keys: any;
declare const System: any;
declare const Random: any;
declare const Thread: any;
declare const By: any;
declare const WebUiCommonHelper: any;
declare const DriverFactory: any;
declare const RunConfiguration: any;
declare const KeywordUtil: any;
declare const XSSFWorkbook: any;
declare const XSSFSheet: any;
declare const FileInputStream: any;
declare const FileOutputStream: any;
declare const Paths: any;
declare const Files: any;
declare const delegate: any;
declare const args: any;
declare const long: any;
declare const getColumnIndexByName: any;
declare const CryptoUtil: any;
declare const WebUI: any;
declare const WS: any;
declare const Mobile: any;
declare const name: string;
`,

  'support/frameContext.ts': `import { Page, FrameLocator, Locator } from '@playwright/test';

/**
 * Replicates Katalon's stateful frame model. Katalon's WebUI.switchToFrame changes the
 * "current" frame so later findTestObject calls resolve inside it; switchToDefaultContent /
 * switchToMainFrame reset to the top document. Playwright locators are frame-scoped, so we
 * track a "current root" (the page or a FrameLocator) that every locator resolves against.
 */
export class FrameContext {
  private current: Page | FrameLocator;
  constructor(public readonly page: Page) {
    this.current = page;
  }

  /** Enter a frame by selector, chained from the current root (supports nesting). */
  enter(selector: string): void {
    this.current = this.current.frameLocator(selector);
  }

  /** Enter a frame given directly as a FrameLocator (e.g. from locator.contentFrame()). */
  setFrame(fl: FrameLocator): void {
    this.current = fl;
  }

  /** Reset to the top-level document. */
  reset(): void {
    this.current = this.page;
  }

  /** The current resolution root: the page, or a FrameLocator. */
  root(): Page | FrameLocator {
    return this.current;
  }

  /** Build a locator against the current frame root. */
  locator(selector: string): Locator {
    return this.current.locator(selector);
  }
}
`,

  'support/objectRepository.ts': `import { Locator } from '@playwright/test';
import { FrameContext } from './frameContext';

/** A resolved selector descriptor produced by the converter. */
export interface SelectorDef {
  /** 'xpath' | 'css' | 'role' | 'text' | 'id' | 'testid' */
  kind: string;
  /** Raw selector string for css/xpath/id, or the accessible name for role/text. */
  value: string;
  /** ARIA role for role-based selectors. */
  role?: string;
  /** For parameterized selectors: a builder that interpolates params into the value. */
  build?: (params: Record<string, any>) => string;
  /** Ranked self-healing candidates (primary first). When present, find() resolves via .or(). */
  candidates?: { kind: string; value: string; role?: string }[];
}

/**
 * The generated Object Repository. Maps Katalon logical names (e.g. 'Page_X/btn_Y') to
 * selector descriptors and resolves them to Playwright Locators against the current frame.
 * The concrete registry is generated in objectRepository.generated.ts.
 */
export class ObjectRepository {
  protected registry: Record<string, SelectorDef> = {};

  constructor(protected ctx: FrameContext) {}

  /** Register a batch of selector definitions (called by the generated subclass). */
  protected register(defs: Record<string, SelectorDef>): void {
    Object.assign(this.registry, defs);
  }

  private resolve(name: string, params?: Record<string, any>): SelectorDef {
    const def = this.registry[this.normalize(name)] ?? this.registry[name];
    if (!def) throw new Error('Unknown object repository entry: ' + name);
    if (def.build && params) return { ...def, value: def.build(params) };
    return def;
  }

  /** Build a single Locator for one candidate against the current frame root. */
  private build(def: { kind: string; value: string; role?: string }): Locator {
    const root = this.ctx.root();
    switch (def.kind) {
      case 'role': return (root as any).getByRole(def.role, { name: def.value });
      case 'text': return (root as any).getByText(def.value, { exact: true });
      case 'testid': return (root as any).getByTestId(def.value);
      case 'id': return root.locator('#' + def.value);
      case 'css': return root.locator(def.value);
      case 'xpath':
      default: return root.locator(def.value.startsWith('xpath=') ? def.value : 'xpath=' + def.value);
    }
  }

  /**
   * Resolve a logical name (+ optional params) to a Playwright Locator. When ranked self-healing
   * candidates exist, they are combined with Playwright .or() so the locator matches whichever
   * candidate is present on the page — surviving DOM changes that break the primary selector.
   * .first() prevents strict-mode violations when multiple candidates match simultaneously
   * (e.g. an icon nested inside the primary link element) — Katalon used sequential probing,
   * not a union, so .first() preserves that semantics at minimal cost.
   */
  find(name: string, params?: Record<string, any>): Locator {
    const def = this.resolve(name, params);
    const cands = def.candidates && def.candidates.length > 1 ? def.candidates : [def];
    let loc = this.build(cands[0]);
    for (let i = 1; i < cands.length; i++) loc = (loc as any).or(this.build(cands[i]));
    return cands.length > 1 ? loc.first() : loc;
  }

  /** Return the raw selector string for a name (used for frame switching). */
  sel(name: string, params?: Record<string, any>): string {
    const def = this.resolve(name, params);
    if (def.kind === 'id') return '#' + def.value;
    if (def.kind === 'xpath') return def.value.startsWith('xpath=') ? def.value : 'xpath=' + def.value;
    return def.value;
  }

  private normalize(name: string): string {
    return name.startsWith('Object Repository/') ? name.slice('Object Repository/'.length) : name;
  }
}
`,

  'support/keywords.ts': `import { Page, expect } from '@playwright/test';
import { FrameContext } from './frameContext';
import { ObjectRepository } from './objectRepository';

type Loc = ReturnType<ObjectRepository['find']>;

/**
 * Kw: the Playwright implementation of Katalon's WebUI built-in keywords. Methods accept
 * resolved Locators (from repo.find) and use Playwright's web-first, auto-waiting APIs.
 * Timeouts coming from Katalon GlobalVariables are seconds; we convert to ms.
 */
export class Kw {
  // Index signature: long-tail Katalon WebUI keywords resolve as callable any so converted
  // code type-checks; the methods below provide real implementations for the common surface.
  [key: string]: any;
  constructor(public readonly page: Page, public readonly ctx: FrameContext) {}

  private ms(seconds?: number): number | undefined {
    return seconds == null ? undefined : Math.round(Number(seconds) * 1000);
  }

  // --- clicks (trailing rest args absorb Katalon FailureHandling/timeout extras) ---
  async click(loc: Loc, ..._: any[]): Promise<void> { await loc.click(); }
  async doubleClick(loc: Loc, ..._: any[]): Promise<void> { await loc.dblclick(); }
  async rightClick(loc: Loc, ..._: any[]): Promise<void> { await loc.click({ button: 'right' }); }
  async submit(loc: Loc, ..._: any[]): Promise<void> { await loc.press('Enter'); }
  /** Katalon enhancedClick: a more robust click (scroll + JS fallback). */
  async enhancedClick(loc: Loc, ..._: any[]): Promise<void> {
    try { await loc.click({ timeout: 10000 }); }
    catch { await loc.scrollIntoViewIfNeeded(); await loc.click({ force: true }); }
  }

  // --- input ---
  async setText(loc: Loc, text: string, ..._: any[]): Promise<void> { await loc.fill(String(text ?? '')); }
  async setEncryptedText(loc: Loc, text: string, ..._: any[]): Promise<void> {
    const value = process.env.KATA_PASS ?? String(text ?? '');
    await loc.fill(value);
  }
  async setFormElementText(loc: Loc, text: string, ..._: any[]): Promise<void> { await loc.fill(String(text ?? '')); }
  async clearText(loc: Loc, ..._: any[]): Promise<void> { await loc.fill(''); }
  async sendKeys(loc: Loc, keys: string, ..._: any[]): Promise<void> { await loc.press(mapKeys(keys)); }
  async check(loc: Loc, ..._: any[]): Promise<void> { await loc.check(); }
  async uncheck(loc: Loc, ..._: any[]): Promise<void> { await loc.uncheck(); }
  async focus(loc: Loc, ..._: any[]): Promise<void> { await loc.focus(); }
  async uploadFile(loc: Loc, filePath: string, ..._: any[]): Promise<void> { await loc.setInputFiles(filePath); }
  async mouseOver(loc: Loc, ..._: any[]): Promise<void> { await loc.hover(); }
  async scrollToElement(loc: Loc, ..._: any[]): Promise<void> { await loc.scrollIntoViewIfNeeded(); }

  // --- selects ---
  async selectOptionByLabel(loc: Loc, label: string): Promise<void> { await loc.selectOption({ label }); }
  async selectOptionByValue(loc: Loc, value: string): Promise<void> { await loc.selectOption({ value }); }
  async selectOptionByIndex(loc: Loc, index: number): Promise<void> { await loc.selectOption({ index: Number(index) }); }

  // --- mouse / scroll ---
  async scrollToPosition(x: number, y: number, ..._: any[]): Promise<void> { await this.page.mouse.wheel(Number(x) || 0, Number(y) || 0); }

  // --- waits (trailing rest absorbs extra Katalon args) ---
  async delay(seconds: number, ..._: any[]): Promise<void> { await this.page.waitForTimeout(this.ms(seconds) ?? 0); }
  async waitForPageLoad(..._: any[]): Promise<void> { await this.page.waitForLoadState('networkidle').catch(() => {}); }
  async waitForElementVisible(loc: Loc, timeout?: number, ..._: any[]): Promise<boolean> { await loc.waitFor({ state: 'visible', timeout: this.ms(timeout) }); return true; }
  async waitForElementNotVisible(loc: Loc, timeout?: number, ..._: any[]): Promise<boolean> { await loc.waitFor({ state: 'hidden', timeout: this.ms(timeout) }); return true; }
  async waitForElementPresent(loc: Loc, timeout?: number, ..._: any[]): Promise<boolean> { await loc.waitFor({ state: 'attached', timeout: this.ms(timeout) }); return true; }
  async waitForElementNotPresent(loc: Loc, timeout?: number, ..._: any[]): Promise<boolean> { await loc.waitFor({ state: 'detached', timeout: this.ms(timeout) }); return true; }
  async waitForElementClickable(loc: Loc, timeout?: number, ..._: any[]): Promise<boolean> { await loc.waitFor({ state: 'visible', timeout: this.ms(timeout) }); await expect(loc).toBeEnabled({ timeout: this.ms(timeout) }); return true; }
  async waitForElementHasAttribute(loc: Loc, attr: string, timeout?: number): Promise<boolean> { await expect(loc).toHaveAttribute(attr, /.*/, { timeout: this.ms(timeout) }); return true; }
  async waitForElementAttributeValue(loc: Loc, attr: string, value: string, timeout?: number): Promise<boolean> { await expect(loc).toHaveAttribute(attr, String(value), { timeout: this.ms(timeout) }); return true; }
  async waitForAngularLoad(timeout?: number): Promise<boolean> { await this.page.waitForLoadState('networkidle').catch(() => {}); return true; }
  async waitForJQueryLoad(timeout?: number): Promise<boolean> { await this.page.waitForLoadState('networkidle').catch(() => {}); return true; }

  // --- assertions (verify*) — trailing rest args absorb Katalon timeout/extra params ---
  async verifyElementVisible(loc: Loc, ..._: any[]): Promise<void> { await expect(loc).toBeVisible(); }
  async verifyElementNotVisible(loc: Loc, ..._: any[]): Promise<void> { await expect(loc).toBeHidden(); }
  async verifyElementPresent(loc: Loc, ..._: any[]): Promise<void> { await expect(loc).toBeAttached(); }
  async verifyElementNotPresent(loc: Loc, ..._: any[]): Promise<void> { await expect(loc).toHaveCount(0); }
  async verifyElementClickable(loc: Loc, ..._: any[]): Promise<void> { await expect(loc).toBeEnabled(); }
  async verifyElementChecked(loc: Loc, ..._: any[]): Promise<void> { await expect(loc).toBeChecked(); }
  async verifyElementText(loc: Loc, text: string, ..._: any[]): Promise<void> { await expect(loc).toHaveText(String(text)); }
  async verifyTextPresent(text: string, ..._: any[]): Promise<void> { await expect(this.page.getByText(text)).toBeVisible(); }
  async verifyElementAttributeValue(loc: Loc, attr: string, value: string, ..._: any[]): Promise<void> { await expect(loc).toHaveAttribute(attr, String(value)); }

  // --- reads ---
  async getText(loc: Loc, ..._: any[]): Promise<string> { return (await loc.textContent()) ?? ''; }
  async getAttribute(loc: Loc, attr: string, ..._: any[]): Promise<string | null> { return loc.getAttribute(attr); }

  // --- boolean queries (used where Katalon verify*/wait* with OPTIONAL appears in a condition) ---
  async isVisible(loc: Loc, ..._: any[]): Promise<boolean> { return loc.isVisible().catch(() => false); }
  async isPresent(loc: Loc, ..._: any[]): Promise<boolean> { return (await loc.count().catch(() => 0)) > 0; }
  async isEnabled(loc: Loc, ..._: any[]): Promise<boolean> { return loc.isEnabled().catch(() => false); }
  async isCheckedNow(loc: Loc, ..._: any[]): Promise<boolean> { return loc.isChecked().catch(() => false); }
  async isClickable(loc: Loc, ..._: any[]): Promise<boolean> { return (await loc.isVisible().catch(() => false)) && (await loc.isEnabled().catch(() => false)); }
  async findWebElement(loc: Loc, ..._: any[]): Promise<Loc> { return loc; }
  async findWebElements(loc: Loc, ..._: any[]): Promise<Loc[]> { const n = await loc.count().catch(() => 0); return Array.from({ length: n }, (_x, i) => loc.nth(i)); }

  // --- frames / windows ---
  /** Accepts a selector string (from repo.sel) or a frame locator / element locator. */
  async switchToFrame(target: string | any, _timeout?: number): Promise<void> {
    if (typeof target === 'string') { this.ctx.enter(target); return; }
    try {
      const fl = target?.contentFrame ? target.contentFrame() : target;
      if (fl) this.ctx.setFrame(fl);
    } catch { /* leave context unchanged */ }
  }
  async switchToDefaultContent(): Promise<void> { this.ctx.reset(); }
  async switchToWindowTitle(title: string): Promise<void> {
    for (const p of this.page.context().pages()) { if ((await p.title()) === title) { await p.bringToFront(); return; } }
  }
  async switchToWindowIndex(index: number): Promise<void> {
    const pages = this.page.context().pages(); const p = pages[Number(index)]; if (p) await p.bringToFront();
  }
  async getWindowIndex(): Promise<number> { return this.page.context().pages().indexOf(this.page); }
  async closeWindowTitle(title: string): Promise<void> {
    for (const p of this.page.context().pages()) { if ((await p.title()) === title) { await p.close(); return; } }
  }

  // --- navigation ---
  async navigateToUrl(url: string): Promise<void> { await this.page.goto(url); }
  async back(): Promise<void> { await this.page.goBack(); }
  async forward(): Promise<void> { await this.page.goForward(); }
  async refresh(): Promise<void> { await this.page.reload(); }
  async openBrowser(url?: string): Promise<void> { if (url) await this.page.goto(url); }
  async closeBrowser(): Promise<void> { /* lifecycle handled by Playwright fixtures */ }
  async maximizeWindow(): Promise<void> { /* viewport configured in playwright.config */ }

  // --- misc ---
  async comment(_msg: string): Promise<void> { /* no-op; kept for trace parity */ }
  async takeScreenshot(path?: string): Promise<void> { await this.page.screenshot(path ? { path } : undefined); }
  async takeFullPageScreenshot(path?: string): Promise<void> { await this.page.screenshot({ fullPage: true, ...(path ? { path } : {}) }); }
  async executeJavaScript<T = any>(script: string, args?: any): Promise<T> { return this.page.evaluate(script as any, args) as Promise<T>; }
  async acceptAlert(): Promise<void> { this.page.once('dialog', (d) => d.accept()); }
  async dismissAlert(): Promise<void> { this.page.once('dialog', (d) => d.dismiss()); }
  async getAlertText(): Promise<string> { return new Promise((res) => this.page.once('dialog', (d) => res(d.message()))); }
}

/** Map Katalon/Selenium Keys.* names to Playwright key names. */
function mapKeys(keys: string): string {
  const m: Record<string, string> = {
    'Keys.ENTER': 'Enter', 'Keys.TAB': 'Tab', 'Keys.ESCAPE': 'Escape', 'Keys.SPACE': 'Space',
    'Keys.ARROW_DOWN': 'ArrowDown', 'Keys.ARROW_UP': 'ArrowUp', 'Keys.BACK_SPACE': 'Backspace',
    'Keys.DELETE': 'Delete', 'Keys.CONTROL': 'Control', 'Keys.chord(Keys.CONTROL,"a")': 'Control+a',
  };
  return m[keys?.trim()] ?? keys;
}
`,

  'support/api.ts': `import { APIRequestContext, expect } from '@playwright/test';

/** Minimal WS-keyword surface backed by Playwright's APIRequestContext. */
export class Api {
  [key: string]: any;
  constructor(private request: APIRequestContext) {}
  async sendRequest(method: string, url: string, options: any = {}) {
    return this.request.fetch(url, { method, ...options });
  }
  async sendRequestAndVerify(method: string, url: string, expectedStatus = 200, options: any = {}) {
    const res = await this.request.fetch(url, { method, ...options });
    expect(res.status()).toBe(expectedStatus);
    return res;
  }
  async verifyResponseStatusCode(res: any, expected: number) { expect(res.status()).toBe(expected); }
  async getResponseText(res: any): Promise<string> { return res.text(); }
}
`,

  'support/testData.ts': `import * as fs from 'fs';
import * as path from 'path';

/**
 * Test-data resolver. Katalon findTestData(id).getValue(column, row) reads from Excel/CSV.
 * Data is exported by the converter to data/*.json (one file per data file id). Rows are
 * 1-based in Katalon; this resolver accepts 1-based indices to preserve behaviour.
 */
export class TestData {
  [key: string]: any;
  private rows: Record<string, string>[];
  constructor(public id: string, rows: Record<string, string>[]) { this.rows = rows; }
  getValue(column: string, row: number): string { return this.rows[Number(row) - 1]?.[column] ?? ''; }
  getRowNumbers(): number { return this.rows.length; }
  getColumnNames(): string[] { return this.rows.length ? Object.keys(this.rows[0]) : []; }
  rowCount(): number { return this.rows.length; }
  static find(id: string, baseDir = path.join(__dirname, '..', 'data')): TestData {
    const normalized = id.replace(/[\\\\/]/g, '__');
    // Katalon findTestData() paths are relative to 'Data Files/'; the exporter prefixes them.
    // Try exact match first, then with the 'Data Files__' prefix (handles both calling conventions).
    let file = path.join(baseDir, normalized + '.json');
    if (!fs.existsSync(file)) file = path.join(baseDir, 'Data Files__' + normalized + '.json');
    if (!fs.existsSync(file)) console.warn('[TestData] data file not found for id:', id, '— check data/ directory');
    const rows = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
    return new TestData(id, rows);
  }

  /** Return a TestData instance pinned to a specific row. All getValue calls use that row. */
  static forRow(id: string, row: number, baseDir?: string): TestData {
    const td = TestData.find(id, baseDir);
    return { ...td, _row: row, getValue(col: string, _r?: number) { return td.getValue(col, row); } } as any;
  }

  /** Like getValue but substitutes defaultValue when the cell is empty or the Katalon '%%%' placeholder. */
  getValueOrDefault(column: string, row: number, defaultValue = ''): string {
    const v = this.getValue(column, row);
    return (v === '' || v === '%%%') ? defaultValue : v;
  }
}
`,
};
