/**
 * Playwright target Intermediate Representation.
 *
 * The locator engine and keyword mapper produce these; the generators consume them.
 * Keeping a target IR (rather than emitting strings directly from parsers) means the
 * "what to generate" decision is separated from the "how to render TypeScript" decision,
 * which keeps the generators simple and testable.
 */

/** How a Playwright locator is built. Ordered loosely by Playwright preference. */
export type LocatorStrategy =
  | 'getByTestId'
  | 'getByRole'
  | 'getByLabel'
  | 'getByPlaceholder'
  | 'getByText'
  | 'id' // page.locator('#id')
  | 'css'
  | 'xpath';

/** Registry selector kind understood by the ObjectRepository runtime. */
export type SelectorKind = 'xpath' | 'css' | 'role' | 'text' | 'id' | 'testid';

/** One ranked locator candidate (for self-healing fallbacks). */
export interface LocatorCandidate {
  kind: SelectorKind;
  value: string;
  role?: string;
}

/** A converted locator for one Object Repository entry. */
export interface PlaywrightLocator {
  /** Source Katalon logical name (without the `Object Repository/` prefix). */
  source: string;
  /** Identifier safe for TS (camelCase), e.g. `btnSave`. */
  symbol: string;
  /** The page-object class this belongs to (derived from OR folder). */
  page: string;
  strategy: LocatorStrategy;
  /** Structured definition for the generated registry. */
  defKind: SelectorKind;
  /** css/xpath/id string, or accessible name for role/text. May contain `${param}`. */
  defValue: string;
  /** ARIA role when defKind === 'role'. */
  defRole?: string;
  /** Ranked self-healing candidates (primary first). Empty/1-length for parameterized locators. */
  candidates: LocatorCandidate[];
  /** If parameterized, the param names, e.g. `["labelText"]`. */
  parameters: string[];
  /** True if value contained `${...}` and must be emitted as a builder. */
  isParameterized: boolean;
  /** Quality flags surfaced in the report. */
  warnings: string[];
  /** Original selector for traceability / Copilot context. */
  originalMethod: string;
  originalValue: string;
}

/** A generated Page Object class. */
export interface PageObject {
  className: string;
  /** Output file path relative to framework root, e.g. `pages/AddAdditionalEPDetailsPage.ts`. */
  filePath: string;
  /** Source OR folder. */
  sourceFolder: string;
  locators: PlaywrightLocator[];
}

/** Confidence the engine has in a converted statement (drives the editor heatmap). */
export type Confidence = 'high' | 'medium' | 'low';

/** Result of mapping a single Katalon step to Playwright. */
export interface MappedStep {
  /** Generated TypeScript line(s). */
  code: string[];
  /** Imports this step requires (page object symbols, expect, etc.). */
  needs: string[];
  /** True if the engine could not fully map it (kept for back-compat; now rarely set). */
  needsCopilot: boolean;
  /** Conversion confidence — high (direct map), medium (ported helper / best-effort), low (review). */
  confidence?: Confidence;
  /** Original Groovy for traceability. */
  original: string;
}

/** A behavioral-fingerprint action, extracted from both Katalon source and Playwright output. */
export interface FingerprintAction {
  /** normalized verb: click | fill | select | wait | verify | navigate | frame | call | other */
  verb: string;
  /** target object logical name (or '') */
  target: string;
  /** optional value/argument summary */
  value?: string;
}


/** A converted reusable flow (from a callTestCase target / parameterized test case). */
export interface PlaywrightFlow {
  /** Function name, e.g. `desktopAttachScript`. */
  fnName: string;
  filePath: string;
  /** Params with TS types, e.g. `["dataFile: string", "iterator: number"]`. */
  params: string[];
  body: string[];
  /** Page objects this flow uses. */
  usesPages: string[];
}

/** A converted test spec. */
export interface PlaywrightTest {
  title: string;
  filePath: string;
  /** import lines. */
  imports: string[];
  body: string[];
  describeTitle: string;
}

/** A ported custom-keyword helper. */
export interface PlaywrightHelper {
  className: string;
  filePath: string;
  methods: { name: string; signature: string; body: string[]; needsCopilot: boolean }[];
  raw: string;
}

/** A single TODO that GitHub Copilot should finish. */
export interface CopilotTask {
  id: string;
  /** Where it lives in output. */
  file: string;
  /** Which prompt file applies, e.g. `convert-keyword`. */
  prompt: string;
  reason: string;
  /** Original Katalon source to give Copilot context. */
  originalSource: string;
}

/** The complete plan the generators turn into files. */
export interface ConversionPlan {
  frameworkName: string;
  pages: PageObject[];
  flows: PlaywrightFlow[];
  tests: PlaywrightTest[];
  helpers: PlaywrightHelper[];
  /** Global variables grouped into env config. */
  config: {
    envs: string[]; // profile names
    variablesByEnv: Record<string, Record<string, { value: string; type: string }>>;
  };
  copilotTasks: CopilotTask[];
}
