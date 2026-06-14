import type { CopilotTask } from '../types/index.js';

/**
 * Emit GitHub Copilot assist artifacts. Since the client has Copilot (not an Anthropic API
 * key), these files turn the flagged TODOs into Copilot-completable units: a repo-wide
 * instructions file that teaches Copilot the framework conventions, and task-specific prompt
 * files it can run against each TODO.
 */
export function generateCopilotFiles(tasks: CopilotTask[]): Record<string, string> {
  return {
    '.github/copilot-instructions.md': COPILOT_INSTRUCTIONS,
    '.github/prompts/convert-keyword.prompt.md': CONVERT_KEYWORD_PROMPT,
    '.github/prompts/convert-statement.prompt.md': CONVERT_STATEMENT_PROMPT,
    '.github/prompts/convert-locator.prompt.md': CONVERT_LOCATOR_PROMPT,
    '.github/COPILOT_TODOS.md': renderTaskIndex(tasks),
  };
}

const COPILOT_INSTRUCTIONS = `# GitHub Copilot Instructions — Katawright-converted Playwright framework

You are completing a Katalon → Playwright (TypeScript) migration produced by Katawright.
Most of the project is already converted. Your job is to finish the items marked
\`TODO(copilot)\`. Follow these conventions exactly.

## Framework conventions
- Tests use Playwright's \`@playwright/test\` runner. Prefer **web-first assertions**
  (\`await expect(locator).toBeVisible()\`) and **auto-waiting** locators; never add manual
  sleeps unless replicating an intentional Katalon delay.
- Resolve elements via the Object Repository: \`repo.find('Logical/Name', { param: value })\`
  returns a \`Locator\`. Use \`repo.sel(name, params)\` only for frame switching.
- Built-in actions go through the \`kw\` runtime (\`await kw.click(repo.find(...))\`,
  \`await kw.setText(repo.find(...), value)\`). See \`support/keywords.ts\` for the full surface.
- Frame switching is stateful via \`kw.switchToFrame(repo.sel(...))\` /
  \`kw.switchToDefaultContent()\`. Locators automatically resolve against the current frame.
- Global variables are on \`G\` (\`config/globals.ts\`). Test data via \`TestData.find(id)\`.
- Keep methods \`async\` and \`await\` every Playwright call.

## How to complete a TODO
1. Read the \`---- ORIGINAL KATALON GROOVY ----\` block in the TODO — it is the source of truth.
2. Translate its behaviour faithfully using the conventions above. Do not drop validations,
   waits, or branches.
3. Replace the \`throw new Error('TODO(copilot)...')\` stub with the real implementation.
4. Run \`npm run typecheck\` and the relevant test to verify.

## Do not
- Do not invent selectors; use the Object Repository.
- Do not weaken assertions or silently skip steps.
- Do not convert Mobile/Windows keywords to web actions without flagging it.
`;

const CONVERT_KEYWORD_PROMPT = `# Prompt: Convert a Katalon custom keyword method to Playwright

Apply to: \`utils/*.ts\` methods whose body is a \`TODO(copilot)\` stub.

Given the original Katalon Groovy in the method's doc comment, implement the method body in
TypeScript using the framework runtime:
- Element actions: \`this.kw.<action>(this.repo.find('Name', params))\`.
- Reads/Waits: use \`this.kw.waitForElement*\` / \`expect(...)\`.
- Selenium \`WebDriver\`/\`WebElement\` code → Playwright \`Locator\` equivalents.
- Apache POI Excel reads → read from the exported \`data/*.json\` via \`TestData\`.
- Shadow DOM (\`ShadowElementsHandler\`) → Playwright pierces shadow DOM by default; use
  normal locators / \`locator(...).locator(...)\`.
- Preserve every wait, retry, and assertion from the original.

Replace the \`throw new Error(...)\` line with the implementation. Keep the signature and
return type. Verify with \`npm run typecheck\`.
`;

const CONVERT_STATEMENT_PROMPT = `# Prompt: Convert a flagged Katalon statement to Playwright

Apply to: \`flows/**/*.ts\` lines marked \`// TODO(copilot): ...\` followed by \`// original: ...\`.

These are statements the deterministic converter could not translate with confidence —
typically Groovy closures (e.g. \`ActObj.exec({ ... }, value, condition)\`), multi-line
ternaries, or \`.each {}\` iterations.

For \`exec({ block }, value, condition)\`: this runs \`block\` only when \`condition\` is truthy
(usually \"only if \`value\` is non-empty\"). Convert to:
\`\`\`ts
if (condition && value) {
  // ... translate the block statements using kw/repo/G ...
}
\`\`\`
Translate every statement inside the closure using the framework conventions
(\`.github/copilot-instructions.md\`). Remove the TODO comment once done.
`;

const CONVERT_LOCATOR_PROMPT = `# Prompt: Improve a flagged locator

Apply to: entries in \`support/objectRepository.generated.ts\` flagged in \`COPILOT_TODOS.md\`
as flaky (absolute XPath, index-based, position()/last(), inline-style match).

Replace the brittle selector with a stable Playwright-preferred locator, in priority order:
1. \`data-testid\` -> \`{ kind: 'role' }\` is not applicable; prefer \`getByTestId\` (add a
   \`testid\` kind if needed).
2. ARIA role + accessible name -> \`{ kind: 'role', role: '...', value: 'Name' }\`.
3. Stable \`id\` -> \`{ kind: 'id', value: 'theId' }\`.
4. A scoped, attribute-based CSS -> \`{ kind: 'css', value: '...' }\`.
Verify the element still resolves uniquely on the page before committing.
`;

function renderTaskIndex(tasks: CopilotTask[]): string {
  const byPrompt = new Map<string, CopilotTask[]>();
  for (const t of tasks) {
    if (!byPrompt.has(t.prompt)) byPrompt.set(t.prompt, []);
    byPrompt.get(t.prompt)!.push(t);
  }
  let md = `# Copilot TODO index\n\n${tasks.length} item(s) flagged for completion.\n`;
  for (const [prompt, list] of byPrompt) {
    md += `\n## ${prompt} (${list.length})\n\nPrompt: \`.github/prompts/${prompt}.prompt.md\`\n\n`;
    for (const t of list.slice(0, 500)) {
      md += `- \`${t.file}\` — ${t.id} — ${t.reason}\n`;
    }
  }
  return md;
}
