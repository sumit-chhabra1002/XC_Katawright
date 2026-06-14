import type { PlaywrightLocator } from '../types/index.js';
import { toPascalCase } from '../util/naming.js';

/**
 * Generate a Page Object class per Object Repository folder. POM is a typed, readable facade
 * over the central ObjectRepository registry: getters for static elements, methods for
 * parameterized ones. Keeping the registry as the single source of truth avoids duplicating
 * selector strings while still delivering the requested Page Object Model.
 */
export function generatePageObject(pageClass: string, locators: PlaywrightLocator[]): string {
  const seen = new Set<string>();
  const members: string[] = [];

  for (const loc of locators) {
    let name = loc.symbol;
    while (seen.has(name)) name = name + '_';
    seen.add(name);

    if (loc.isParameterized) {
      const params = loc.parameters.map((p) => `${p}: string`).join(', ');
      const paramObj = `{ ${loc.parameters.map((p) => p).join(', ')} }`;
      members.push(
        `  /** ${escComment(loc.source)} */\n` +
          `  ${name}(${params}): Locator {\n` +
          `    return this.repo.find(${str(loc.source)}, ${paramObj});\n` +
          `  }`,
      );
    } else {
      members.push(
        `  /** ${escComment(loc.source)} */\n` +
          `  get ${name}(): Locator {\n` +
          `    return this.repo.find(${str(loc.source)});\n` +
          `  }`,
      );
    }
  }

  return `import { Locator } from '@playwright/test';
import { ObjectRepository } from '../support/objectRepository';

/** AUTO-GENERATED Page Object — ${locators.length} elements. Facade over the Object Repository. */
export class ${pageClass} {
  constructor(private repo: ObjectRepository) {}

${members.join('\n\n')}
}
`;
}

/** Generate a barrel `pages/index.ts`. */
export function generatePagesIndex(pageClasses: string[]): string {
  const lines = pageClasses.map((c) => `export { ${c} } from './${c}';`);
  return lines.join('\n') + '\n';
}

const str = (s: string) => JSON.stringify(s);
const escComment = (s: string) => s.replace(/\*\//g, '* /');
export { toPascalCase };
