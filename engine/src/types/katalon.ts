/**
 * Katalon Intermediate Representation (IR).
 *
 * These types model the *parsed* Katalon project — the output of the parser stage and
 * the input to analysis + generation. They are intentionally normalized: paths use
 * forward slashes and Katalon's "logical names" (e.g. `Object Repository/Foo/btn_Save`)
 * are preserved so the dependency graph can resolve references the way Katalon does.
 */

/** A selector entry inside an Object Repository `.rs` file. */
export interface KatalonSelector {
  /** XPATH | CSS | BASIC | IMAGE | ... (Katalon's `key`). */
  method: string;
  /** The raw selector value (may contain `${param}` placeholders). */
  value: string;
}

/** A parsed Object Repository entry (`.rs` → WebElementEntity / WebServiceRequestEntity). */
export interface KatalonObject {
  /** Logical name as Katalon references it, e.g. `Object Repository/Foo/btn_Save`. */
  logicalName: string;
  /** Leaf name, e.g. `btn_Save`. */
  name: string;
  /** Object Repository folder path (no leaf), e.g. `Add Additional E&P Details`. */
  folder: string;
  /** Absolute source file path. */
  sourcePath: string;
  description: string;
  guid: string;
  /** The chosen selector method (Katalon's `<selectorMethod>`). */
  selectorMethod: string;
  /** All available selectors keyed by method. */
  selectors: KatalonSelector[];
  /** Parameter names found in selectors, e.g. `["labelText"]`. */
  parameters: string[];
  /** True if this is an API request object (WebServiceRequestEntity) rather than a web element. */
  isApiRequest: boolean;
  /** For API objects: HTTP details. */
  api?: {
    method?: string;
    url?: string;
    headers?: Record<string, string>;
    body?: string;
  };
}

/** A GlobalVariable from a `.glbl` profile. */
export interface KatalonGlobalVariable {
  name: string;
  description: string;
  /** Raw Groovy init value, e.g. `'https://...'`, `5`, `[:]`, `findTestData('...')`. */
  initValue: string;
  valueType: 'STRING' | 'NUMBER' | 'BOOLEAN' | 'NULL' | 'EXPRESSION' | string;
  masked: boolean;
}

/** A parsed profile (`.glbl`). */
export interface KatalonProfile {
  name: string;
  isDefault: boolean;
  sourcePath: string;
  variables: KatalonGlobalVariable[];
}

/** A variable declared on a test case (`.tc` `<variable>`). */
export interface KatalonTestVariable {
  id: string;
  name: string;
  defaultValue: string;
  masked: boolean;
}

/** A method inside a custom keyword class (callable keyword or internal helper). */
export interface KatalonKeywordMethod {
  name: string;
  /** Parameter declarations as written, e.g. `["TestObject to", "String value"]`. */
  params: string[];
  returnType: string;
  /** Raw method body (Groovy). */
  body: string;
  /** Full raw method source incl. signature. */
  raw: string;
  /** True if the method carries the `@Keyword` annotation (publicly callable from tests). */
  isKeyword: boolean;
}

/** A parsed custom keyword class (`Keywords/**.groovy`). */
export interface KatalonKeywordClass {
  /** Fully-qualified class name incl. package, e.g. `org.test.CompactUtil`. */
  className: string;
  /** Package, e.g. `org.test` or '' for default package. */
  packageName: string;
  sourcePath: string;
  imports: string[];
  fields: string[];
  methods: KatalonKeywordMethod[];
  raw: string;
}

/** A reference to a Katalon test object inside a step, possibly parameterized. */
export interface ObjectRef {
  /** Logical name, e.g. `Object Repository/Foo/btn_Save`. */
  logicalName: string;
  /** `('key'):value` bindings from `findTestObject(name, [..])`. */
  bindings: Record<string, string>;
}

/** One parsed statement/step from a test-case script. */
export type KatalonStep =
  | { kind: 'webui'; keyword: string; args: string[]; objectRef?: ObjectRef; failureHandling?: string; raw: string; line: number }
  | { kind: 'ws'; keyword: string; args: string[]; raw: string; line: number }
  | { kind: 'mobile'; keyword: string; args: string[]; raw: string; line: number }
  | { kind: 'callTestCase'; testCase: string; bindings: Record<string, string>; failureHandling?: string; raw: string; line: number }
  | { kind: 'customKeyword'; className: string; method: string; args: string[]; raw: string; line: number }
  // call on a keyword-class instance, e.g. `action.waitForSpinner()` (receiver resolved via `instantiate`)
  | { kind: 'instanceCall'; receiver: string; method: string; args: string[]; objectRefs: ObjectRef[]; raw: string; line: number }
  // local variable declaration/assignment, e.g. `def country = CustomKeywords.'...'(...)`
  | { kind: 'localVar'; declType: string; name: string; rhs: string; raw: string; line: number }
  // object instantiation, e.g. `PolicyErrorHandler obj = new PolicyErrorHandler()`
  | { kind: 'instantiate'; varName: string; className: string; args: string[]; raw: string; line: number }
  | { kind: 'globalSet'; name: string; value: string; raw: string; line: number }
  // KeywordUtil.logInfo / markPassed / markFailed / markWarning
  | { kind: 'log'; level: string; message: string; raw: string; line: number }
  | { kind: 'controlFlow'; raw: string; line: number } // if/else/for/while/switch/case/try/break/continue/return/braces
  | { kind: 'comment'; text: string; raw: string; line: number }
  | { kind: 'unknown'; raw: string; line: number };

/** A parsed test-case script (`Scripts/**.groovy`) joined with its `.tc` metadata. */
export interface KatalonTestCase {
  /** Logical name, e.g. `Test Cases/Flow/Desktop Attach Script`. */
  logicalName: string;
  name: string;
  /** Folder under Test Cases, e.g. `Flow`. */
  folder: string;
  /** `.tc` metadata file path (may be undefined if only the script exists). */
  tcPath?: string;
  /** `Scripts/**.groovy` path. */
  scriptPath: string;
  description: string;
  tags: string[];
  variables: KatalonTestVariable[];
  steps: KatalonStep[];
  rawScript: string;
  /** Referenced object-repo logical names (resolved during analysis). */
  usedObjects: string[];
  /** Referenced GlobalVariable names. */
  usedGlobals: string[];
  /** Test cases this one calls via callTestCase. */
  callsTestCases: string[];
  /** Custom keyword classes referenced. */
  usedKeywords: string[];
}

/** A run config inside a test suite. */
export interface KatalonSuiteRunEntry {
  testCaseOrSuite: string;
  profileName?: string;
  browser?: string;
  enabled: boolean;
}

/** A parsed test suite or suite collection (`.ts`). */
export interface KatalonTestSuite {
  logicalName: string;
  name: string;
  folder: string;
  sourcePath: string;
  isCollection: boolean;
  executionMode: 'PARALLEL' | 'SEQUENTIAL' | string;
  maxConcurrentInstances: number;
  delayBetweenInstances: number;
  entries: KatalonSuiteRunEntry[];
}

/** A test-data file reference (`.dat` descriptor / Excel under Include). */
export interface KatalonTestData {
  logicalName: string;
  name: string;
  sourcePath: string;
  /** EXCEL | CSV | DB | ... */
  type: string;
  /** Resolved data source path (e.g. the .xlsx) if discoverable. */
  dataSourcePath?: string;
  sheetName?: string;
}

/** The whole parsed project. */
export interface KatalonProject {
  rootPath: string;
  name: string;
  objects: KatalonObject[];
  profiles: KatalonProfile[];
  keywords: KatalonKeywordClass[];
  testCases: KatalonTestCase[];
  testSuites: KatalonTestSuite[];
  testData: KatalonTestData[];
  /** Files we found but did not classify (for the report). */
  unclassified: string[];
}
