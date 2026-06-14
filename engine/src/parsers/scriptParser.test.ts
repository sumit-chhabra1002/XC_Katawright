import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseScript } from './scriptParser.js';
import type { KatalonStep } from '../types/index.js';

// Helper: assert that the first step with a matching kind exists and return it.
function findStep<K extends KatalonStep['kind']>(
  steps: KatalonStep[],
  kind: K
): Extract<KatalonStep, { kind: K }> {
  const s = steps.find((s) => s.kind === kind) as Extract<KatalonStep, { kind: K }> | undefined;
  assert.ok(s, `Expected a step of kind '${kind}' but found none`);
  return s;
}

// ---------------------------------------------------------------------------
// WebUI step
// ---------------------------------------------------------------------------

describe('parseScript – WebUI steps', () => {
  test("WebUI.click(...) produces a webui step with keyword='click'", () => {
    const steps = parseScript("WebUI.click(findTestObject('Foo/btn_OK'))");
    const step = findStep(steps, 'webui');
    assert.equal(step.keyword, 'click');
  });

  test('WebUI step strips FailureHandling arg and records it', () => {
    const steps = parseScript(
      "WebUI.click(findTestObject('Foo/btn'), FailureHandling.STOP_ON_FAILURE)"
    );
    const step = findStep(steps, 'webui');
    assert.ok(step.failureHandling, 'failureHandling should be set');
    assert.match(step.failureHandling!, /FailureHandling/);
    // The FailureHandling arg should not be in args[]
    for (const a of step.args) assert.doesNotMatch(a, /FailureHandling/);
  });

  test('WebUI step captures objectRef logicalName', () => {
    const steps = parseScript(
      "WebUI.setText(findTestObject('Object Repository/Login/txt_Username'), 'admin')"
    );
    const step = findStep(steps, 'webui');
    assert.equal(step.objectRef?.logicalName, 'Object Repository/Login/txt_Username');
  });

  test('WebUI.verifyElementVisible produces webui step', () => {
    const steps = parseScript("WebUI.verifyElementVisible(findTestObject('Foo/elem'))");
    const step = findStep(steps, 'webui');
    assert.equal(step.keyword, 'verifyElementVisible');
  });
});

// ---------------------------------------------------------------------------
// GlobalVariable assignment
// ---------------------------------------------------------------------------

describe('parseScript – GlobalVariable assignment', () => {
  test("GlobalVariable.X = v produces a globalSet step", () => {
    const steps = parseScript("GlobalVariable.MY_VAR = 'hello'");
    const step = findStep(steps, 'globalSet');
    assert.equal(step.name, 'MY_VAR');
    assert.equal(step.value, "'hello'");
  });

  test("GlobalVariable.COUNTER = 0 preserves numeric RHS", () => {
    const steps = parseScript('GlobalVariable.COUNTER = 0');
    const step = findStep(steps, 'globalSet');
    assert.equal(step.name, 'COUNTER');
    assert.equal(step.value, '0');
  });
});

// ---------------------------------------------------------------------------
// Local variable declaration
// ---------------------------------------------------------------------------

describe('parseScript – local variable (def)', () => {
  test("def x = value produces a localVar step", () => {
    const steps = parseScript("def x = 'hello world'");
    const step = findStep(steps, 'localVar');
    assert.equal(step.name, 'x');
    assert.match(step.rhs, /hello world/);
  });

  test("typed declaration: String name = 'Alice' -> declType=String", () => {
    const steps = parseScript("String name = 'Alice'");
    const step = findStep(steps, 'localVar');
    assert.equal(step.name, 'name');
    assert.equal(step.declType, 'String');
  });

  test('bare def without initializer: def myVar -> localVar with empty rhs', () => {
    const steps = parseScript('def myVar');
    const step = findStep(steps, 'localVar');
    assert.equal(step.name, 'myVar');
    assert.equal(step.rhs, '');
  });
});

// ---------------------------------------------------------------------------
// Control flow
// ---------------------------------------------------------------------------

describe('parseScript – control flow', () => {
  test('if block produces controlFlow step', () => {
    const steps = parseScript("if (x > 0) {\n  doThing()\n}");
    const cfSteps = steps.filter((s) => s.kind === 'controlFlow');
    assert.ok(cfSteps.length >= 1, 'Should have at least one controlFlow step');
  });

  test('for loop produces controlFlow step', () => {
    const steps = parseScript("for (int i = 0; i < 10; i++) {\n  body()\n}");
    const cfSteps = steps.filter((s) => s.kind === 'controlFlow');
    assert.ok(cfSteps.length >= 1);
  });

  test('while loop produces controlFlow step', () => {
    const steps = parseScript("while (running) {\n  tick()\n}");
    const cfSteps = steps.filter((s) => s.kind === 'controlFlow');
    assert.ok(cfSteps.length >= 1);
  });

  test('return statement produces controlFlow step', () => {
    const steps = parseScript('return result');
    const cfSteps = steps.filter((s) => s.kind === 'controlFlow');
    assert.ok(cfSteps.length >= 1);
    assert.match(cfSteps[0].raw, /return/);
  });

  test('try/catch block produces controlFlow steps', () => {
    const src = [
      'try {',
      '  riskyOp()',
      '} catch (Exception e) {',
      '  handleError()',
      '}',
    ].join('\n');
    const steps = parseScript(src);
    const cfSteps = steps.filter((s) => s.kind === 'controlFlow');
    assert.ok(cfSteps.length >= 2);
  });
});

// ---------------------------------------------------------------------------
// callTestCase
// ---------------------------------------------------------------------------

describe('parseScript – callTestCase', () => {
  test("WebUI.callTestCase(...) produces callTestCase step", () => {
    const steps = parseScript(
      "WebUI.callTestCase(findTestCase('Test Cases/Login/TC_Login'), [:])"
    );
    const step = findStep(steps, 'callTestCase');
    assert.equal(step.testCase, 'Test Cases/Login/TC_Login');
  });

  test('callTestCase with binding map records bindings', () => {
    const steps = parseScript(
      "WebUI.callTestCase(findTestCase('Test Cases/Flow/TC_Search'), [('keyword'):'foo'])"
    );
    const step = findStep(steps, 'callTestCase');
    assert.equal(step.bindings['keyword'], "'foo'");
  });

  test('callTestCase with FailureHandling records it', () => {
    const steps = parseScript(
      "WebUI.callTestCase(findTestCase('Test Cases/A'), [:], FailureHandling.OPTIONAL)"
    );
    const step = findStep(steps, 'callTestCase');
    assert.match(step.failureHandling ?? '', /FailureHandling/);
  });
});

// ---------------------------------------------------------------------------
// CustomKeyword step
// ---------------------------------------------------------------------------

describe('parseScript – CustomKeywords', () => {
  test("CustomKeywords call produces customKeyword step", () => {
    const steps = parseScript(
      "CustomKeywords.'com.example.Utils.doLogin'('user', 'pass')"
    );
    const step = findStep(steps, 'customKeyword');
    assert.equal(step.className, 'com.example.Utils');
    assert.equal(step.method, 'doLogin');
  });

  test('customKeyword args are captured', () => {
    const steps = parseScript(
      "CustomKeywords.'org.helpers.Formatter.format'('YYYY-MM-DD', myDate)"
    );
    const step = findStep(steps, 'customKeyword');
    assert.equal(step.args.length, 2);
    assert.equal(step.args[0], "'YYYY-MM-DD'");
  });
});

// ---------------------------------------------------------------------------
// Unknown Groovy
// ---------------------------------------------------------------------------

describe('parseScript – unknown step', () => {
  test('unrecognised Groovy produces unknown step', () => {
    // Something the parser cannot classify deterministically
    const steps = parseScript('someArbitraryGroovyCall()');
    // It may be classified as instanceCall or unknown depending on receiver match
    const hasUnclassified = steps.some(
      (s) => s.kind === 'unknown' || s.kind === 'instanceCall'
    );
    assert.ok(hasUnclassified, 'Should have unknown or instanceCall step for unrecognised Groovy');
  });

  test('completely opaque expression -> unknown or instanceCall, not webui', () => {
    const steps = parseScript('xyz.abc.def()');
    // Should NOT be a webui step
    const webui = steps.filter((s) => s.kind === 'webui');
    assert.equal(webui.length, 0);
  });
});

// ---------------------------------------------------------------------------
// Local method definition
// ---------------------------------------------------------------------------

describe('parseScript – local method definition', () => {
  test('def String foo() { -> controlFlow step', () => {
    const src = ['def String getFoo() {', '  return "bar"', '}'].join('\n');
    const steps = parseScript(src);
    const cfSteps = steps.filter((s) => s.kind === 'controlFlow');
    assert.ok(cfSteps.length >= 1, 'method def should produce a controlFlow step');
    const methodStep = cfSteps.find((s) => /getFoo/.test(s.raw));
    assert.ok(methodStep, 'controlFlow step should contain the method name');
  });

  test('int parseValue(String s) { -> controlFlow step (typed return)', () => {
    const src = ['int parseValue(String s) {', '  return Integer.parseInt(s)', '}'].join('\n');
    const steps = parseScript(src);
    const cfSteps = steps.filter((s) => s.kind === 'controlFlow');
    assert.ok(cfSteps.length >= 1);
  });
});

// ---------------------------------------------------------------------------
// import / package lines are skipped
// ---------------------------------------------------------------------------

describe('parseScript – import/package skipping', () => {
  test('import lines are not emitted as steps', () => {
    const src = [
      'import com.kms.katalon.core.webui.keyword.WebUiBuiltInKeywords',
      'import com.kms.katalon.core.model.FailureHandling',
      "WebUI.click(findTestObject('Foo/btn'))",
    ].join('\n');
    const steps = parseScript(src);
    assert.ok(!steps.some((s) => s.raw?.startsWith('import')));
    assert.equal(steps.length, 1);
    assert.equal(steps[0].kind, 'webui');
  });

  test('package declaration is skipped', () => {
    const src = ['package com.example.tests', "def x = 'hello'"].join('\n');
    const steps = parseScript(src);
    assert.ok(!steps.some((s) => 'raw' in s && s.raw?.startsWith('package')));
  });
});

// ---------------------------------------------------------------------------
// Log steps
// ---------------------------------------------------------------------------

describe('parseScript – log steps', () => {
  test('KeywordUtil.logInfo produces log step', () => {
    const steps = parseScript("KeywordUtil.logInfo('Step started')");
    const step = findStep(steps, 'log');
    assert.equal(step.level, 'logInfo');
  });

  test('println produces log step with level=println', () => {
    const steps = parseScript("println('debug output')");
    const step = findStep(steps, 'log');
    assert.equal(step.level, 'println');
  });
});

// ---------------------------------------------------------------------------
// Mixed script
// ---------------------------------------------------------------------------

describe('parseScript – mixed realistic script', () => {
  test('multi-step script produces steps in order', () => {
    const src = [
      "import com.kms.katalon.core.webui.keyword.WebUiBuiltInKeywords as WebUI",
      "WebUI.openBrowser('https://example.com')",
      "def title = WebUI.getWindowTitle()",
      "GlobalVariable.LAST_TITLE = title",
      "if (title == 'Home') {",
      "  WebUI.click(findTestObject('Foo/btn'))",
      '}',
    ].join('\n');
    const steps = parseScript(src);
    const kinds = steps.map((s) => s.kind);
    assert.ok(kinds.includes('webui'), 'should have webui step');
    assert.ok(kinds.includes('localVar'), 'should have localVar step');
    assert.ok(kinds.includes('globalSet'), 'should have globalSet step');
    assert.ok(kinds.includes('controlFlow'), 'should have controlFlow step');
  });
});
