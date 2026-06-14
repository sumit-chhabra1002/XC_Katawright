import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  toLogicalLines,
  splitArgs,
  normalizeTripleQuotes,
  extractCallArgs,
  stripBlockComments,
  stripLineComment,
  firstStringLiteral,
} from './groovyLex.js';

// ---------------------------------------------------------------------------
// toLogicalLines
// ---------------------------------------------------------------------------

describe('toLogicalLines', () => {
  test('basic single-line assignment yields one logical line', () => {
    const lines = toLogicalLines('def x = 42');
    assert.equal(lines.length, 1);
    assert.equal(lines[0].text, 'def x = 42');
    assert.equal(lines[0].line, 1);
  });

  test('multi-line call with trailing comma is joined', () => {
    const src = [
      'WebUI.click(',
      "  findTestObject('Foo'),",
      '  FailureHandling.STOP_ON_FAILURE',
      ')',
    ].join('\n');
    const lines = toLogicalLines(src);
    assert.equal(lines.length, 1);
    assert.match(lines[0].text, /WebUI\.click\(/);
    assert.match(lines[0].text, /FailureHandling/);
  });

  test('switch/case label terminates the logical line (no continuation)', () => {
    const src = [
      "switch (x) {",
      "  case 'A':",
      '    doA()',
      "  case 'B':",
      '    doB()',
      '}',
    ].join('\n');
    const lines = toLogicalLines(src);
    // switch, each case label, each body call and the closing } are separate
    const caseLines = lines.filter((l) => /^case\b/.test(l.text));
    assert.equal(caseLines.length, 2);
    // each case label should stand alone — not merged with the body call
    for (const cl of caseLines) {
      assert.doesNotMatch(cl.text, /doA|doB/);
    }
  });

  test('triple-quote heredoc is normalised to a single logical line', () => {
    const src = "def s = '''\nhello\nworld\n'''";
    const lines = toLogicalLines(src);
    assert.equal(lines.length, 1);
    // the multi-line literal should be collapsed (contains \\n escapes)
    assert.match(lines[0].text, /hello/);
    assert.match(lines[0].text, /world/);
  });

  test('Allman-brace: header line ending with ) merges with next-line {', () => {
    const src = [
      'def foo(int x)',
      '{',
      '  return x',
      '}',
    ].join('\n');
    const lines = toLogicalLines(src);
    // The first logical line should contain both the header and the opening brace
    const header = lines.find((l) => /def foo/.test(l.text));
    assert.ok(header, 'header line should exist');
    assert.match(header.text, /\{/);
  });

  test('line ending with dot continues onto next line', () => {
    const src = ['someObject.', '  callMethod()'].join('\n');
    const lines = toLogicalLines(src);
    assert.equal(lines.length, 1);
    assert.match(lines[0].text, /someObject\.\s*callMethod/);
  });

  test('line ending with = sign continues onto next line', () => {
    const src = ['def result =', '  someValue + 1'].join('\n');
    const lines = toLogicalLines(src);
    assert.equal(lines.length, 1);
    assert.match(lines[0].text, /def result =\s*someValue/);
  });

  test('blank lines are ignored and do not create empty logical lines', () => {
    const src = '\n\n  \ndef x = 1\n\n\ndef y = 2\n\n';
    const lines = toLogicalLines(src);
    assert.equal(lines.length, 2);
    assert.equal(lines[0].text, 'def x = 1');
    assert.equal(lines[1].text, 'def y = 2');
  });

  test('import statements become separate logical lines', () => {
    const src = [
      'import com.foo.Bar',
      'import com.baz.Qux',
      'def x = 1',
    ].join('\n');
    const lines = toLogicalLines(src);
    assert.equal(lines.length, 3);
  });

  test('line comment is stripped before continuation logic', () => {
    const src = ['def x = 1 // assign', 'def y = 2'].join('\n');
    const lines = toLogicalLines(src);
    assert.equal(lines.length, 2);
    assert.equal(lines[0].text, 'def x = 1');
  });

  test('unbalanced parens across three lines are merged', () => {
    const src = [
      'def result = someMethod(',
      '  arg1,',
      '  arg2)',
    ].join('\n');
    const lines = toLogicalLines(src);
    assert.equal(lines.length, 1);
    assert.match(lines[0].text, /arg2\)/);
  });
});

// ---------------------------------------------------------------------------
// splitArgs
// ---------------------------------------------------------------------------

describe('splitArgs', () => {
  test('simple comma-separated args', () => {
    const result = splitArgs("'hello', 'world', 42");
    assert.deepEqual(result, ["'hello'", "'world'", '42']);
  });

  test('nested parens are not split', () => {
    const result = splitArgs("foo(a, b), bar(c, d)");
    assert.deepEqual(result, ['foo(a, b)', 'bar(c, d)']);
  });

  test('string with comma inside is not split', () => {
    const result = splitArgs("'hello, world', 42");
    assert.deepEqual(result, ["'hello, world'", '42']);
  });

  test('empty string returns empty array', () => {
    const result = splitArgs('');
    assert.deepEqual(result, []);
  });

  test('single arg returns array with one element', () => {
    const result = splitArgs("findTestObject('Foo/Bar')");
    assert.deepEqual(result, ["findTestObject('Foo/Bar')"]);
  });

  test('nested brackets are not split', () => {
    const result = splitArgs("['a', 'b'], 'extra'");
    assert.deepEqual(result, ["['a', 'b']", "'extra'"]);
  });

  test('whitespace around args is trimmed', () => {
    const result = splitArgs('  a  ,  b  ,  c  ');
    assert.deepEqual(result, ['a', 'b', 'c']);
  });

  test('double-quoted string with comma inside is not split', () => {
    const result = splitArgs('"hello, world", 99');
    assert.deepEqual(result, ['"hello, world"', '99']);
  });
});

// ---------------------------------------------------------------------------
// normalizeTripleQuotes
// ---------------------------------------------------------------------------

describe('normalizeTripleQuotes', () => {
  test("triple single-quote becomes backtick template literal", () => {
    const result = normalizeTripleQuotes("'''hello world'''");
    assert.equal(result, '`hello world`');
  });

  test("triple double-quote with GString interpolation becomes template literal", () => {
    const result = normalizeTripleQuotes('"""hello ${name}"""');
    assert.equal(result, '`hello ${name}`');
  });

  test("triple single-quote escapes interpolation (no GString in single-quoted)", () => {
    const result = normalizeTripleQuotes("'''value ${notInterp}'''");
    assert.equal(result, '`value \\${notInterp}`');
  });

  test("multi-line triple-quoted string collapses newlines to \\n", () => {
    const result = normalizeTripleQuotes("'''line1\nline2\nline3'''");
    assert.equal(result, '`line1\\nline2\\nline3`');
  });

  test("degenerate four-quote run collapses to empty string", () => {
    // '''' is empty triple-quoted + trailing ' which normalizeTripleQuotes handles
    const result = normalizeTripleQuotes("''''");
    assert.equal(result, "''");
  });

  test("six single-quotes collapses to empty string pair", () => {
    const result = normalizeTripleQuotes("''''''");
    assert.equal(result, "''");
  });

  test("normal single-quoted string is preserved verbatim", () => {
    const result = normalizeTripleQuotes("'hello'");
    assert.equal(result, "'hello'");
  });

  test("triple-double-quote with backtick inside gets backtick escaped", () => {
    const result = normalizeTripleQuotes('"""has`backtick"""');
    assert.equal(result, '`has\\`backtick`');
  });
});

// ---------------------------------------------------------------------------
// extractCallArgs
// ---------------------------------------------------------------------------

describe('extractCallArgs', () => {
  test('basic call returns inner content', () => {
    const result = extractCallArgs("foo('bar', 42)");
    assert.equal(result, "'bar', 42");
  });

  test('nested parens are included verbatim', () => {
    const result = extractCallArgs("foo(bar(1, 2), 3)");
    assert.equal(result, 'bar(1, 2), 3');
  });

  test('returns null when no opening paren exists', () => {
    const result = extractCallArgs('someIdentifier');
    assert.equal(result, null);
  });

  test('empty parens return empty string', () => {
    const result = extractCallArgs('foo()');
    assert.equal(result, '');
  });

  test('afterIndex parameter skips earlier parens', () => {
    const result = extractCallArgs('first(a) second(b)', 8);
    assert.equal(result, 'b');
  });

  test('string with paren inside is handled correctly', () => {
    const result = extractCallArgs("foo('(nested)', bar)");
    assert.equal(result, "'(nested)', bar");
  });

  test('WebUI-style call with findTestObject nested arg', () => {
    const result = extractCallArgs("WebUI.click(findTestObject('Foo/btn'), FailureHandling.STOP)");
    assert.equal(result, "findTestObject('Foo/btn'), FailureHandling.STOP");
  });
});

// ---------------------------------------------------------------------------
// stripBlockComments
// ---------------------------------------------------------------------------

describe('stripBlockComments', () => {
  test('removes a simple block comment', () => {
    const result = stripBlockComments('before /* comment */ after');
    assert.match(result, /before/);
    assert.match(result, /after/);
    assert.doesNotMatch(result, /comment/);
  });

  test('preserves newlines inside block comments (line count intact)', () => {
    const src = 'before\n/* line1\nline2 */\nafter';
    const result = stripBlockComments(src);
    const lineCount = result.split('\n').length;
    assert.equal(lineCount, src.split('\n').length);
  });

  test('does not strip /* inside a string literal', () => {
    const result = stripBlockComments("def x = '/* not a comment */'");
    assert.match(result, /not a comment/);
  });
});

// ---------------------------------------------------------------------------
// stripLineComment
// ---------------------------------------------------------------------------

describe('stripLineComment', () => {
  test('strips trailing // comment', () => {
    const result = stripLineComment('def x = 1 // this is a comment');
    assert.equal(result.trim(), 'def x = 1');
  });

  test('does not strip // inside a string', () => {
    const result = stripLineComment("def url = 'http://example.com'");
    assert.equal(result, "def url = 'http://example.com'");
  });

  test('returns line unchanged if no comment', () => {
    const line = 'def x = 42';
    assert.equal(stripLineComment(line), line);
  });
});

// ---------------------------------------------------------------------------
// firstStringLiteral
// ---------------------------------------------------------------------------

describe('firstStringLiteral', () => {
  test('extracts first single-quoted string', () => {
    assert.equal(firstStringLiteral("findTestObject('Foo/Bar')"), 'Foo/Bar');
  });

  test('extracts first double-quoted string', () => {
    assert.equal(firstStringLiteral('call("hello")'), 'hello');
  });

  test('returns null when no string literal present', () => {
    assert.equal(firstStringLiteral('someIdentifier()'), null);
  });
});
