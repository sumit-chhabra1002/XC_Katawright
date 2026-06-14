import type { AnalysisResult } from '../analyze/analyzer.js';

export interface ConversionStats {
  projectName: string;
  scope: string;
  objects: number;
  parameterizedObjects: number;
  flakyLocators: number;
  upgradedLocators: number;
  selfHealingLocators: number;
  profiles: number;
  globals: number;
  keywordClasses: number;
  keywordMethods: number;
  learnedKeywords: number;
  flows: number;
  totalSteps: number;
  convertedSteps: number;
  copilotSteps: number;
  copilotTasks: number;
  confidence: { high: number; medium: number; low: number };
  behavioralCoverage: number;
  behavioralDrift: number;
  /** Sequence-order fidelity of converted actions (LCS over source vs output), 0..100. */
  behavioralOrderScore: number;
  /** Residue linter: runtime-landmine findings + parse failures in the generated output. */
  residueErrors: number;
  residueWarnings: number;
  /** Async corrector: floating-promise expression statements auto-fixed post-generation. */
  asyncFixes: number;
  /** Guided Copilot gap-fill tasks emitted to reports/COPILOT_PACKETS.md. */
  guidedTasks: number;
}

/** Build a JSON + Markdown migration report. */
export function buildReport(stats: ConversionStats, analysis: AnalysisResult): { json: string; markdown: string } {
  const stepRate = stats.totalSteps ? ((stats.convertedSteps / stats.totalSteps) * 100).toFixed(1) : '0';
  const json = JSON.stringify({ ...stats, stepConversionRate: Number(stepRate), complexity: analysis.complexity }, null, 2);

  const topComplex = [...analysis.complexity].sort((a, b) => b.score - a.score).slice(0, 10);

  const markdown = `# Katawright Migration Report — ${stats.projectName}

**Scope:** ${stats.scope}

## Conversion summary

| Metric | Value |
|---|---|
| Object Repository entries converted | ${stats.objects} |
| — parameterized (dynamic) | ${stats.parameterizedObjects} |
| — semantically upgraded (role/id/text) | ${stats.upgradedLocators} |
| — flagged flaky (review) | ${stats.flakyLocators} |
| Profiles / global variables | ${stats.profiles} / ${stats.globals} |
| Custom keyword classes / methods | ${stats.keywordClasses} / ${stats.keywordMethods} |
| Flows (test cases) converted | ${stats.flows} |
| **Total steps** | **${stats.totalSteps}** |
| — auto-converted | ${stats.convertedSteps} |
| — flagged for Copilot | ${stats.copilotSteps} |
| **Step auto-conversion rate** | **${stepRate}%** |
| Items needing review | ${stats.copilotTasks} |

## Confidence & verification

| Metric | Value |
|---|---|
| Confidence — high / medium / low | ${stats.confidence.high} / ${stats.confidence.medium} / ${stats.confidence.low} |
| **Round-trip behavioral coverage** | **${stats.behavioralCoverage}%** (${stats.behavioralDrift} drifted action(s)) |
| Behavioral order fidelity (sequence) | ${stats.behavioralOrderScore}% |
| **Runtime-residue gate** | **${stats.residueErrors === 0 ? 'CLEAN ✅' : stats.residueErrors + ' error(s) ❌'}** (${stats.residueWarnings} warning(s)) |
| Async corrector (floating promises auto-fixed) | ${stats.asyncFixes} |
| Self-healing locators (ranked fallbacks) | ${stats.selfHealingLocators} |
| Learned keyword mappings applied | ${stats.learnedKeywords} |

- **Per-line provenance & confidence:** every converted statement carries a \`// ⟵ source:line ·confidence\` marker (the dashboard renders these as a heatmap).
- **Runtime-residue gate:** \`reports/residue-report.json\` — every generated file is parse-validated and scanned for Java/Groovy idioms that compile but crash at runtime.
- **Behavioral diff:** \`reports/behavioral-diff.json\` lists any source action missing from the output and the per-flow order-fidelity score.
- **Locator health:** \`reports/locator-health.json\` lists self-healing fallbacks and flaky selectors.

## Guided gap-fill (works with GitHub Copilot — no API key needed)

${stats.guidedTasks === 0
    ? 'No gap-fill tasks — every statement converted deterministically.'
    : `\`reports/COPILOT_PACKETS.md\` contains **${stats.guidedTasks} guided task(s)** — each one is a ready-to-paste Copilot Chat prompt with the original Katalon source, the generated context, and the framework API cheat-sheet. Typical completion time: under a minute per task.`}

## Highest-complexity test cases (review first)

| Test case | Score | Steps | Branches | Calls | Custom KW | Unknown |
|---|---|---|---|---|---|---|
${topComplex.map((c) => `| ${c.testCase.replace(/^Test Cases\//, '')} | ${c.score} (${c.band}) | ${c.steps} | ${c.branches} | ${c.calls} | ${c.customKeywordCalls} | ${c.unknowns} |`).join('\n')}

## Next steps
1. \`cd\` into the generated framework, run \`npm install && npm run install:browsers\`.
2. \`npm run typecheck\` to confirm the framework compiles.
3. Search \`TODO(copilot)\`, open in VS Code, and complete each with the referenced prompt.
4. Configure \`BASE_URL\` / \`KATA_ENV\` and run \`npm test\`.
`;

  return { json, markdown };
}
