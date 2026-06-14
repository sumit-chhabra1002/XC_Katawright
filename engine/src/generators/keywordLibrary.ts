/**
 * Curated, hand-written Playwright ports of the highest-frequency Katalon custom keywords in
 * this project. When the helper generator finds a method here it emits a real implementation
 * instead of a Copilot-TODO stub, so the converted smoke flows actually drive the browser.
 *
 * Conventions: each entry says whether the method is `async` (does I/O — always awaited at
 * call sites) or sync (returns a value used inline). Methods returning a Locator/value are
 * sync so `let x = helper.foo(...)` needs no await. App-specific DOM patterns (Telerik combo,
 * nested frames) are ported to the standard pattern and marked REVIEW in a comment.
 */
export interface LibMethod {
  async: boolean;
  params: string; // TS parameter list
  ret: string; // TS return type (without Promise<>)
  body: string[]; // method body lines (indented 4 spaces relative to class)
}

export const KEYWORD_LIBRARY: Record<string, LibMethod> = {
  // ---------------- ActionHandler ----------------
  'ActionHandler.clean': {
    async: false, params: 'val: any', ret: 'string',
    body: [`return String(val ?? '').trim();`],
  },
  'ActionHandler.waitForSpinner': {
    async: true, params: 'isFrame: boolean = false, timeOut: number = 320', ret: 'void',
    body: [
      `await this.page.waitForLoadState('load').catch(() => {});`,
      `const loaderXpaths = ["//img[@id='imgUpdateProgress']", "//*[@id='divProgressDisplay']"];`,
      `for (const xpath of loaderXpaths) {`,
      `  const loader = this.kw.ctx.locator('xpath=' + xpath);`,
      `  if (await loader.isVisible().catch(() => false)) {`,
      `    await loader.waitFor({ state: 'hidden', timeout: Number(timeOut) * 1000 }).catch(() => {});`,
      `  }`,
      `}`,
    ],
  },
  'ActionHandler.checkAndSwitchToFrame': {
    async: true, params: 'to: any', ret: 'void',
    body: [
      `// REVIEW: switches into the frame represented by 'to' (a Locator pointing at an iframe).`,
      `try { const fl = (to as any).contentFrame(); if (fl) this.kw.ctx.setFrame(fl); } catch {}`,
    ],
  },
  'ActionHandler.getColIndex': {
    async: true, params: 'headerText: string, tableXpath: string', ret: 'number',
    body: [
      `const headers = this.kw.ctx.locator('xpath=' + tableXpath);`,
      `const count = await headers.count();`,
      `for (let i = 0; i < count; i++) {`,
      `  const t = (await headers.nth(i).textContent() ?? '').trim();`,
      `  if (t === headerText) return i + 1;`,
      `}`,
      `return -1;`,
    ],
  },

  // ---------------- ElementActions ----------------
  'ElementActions.getObjectByXpath': {
    async: false, params: 'xpath: string', ret: 'import("@playwright/test").Locator',
    body: [`return this.kw.ctx.locator('xpath=' + xpath);`],
  },
  'ElementActions.switchToMainFrame': {
    async: true, params: '', ret: 'void',
    body: [`this.kw.ctx.reset();`],
  },
  'ElementActions.spinner': {
    async: true, params: '', ret: 'void',
    body: [`await new ActionHandlerSpin(this.page, this.kw).wait();`],
  },
  'ElementActions.spinBack': {
    async: true, params: '', ret: 'void',
    body: [`await new ActionHandlerSpin(this.page, this.kw).wait();`],
  },
  'ElementActions.waitLoad': {
    async: true, params: '', ret: 'void',
    body: [`await this.page.waitForLoadState('networkidle').catch(() => {});`],
  },
  'ElementActions.highlight': {
    async: true, params: 'to: any', ret: 'void',
    body: [`try { await (to as any).first?.().scrollIntoViewIfNeeded?.(); } catch {}`],
  },
  'ElementActions.setTextByChecking': {
    async: true, params: 'to: any, text: any', ret: 'void',
    body: [
      `if (text === undefined || text === null || String(text) === '') return;`,
      `await to.waitFor({ state: 'visible' });`,
      `await to.fill(String(text));`,
    ],
  },
  'ElementActions.sendKeysByChecking': {
    async: true, params: 'to: any, text: any', ret: 'void',
    body: [
      `if (text === undefined || text === null || String(text) === '') return;`,
      `await to.waitFor({ state: 'visible' });`,
      `await to.click();`,
      `await to.type(String(text));`,
    ],
  },
  'ElementActions.visibleClickableClick': {
    async: true, params: 'to: any', ret: 'void',
    body: [
      `await to.waitFor({ state: 'visible' });`,
      `await to.scrollIntoViewIfNeeded();`,
      `await to.click();`,
    ],
  },
  'ElementActions.tryClicking': {
    async: true, params: 'to: any', ret: 'void',
    body: [
      `try { await to.click({ timeout: 8000 }); }`,
      `catch { await to.click({ force: true }); }`,
    ],
  },
  'ElementActions.selectValueFromDropdownWithText': {
    async: true, params: 'inputObj: any, itemObj: any, text: any', ret: 'void',
    body: [
      `// REVIEW: Telerik RadComboBox pattern — open the combo, then pick the item by text.`,
      `await inputObj.click();`,
      `await this.page.waitForTimeout(500);`,
      `await itemObj.waitFor({ state: 'visible' });`,
      `await itemObj.click();`,
    ],
  },
  'ElementActions.selectValueFromDropdown': {
    async: true, params: 'inputObj: any, itemObj: any', ret: 'void',
    body: [
      `await inputObj.click();`,
      `await this.page.waitForTimeout(500);`,
      `await itemObj.waitFor({ state: 'visible' });`,
      `await itemObj.click();`,
    ],
  },
  'ElementActions.selectValueFromDropdownWithScroll': {
    async: true, params: 'inputObj: any, itemObj: any', ret: 'void',
    body: [
      `await inputObj.click();`,
      `await this.page.waitForTimeout(500);`,
      `await itemObj.scrollIntoViewIfNeeded();`,
      `await itemObj.click();`,
    ],
  },
  'ElementActions.compareTwoValues': {
    async: true, params: 'expected: any, actual: any', ret: 'boolean',
    body: [`return String(expected).trim() === String(actual).trim();`],
  },

  // ---------------- ActionsToPerform ----------------
  'ActionsToPerform.getSafeValue': {
    async: false, params: 'data: any, columnName: string, row: number', ret: 'string',
    body: [
      `try { const v = data?.getValue ? data.getValue(columnName, row) : ''; return v == null ? '' : String(v); }`,
      `catch { return ''; }`,
    ],
  },
  'ActionsToPerform.switchToMainContentNestingFrame': {
    async: true, params: '', ret: 'void',
    body: [
      `// REVIEW: enters the main DuckCreek content iframe if present.`,
      `this.kw.ctx.reset();`,
      `const main = this.page.locator("iframe[name='mainContentIFrame'], iframe#mainContentIFrame");`,
      `if (await main.count().catch(() => 0)) { try { const fl = main.first().contentFrame(); if (fl) this.kw.ctx.setFrame(fl); } catch {} }`,
    ],
  },
  'ActionsToPerform.clickElementFast': {
    async: true, params: 'to: any, name: any = null', ret: 'void',
    body: [
      `const target = to ?? (name ? this.page.getByRole('button', { name: String(name) }) : null);`,
      `if (!target) return;`,
      `await target.waitFor({ state: 'visible' }).catch(() => {});`,
      `await target.click();`,
    ],
  },
  'ActionsToPerform.getTestObjectByName': {
    async: false, params: 'name: string, type: string', ret: 'import("@playwright/test").Locator',
    body: [
      `// REVIEW: resolves a dynamic element by visible name + UI type.`,
      `const root = this.kw.ctx.root();`,
      `if (/button/i.test(type)) return (root as any).getByRole('button', { name });`,
      `if (/iframe|frame/i.test(type)) return root.locator("iframe[name='" + name + "'], iframe[id*='" + name + "']");`,
      `if (/link/i.test(type)) return (root as any).getByRole('link', { name });`,
      `return root.locator("xpath=//*[normalize-space(text())='" + name + "']");`,
    ],
  },
  'ActionsToPerform.sendKeysByChecking': {
    async: true, params: 'to: any, text: any', ret: 'void',
    body: [
      `if (text === undefined || text === null || String(text) === '') return;`,
      `await to.waitFor({ state: 'visible' });`,
      `await to.click();`,
      `await to.type(String(text));`,
    ],
  },
};

/**
 * A tiny shared spinner helper referenced by ElementActions.spinner/spinBack, appended to
 * the ElementActions file so those methods have a concrete implementation.
 */
export const SPIN_HELPER = `
/** Shared loader-wait used by spinner()/spinBack(). */
class ActionHandlerSpin {
  constructor(private page: import('@playwright/test').Page, private kw: import('../support/keywords').Kw) {}
  async wait(timeOut = 320): Promise<void> {
    await this.page.waitForLoadState('load').catch(() => {});
    for (const xpath of ["//img[@id='imgUpdateProgress']", "//*[@id='divProgressDisplay']"]) {
      const loader = this.kw.ctx.locator('xpath=' + xpath);
      if (await loader.isVisible().catch(() => false)) {
        await loader.waitFor({ state: 'hidden', timeout: timeOut * 1000 }).catch(() => {});
      }
    }
  }
}
`;
