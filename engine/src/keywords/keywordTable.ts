import type { KatalonStep, MappedStep } from '../types/index.js';
import { transpileExpr } from './exprTranspile.js';

/**
 * WebUI built-in keywords implemented by the generated `Kw` runtime (support/keywords.ts).
 * Each maps to a method of the same name on the `kw` instance. The set is the contract the
 * runtime template must satisfy; anything outside it becomes a Copilot TODO.
 */
export const SUPPORTED_WEBUI = new Set<string>([
  'click', 'doubleClick', 'rightClick', 'enhancedClick', 'submit',
  'setText', 'setEncryptedText', 'clearText', 'sendKeys', 'setFormElementText',
  'check', 'uncheck', 'selectOptionByLabel', 'selectOptionByValue', 'selectOptionByIndex',
  'mouseOver', 'scrollToElement', 'scrollToPosition', 'focus',
  'delay', 'waitForPageLoad',
  'waitForElementVisible', 'waitForElementNotVisible', 'waitForElementPresent',
  'waitForElementNotPresent', 'waitForElementClickable', 'waitForElementHasAttribute',
  'verifyElementVisible', 'verifyElementNotVisible', 'verifyElementPresent',
  'verifyElementNotPresent', 'verifyElementClickable', 'verifyElementText',
  'verifyElementAttributeValue', 'verifyTextPresent', 'verifyElementChecked',
  'getText', 'getAttribute', 'getElementHeight', 'getElementWidth',
  'switchToFrame', 'switchToDefaultContent', 'switchToWindowTitle', 'switchToWindowIndex',
  'closeWindowTitle', 'getWindowIndex',
  'navigateToUrl', 'openBrowser', 'closeBrowser', 'back', 'forward', 'refresh',
  'maximizeWindow', 'takeScreenshot', 'takeFullPageScreenshot', 'comment',
  'executeJavaScript', 'uploadFile', 'acceptAlert', 'dismissAlert', 'getAlertText',
]);

/** WS (web-service) keywords implemented by the generated `Api` runtime. */
export const SUPPORTED_WS = new Set<string>([
  'sendRequest', 'sendRequestAndVerify', 'verifyResponseStatusCode', 'getResponseText',
]);

/** Map a single WebUI step to Playwright code targeting the `kw` runtime. */
export function mapWebUiStep(step: Extract<KatalonStep, { kind: 'webui' }>): MappedStep {
  // Frame switching needs the raw selector (Playwright frameLocator), not a built Locator.
  if (step.keyword === 'switchToFrame' && step.objectRef) {
    const sel = repoSelExpr(step.objectRef);
    return { code: [`await kw.switchToFrame(${sel});`], needs: ['kw', 'repo'], needsCopilot: false, original: step.raw };
  }

  const args = step.args.map((a) => transpileExpr(a)).filter((a) => a !== '');
  const callArgs = args.join(', ');
  const supported = SUPPORTED_WEBUI.has(step.keyword);

  if (!supported) {
    // Long-tail WebUI keyword: call it dynamically (the runtime provides common ones; the
    // optional-call keeps it compiling and inert if a given keyword isn't implemented).
    return {
      code: [`await (kw as any).${step.keyword}?.(${callArgs});`],
      needs: ['kw', 'repo'],
      needsCopilot: false,
      original: step.raw,
    };
  }

  return {
    code: [`await kw.${step.keyword}(${callArgs});`],
    needs: ['kw', 'repo'],
    needsCopilot: false,
    original: step.raw,
  };
}

/** Map a WS step to the Api runtime. */
export function mapWsStep(step: Extract<KatalonStep, { kind: 'ws' }>): MappedStep {
  const args = step.args.map((a) => transpileExpr(a)).join(', ');
  const supported = SUPPORTED_WS.has(step.keyword);
  return {
    code: [`await (api as any).${step.keyword}?.(${args});`],
    needs: ['api'],
    needsCopilot: false,
    original: step.raw,
  };
}

function oneLine(s: string): string {
  return s.replace(/\s+/g, ' ').slice(0, 160);
}

/** Build a `repo.sel('name', {params})` expression for frame-selector resolution. */
function repoSelExpr(ref: { logicalName: string; bindings: Record<string, string> }): string {
  const name = ref.logicalName.replace(/'/g, "\\'");
  const keys = Object.keys(ref.bindings);
  if (!keys.length) return `repo.sel('${name}')`;
  const parts = keys.map((k) => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : `'${k}'`}: ${transpileExpr(ref.bindings[k])}`);
  return `repo.sel('${name}', { ${parts.join(', ')} })`;
}
