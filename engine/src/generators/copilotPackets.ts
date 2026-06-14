import type { ResidueReport } from '../qa/residueLinter.js';

/**
 * Copilot gap-fill packets — the "no API key" assist channel.
 *
 * For every line the deterministic engine flagged for human review (plus every runtime-residue
 * finding), emit a self-contained, ready-to-paste GitHub Copilot Chat prompt: the original
 * Katalon/Groovy source, the surrounding generated TypeScript, and the framework API
 * cheat-sheet. The person fixing it never has to reverse-engineer context — each task is a
 * sub-minute paste-and-apply instead of a debugging session.
 */

export interface GapTask {
  id: number;
  file: string;
  line: number; // 1-based
  kind: string;
  marker: string;
  context: string; // surrounding generated code
}

const MARKERS: { kind: string; re: RegExp }[] = [
  { kind: 'review', re: /\/\/ \[katawright\] review:/ },
  { kind: 'unconverted', re: /\/\/ unconverted \(review\):/ },
  { kind: 'mobile', re: /\/\/ mobile step \(no web equivalent\):/ },
  { kind: 'stub-flow', re: /TODO\(copilot\)/ },
];

const FENCE = '```';

/** Collect gap tasks from generated files + residue findings. */
export function collectGapTasks(files: Map<string, string>, residue: ResidueReport): GapTask[] {
  const tasks: GapTask[] = [];
  let id = 1;

  for (const [file, content] of files) {
    if (!file.endsWith('.ts')) continue;
    if (!file.startsWith('flows/') && !file.startsWith('utils/') && !file.startsWith('tests/')) continue;
    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const m = MARKERS.find((x) => x.re.test(lines[i]));
      if (!m) continue;
      tasks.push({
        id: id++, file, line: i + 1, kind: m.kind,
        marker: lines[i].trim().slice(0, 300),
        context: lines.slice(Math.max(0, i - 4), Math.min(lines.length, i + 5)).join('\n'),
      });
    }
  }

  for (const f of residue.findings.filter((x) => x.severity === 'error')) {
    const content = files.get(f.file);
    const lines = content ? content.split('\n') : [];
    tasks.push({
      id: id++, file: f.file, line: f.line, kind: 'residue:' + f.rule,
      marker: `${f.message} — ${f.excerpt}`,
      context: lines.slice(Math.max(0, f.line - 5), Math.min(lines.length, f.line + 4)).join('\n'),
    });
  }
  return tasks;
}

const CHEAT_SHEET = `## Framework API cheat-sheet (give this to Copilot as context)

| Need | API |
|---|---|
| Click / type / select | ${'`'}await kw.click(loc)${'`'} · ${'`'}await kw.setText(loc, value)${'`'} · ${'`'}await kw.selectOptionByLabel(loc, label)${'`'} |
| Resolve a locator | ${'`'}repo.find('Logical/Object/Name')${'`'} — params: ${'`'}repo.find('Name', { Key: value })${'`'} |
| Waits / assertions | ${'`'}await kw.waitForElementVisible(loc, seconds)${'`'} · ${'`'}await kw.verifyElementVisible(loc)${'`'} |
| Boolean queries (for if-conditions) | ${'`'}await kw.isVisible(loc)${'`'} · ${'`'}await kw.isPresent(loc)${'`'} · ${'`'}await kw.isEnabled(loc)${'`'} |
| Frames | ${'`'}await kw.switchToFrame(repo.sel('Name'))${'`'} · ${'`'}await kw.switchToDefaultContent()${'`'} |
| Global variables | ${'`'}G.VariableName${'`'} (from config/globals.ts; profile picked by KATA_ENV) |
| Test data | ${'`'}TestData.find('Folder/DataFileName').getValue('Column', rowNumber)${'`'} (1-based rows) |
| Helper keyword classes | ${'`'}const u = new CommonUtils(page, kw, repo); await u.method(...)${'`'} (classes in utils/) |
| Groovy semantics helpers | ${'`'}eq(a,b)${'`'} ${'`'}eqIgnoreCase(a,b)${'`'} ${'`'}truthy(v)${'`'} (from support/util) |
| Raw Playwright | ${'`'}page${'`'} is the live Page — full Playwright API is available |
`;

/** Render the packets markdown + JSON. */
export function renderGapPackets(tasks: GapTask[]): { markdown: string; json: string } {
  const json = JSON.stringify({ total: tasks.length, tasks }, null, 2);
  if (!tasks.length) {
    return {
      json,
      markdown: '# Copilot Gap-Fill Packets\n\nNo gap-fill tasks — every statement was converted deterministically and the runtime-residue gate is clean. ✅\n',
    };
  }

  const byFile = new Map<string, GapTask[]>();
  for (const t of tasks) {
    if (!byFile.has(t.file)) byFile.set(t.file, []);
    byFile.get(t.file)!.push(t);
  }

  const sections: string[] = [];
  for (const [file, list] of byFile) {
    const items = list.map((t) => `### Task ${t.id} — ${file}:${t.line} (${t.kind})

**Flag:** ${t.marker}

**Paste this into Copilot Chat** (with the file open):

${FENCE}
You are completing a Katalon-to-Playwright TypeScript conversion. In ${file} around line ${t.line}, this flagged code needs a working Playwright implementation that preserves the original Katalon behavior. Use the framework APIs: kw.* for WebUI keywords, repo.find('Name') for locators, G.* for globals, TestData.find(id).getValue(col,row) for data. Replace the flagged/commented code with executing TypeScript; keep surrounding code intact.

Context:
${t.context}
${FENCE}
`);
    sections.push(`## ${file} (${list.length} task(s))\n\n${items.join('\n')}`);
  }

  const markdown = `# Copilot Gap-Fill Packets

**${tasks.length} guided task(s).** Each is a self-contained prompt: open the file in VS Code,
paste the block into GitHub Copilot Chat, review the suggestion, apply. No Anthropic/OpenAI
key required — this works with your existing Copilot license.

> After fixing keyword-class methods in ${'`'}utils/${'`'}, run
> ${'`'}katawright learn-from <this-project-dir> <your-fixed-copy>${'`'}
> so the engine learns the correction and applies it automatically to every future conversion.

${CHEAT_SHEET}

---

${sections.join('\n\n---\n\n')}
`;
  return { markdown, json };
}
