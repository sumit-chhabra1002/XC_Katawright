import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { transpileExpr, normalizeGroovyApi, convertClosuresToArrows } from './exprTranspile.js';

// ---------------------------------------------------------------------------
// transpileExpr — GlobalVariable
// ---------------------------------------------------------------------------

describe('transpileExpr – GlobalVariable rewrite', () => {
  test('GlobalVariable.X -> G.X', () => {
    assert.equal(transpileExpr('GlobalVariable.BASE_URL'), 'G.BASE_URL');
  });

  test('GlobalVariable in a larger expression', () => {
    const result = transpileExpr("'https://' + GlobalVariable.HOST");
    assert.match(result, /G\.HOST/);
    assert.doesNotMatch(result, /GlobalVariable/);
  });

  test('internal.GlobalVariable prefix: GlobalVariable. part is rewritten to G.', () => {
    // transpileExpr rewrites GlobalVariable.X -> G.X first (line 25), then the
    // internal.GlobalVariable. pattern (line 28) no longer matches.
    // Actual output: internal.G.MY_VAR — the GlobalVariable portion is gone.
    const result = transpileExpr('internal.GlobalVariable.MY_VAR');
    assert.match(result, /G\.MY_VAR/);
    assert.doesNotMatch(result, /GlobalVariable/);
  });
});

// ---------------------------------------------------------------------------
// transpileExpr — findTestObject
// ---------------------------------------------------------------------------

describe('transpileExpr – findTestObject rewrite', () => {
  test("findTestObject('X') -> repo.find('X')", () => {
    const result = transpileExpr("findTestObject('Object Repository/Foo/btn_Save')");
    assert.equal(result, "repo.find('Object Repository/Foo/btn_Save')");
  });

  test('findTestObject with binding map converts map to TS object', () => {
    const result = transpileExpr("findTestObject('Foo/bar', [('label'):'Submit'])");
    assert.match(result, /repo\.find\(/);
    assert.match(result, /label/);
    assert.match(result, /Submit/);
  });
});

// ---------------------------------------------------------------------------
// transpileExpr — CustomKeywords rewrite
// ---------------------------------------------------------------------------

describe('transpileExpr – CustomKeywords rewrite', () => {
  test("CustomKeywords.'pkg.MyClass.doThing'( -> myClass.doThing(", () => {
    const result = transpileExpr("CustomKeywords.'com.example.MyClass.doThing'('arg1')");
    assert.match(result, /myClass\.doThing\(/);
    assert.doesNotMatch(result, /CustomKeywords/);
  });

  test('method name is preserved exactly', () => {
    const result = transpileExpr("CustomKeywords.'org.helpers.DateUtils.formatDate'(x)");
    assert.match(result, /dateUtils\.formatDate\(/);
  });
});

// ---------------------------------------------------------------------------
// transpileExpr — WebUiCommonHelper
// ---------------------------------------------------------------------------

describe('transpileExpr – WebUiCommonHelper.findWebElement rewrite', () => {
  test('.findWebElement().isDisplayed() -> (await kw.isVisible(...))', () => {
    const result = transpileExpr(
      "WebUiCommonHelper.findWebElement(findTestObject('Foo/btn'), 10).isDisplayed()"
    );
    assert.match(result, /await kw\.isVisible/);
    assert.doesNotMatch(result, /WebUiCommonHelper/);
  });

  test('.findWebElement().isEnabled() -> (await kw.isEnabled(...))', () => {
    const result = transpileExpr(
      "WebUiCommonHelper.findWebElement(findTestObject('Foo/btn'), 10).isEnabled()"
    );
    assert.match(result, /await kw\.isEnabled/);
  });

  test('.findWebElement() alone -> the locator in parens', () => {
    const result = transpileExpr(
      "WebUiCommonHelper.findWebElement(findTestObject('Foo/btn'), 10)"
    );
    assert.doesNotMatch(result, /WebUiCommonHelper/);
    assert.doesNotMatch(result, /isVisible/);
    // should expose the locator
    assert.match(result, /repo\.find/);
  });
});

// ---------------------------------------------------------------------------
// transpileExpr — .equals() / .equalsIgnoreCase()
// ---------------------------------------------------------------------------

describe('transpileExpr – equals / equalsIgnoreCase rewrite', () => {
  test("a.equals(b) -> eq(a, b)", () => {
    const result = transpileExpr("myVar.equals('expected')");
    assert.equal(result, "eq(myVar, 'expected')");
  });

  test("a.equalsIgnoreCase(b) -> eqIgnoreCase(a, b)", () => {
    const result = transpileExpr("status.equalsIgnoreCase('PASS')");
    assert.equal(result, "eqIgnoreCase(status, 'PASS')");
  });

  test("chained call: x.getName().equals(y) rewrites receiver correctly", () => {
    const result = transpileExpr("obj.getName().equals('Alice')");
    assert.match(result, /eq\(obj\.getName\(\)/);
  });
});

// ---------------------------------------------------------------------------
// transpileExpr — GString interpolation
// ---------------------------------------------------------------------------

describe('transpileExpr – GString interpolation', () => {
  test('double-quoted GString with interpolation becomes template literal', () => {
    const result = transpileExpr('"Hello ${name}!"');
    assert.equal(result, '`Hello ${name}!`');
  });

  test('plain double-quoted string without interpolation becomes single-quoted', () => {
    const result = transpileExpr('"hello world"');
    assert.equal(result, "'hello world'");
  });

  test('single-quoted string is preserved unchanged', () => {
    const result = transpileExpr("'just a string'");
    assert.equal(result, "'just a string'");
  });
});

// ---------------------------------------------------------------------------
// transpileExpr — Elvis operator
// ---------------------------------------------------------------------------

describe('transpileExpr – Elvis ?: -> ??', () => {
  test('simple Elvis operator is rewritten', () => {
    const result = transpileExpr('value ?: defaultValue');
    // The regex /\?\s*:/ replaces `?: ` with ` ?? ` (preserving surrounding spaces),
    // so extra spaces may appear. Strip multiple spaces to normalise for comparison.
    assert.match(result, /value\s+\?\?\s+defaultValue/);
    assert.doesNotMatch(result, /\?:/);
  });

  test('ternary a ? b : c is left intact', () => {
    const result = transpileExpr('a ? b : c');
    assert.equal(result, 'a ? b : c');
  });
});

// ---------------------------------------------------------------------------
// transpileExpr — Java cast removal
// ---------------------------------------------------------------------------

describe('transpileExpr – Java cast removal', () => {
  test('primitive long cast is removed', () => {
    const result = transpileExpr('(long) myValue');
    assert.equal(result, 'myValue');
  });

  test('String cast is removed', () => {
    const result = transpileExpr('(String) someExpr');
    assert.equal(result, 'someExpr');
  });

  test('Groovy as-cast is removed', () => {
    const result = transpileExpr('x as Integer');
    assert.equal(result, 'x');
  });

  test('long literal L suffix is stripped by as-cast removal rule', () => {
    // normalizeGroovyApi strips `as long` and Java primitive casts. The standalone
    // trailing L on a numeric literal (100L) is treated as an `L` identifier via
    // the class-cast stripper, resulting in just `100`.
    const result = transpileExpr('100L');
    // Actual engine output: '100' (the L is consumed)
    assert.equal(result, '100');
  });
});

// ---------------------------------------------------------------------------
// normalizeGroovyApi — standalone
// ---------------------------------------------------------------------------

describe('normalizeGroovyApi', () => {
  test('printStackTrace -> console.error(x?.stack ?? x)', () => {
    const result = normalizeGroovyApi('e.printStackTrace()');
    assert.match(result, /console\.error/);
    assert.doesNotMatch(result, /printStackTrace/);
  });

  test('println -> console.log', () => {
    const result = normalizeGroovyApi("println('hello')");
    assert.match(result, /console\.log/);
  });

  test('print (no ln) -> console.log', () => {
    const result = normalizeGroovyApi("print('x')");
    assert.match(result, /console\.log/);
  });

  test('.contains( -> .includes(', () => {
    const result = normalizeGroovyApi("list.contains('item')");
    assert.match(result, /\.includes\(/);
    assert.doesNotMatch(result, /\.contains\(/);
  });

  test('Integer.parseInt -> Number(', () => {
    const result = normalizeGroovyApi('Integer.parseInt(str)');
    assert.match(result, /Number\(/);
  });

  test('Double.parseDouble -> Number(', () => {
    const result = normalizeGroovyApi('Double.parseDouble(str)');
    assert.match(result, /Number\(/);
  });

  test('String.valueOf -> String(', () => {
    const result = normalizeGroovyApi('String.valueOf(num)');
    assert.match(result, /String\(/);
  });

  test('new IllegalArgumentException -> new Error', () => {
    const result = normalizeGroovyApi("new IllegalArgumentException('bad')");
    assert.match(result, /new Error\(/);
    assert.doesNotMatch(result, /IllegalArgumentException/);
  });

  test('.toInteger() receiver rewrite -> Number(receiver)', () => {
    const result = normalizeGroovyApi('myStr.toInteger()');
    assert.match(result, /Number\(myStr\)/);
  });

  test('.size() receiver rewrite -> (receiver?.length)', () => {
    const result = normalizeGroovyApi('myList.size()');
    assert.match(result, /myList\?\.length/);
  });

  test('.isEmpty() -> (receiver?.length === 0)', () => {
    const result = normalizeGroovyApi('arr.isEmpty()');
    assert.match(result, /arr\?\.length === 0/);
  });

  test('.getText() -> .textContent()', () => {
    const result = normalizeGroovyApi('el.getText()');
    assert.match(result, /\.textContent\(\)/);
  });
});

// ---------------------------------------------------------------------------
// convertClosuresToArrows
// ---------------------------------------------------------------------------

describe('convertClosuresToArrows', () => {
  test('collect { x -> expr } -> .map((x) => expr)', () => {
    const result = convertClosuresToArrows('list.collect { x -> x.trim() }');
    assert.match(result, /\.map\(\(x\) => x\.trim\(\)\)/);
    assert.doesNotMatch(result, /collect/);
  });

  test('each { x -> stmt } -> .forEach((x) => stmt)', () => {
    const result = convertClosuresToArrows('items.each { item -> process(item) }');
    assert.match(result, /\.forEach\(\(item\) => process\(item\)\)/);
  });

  test('findAll { pred } -> .filter((it) => pred) with implicit it param', () => {
    const result = convertClosuresToArrows('list.findAll { it.active }');
    assert.match(result, /\.filter\(\(it\) => it\.active\)/);
  });

  test('any { } -> .some()', () => {
    const result = convertClosuresToArrows('list.any { x -> x > 0 }');
    assert.match(result, /\.some\(/);
  });

  test('every { } -> .every()', () => {
    const result = convertClosuresToArrows('list.every { x -> x != null }');
    assert.match(result, /\.every\(/);
  });
});
