import type { KatalonProject, KatalonTestCase, KatalonStep } from '../types/index.js';

export interface DependencyGraph {
  /** test-case logical name -> set of test-case logical names it calls. */
  calls: Map<string, Set<string>>;
  /** reverse edges: test-case -> who calls it. */
  calledBy: Map<string, Set<string>>;
  /** object logical name -> how many steps reference it. */
  objectUsage: Map<string, number>;
  /** global variable name -> usage count. */
  globalUsage: Map<string, number>;
  /** keyword class name -> usage count. */
  keywordUsage: Map<string, number>;
}

export interface ComplexityScore {
  testCase: string;
  steps: number;
  branches: number;
  calls: number;
  customKeywordCalls: number;
  unknowns: number;
  /** 0..100 — higher = harder to convert. */
  score: number;
  band: 'low' | 'medium' | 'high';
}

export interface AnalysisResult {
  graph: DependencyGraph;
  complexity: ComplexityScore[];
  /** instance var name -> resolved keyword class (per test case), keyed `tcLogical::receiver`. */
  receiverClass: Map<string, string>;
}

/** Resolve cross-references on each test case (mutates `usedObjects` etc.) and build the graph. */
export function analyze(project: KatalonProject): AnalysisResult {
  const graph: DependencyGraph = {
    calls: new Map(),
    calledBy: new Map(),
    objectUsage: new Map(),
    globalUsage: new Map(),
    keywordUsage: new Map(),
  };
  const receiverClass = new Map<string, string>();
  const complexity: ComplexityScore[] = [];

  // Build a lookup of keyword simple-class names to resolve `new XYZ()` receivers.
  const keywordSimpleNames = new Set(project.keywords.map((k) => k.className.split('.').pop()!));

  for (const tc of project.testCases) {
    if (!tc.steps.length) continue;
    const usedObjects = new Set<string>();
    const usedGlobals = new Set<string>();
    const usedKeywords = new Set<string>();
    const callsTcs = new Set<string>();

    let branches = 0;
    let callCount = 0;
    let customKwCount = 0;
    let unknowns = 0;

    for (const step of tc.steps) {
      collectGlobals(step, usedGlobals);
      switch (step.kind) {
        case 'webui':
          if (step.objectRef?.logicalName) usedObjects.add(normalizeObj(step.objectRef.logicalName));
          break;
        case 'instanceCall':
          for (const r of step.objectRefs) if (r.logicalName) usedObjects.add(normalizeObj(r.logicalName));
          {
            const cls = receiverClass.get(`${tc.logicalName}::${step.receiver}`);
            if (cls) usedKeywords.add(cls);
          }
          customKwCount++;
          break;
        case 'customKeyword':
          usedKeywords.add(step.className);
          customKwCount++;
          break;
        case 'instantiate':
          if (keywordSimpleNames.has(step.className.split('.').pop()!)) {
            receiverClass.set(`${tc.logicalName}::${step.varName}`, step.className);
            usedKeywords.add(step.className);
          }
          break;
        case 'callTestCase':
          if (step.testCase) {
            callsTcs.add(normalizeTc(step.testCase));
            callCount++;
          }
          break;
        case 'controlFlow':
          if (/^(if|else|for|while|switch|case|catch)/.test(step.raw)) branches++;
          break;
        case 'unknown':
          unknowns++;
          break;
      }
    }

    tc.usedObjects = [...usedObjects];
    tc.usedGlobals = [...usedGlobals];
    tc.usedKeywords = [...usedKeywords];
    tc.callsTestCases = [...callsTcs];

    for (const o of usedObjects) graph.objectUsage.set(o, (graph.objectUsage.get(o) ?? 0) + 1);
    for (const g of usedGlobals) graph.globalUsage.set(g, (graph.globalUsage.get(g) ?? 0) + 1);
    for (const k of usedKeywords) graph.keywordUsage.set(k, (graph.keywordUsage.get(k) ?? 0) + 1);

    graph.calls.set(tc.logicalName, callsTcs);
    for (const callee of callsTcs) {
      if (!graph.calledBy.has(callee)) graph.calledBy.set(callee, new Set());
      graph.calledBy.get(callee)!.add(tc.logicalName);
    }

    complexity.push(scoreComplexity(tc, branches, callCount, customKwCount, unknowns));
  }

  return { graph, complexity, receiverClass };
}

function collectGlobals(step: KatalonStep, into: Set<string>) {
  const re = /GlobalVariable\.(\w+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(step.raw)) !== null) into.add(m[1]);
}

/** Strip a leading `Object Repository/` so usage keys are consistent with KatalonObject.logicalName. */
function normalizeObj(name: string): string {
  return name.startsWith('Object Repository/') ? name : 'Object Repository/' + name;
}
function normalizeTc(name: string): string {
  return name.startsWith('Test Cases/') ? name : 'Test Cases/' + name;
}

function scoreComplexity(
  tc: KatalonTestCase,
  branches: number,
  calls: number,
  customKwCount: number,
  unknowns: number,
): ComplexityScore {
  const steps = tc.steps.length;
  // weighted heuristic, clamped to 0..100
  const raw =
    steps * 0.2 + branches * 2 + calls * 1.5 + customKwCount * 1.2 + unknowns * 4;
  const score = Math.min(100, Math.round(raw));
  const band: ComplexityScore['band'] = score >= 60 ? 'high' : score >= 30 ? 'medium' : 'low';
  return { testCase: tc.logicalName, steps, branches, calls, customKeywordCalls: customKwCount, unknowns, score, band };
}
