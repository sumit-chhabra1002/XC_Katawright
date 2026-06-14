import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Server-side bridge to the Katawright engine. The web app reuses the proven CLI via a child
 * process (clean isolation, identical behaviour to terminal runs) and reads the generated
 * output directory for the dashboard.
 */

export const ROOT = path.resolve(process.cwd(), '..'); // C:\Katawright
export const ENGINE_DIR = path.join(ROOT, 'engine');
export const OUTPUT_DIR = path.join(ROOT, 'output');
export const WORKSPACE = path.join(ROOT, '.workspace');

export interface ConvertRequest {
  inputPath: string;
  scope?: string;
  scopeLabel?: string;
}

export interface ConvertResult {
  ok: boolean;
  log: string;
  stats?: any;
}

/**
 * Run a conversion via the engine CLI.
 *
 * IMPORTANT: we invoke `node --import tsx src/cli.ts …` with `shell: false`. Using a shell
 * (or `npx` with `shell: true`) concatenates argv unescaped, so an argument containing a
 * space — e.g. the scope `"Test Cases/Smoke/"` — gets split into two args and corrupts the
 * CLI input. With `shell: false` each array element is passed as one argv entry verbatim.
 */
export function runConversion(req: ConvertRequest): Promise<ConvertResult> {
  return new Promise((resolve) => {
    const args = ['--import', 'tsx', path.join('src', 'cli.ts'), req.inputPath, '-o', OUTPUT_DIR];
    if (req.scope) args.push('--scope', req.scope);
    if (req.scopeLabel) args.push('--scope-label', req.scopeLabel);

    const child = spawn(process.execPath, args, { cwd: ENGINE_DIR, shell: false });
    let log = '';
    child.stdout.on('data', (d) => (log += d.toString()));
    child.stderr.on('data', (d) => (log += d.toString()));
    child.on('error', (e) => resolve({ ok: false, log: 'spawn error: ' + e.message, stats: readReport() }));
    child.on('close', (code) => {
      const stats = readReport();
      resolve({ ok: code === 0, log: stripAnsi(log), stats });
    });
  });
}

export function readReport(): any | undefined {
  const p = path.join(OUTPUT_DIR, 'migration-report.json');
  if (!fs.existsSync(p)) return undefined;
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return undefined;
  }
}

export interface TreeNode {
  name: string;
  path: string; // relative to OUTPUT_DIR
  type: 'dir' | 'file';
  children?: TreeNode[];
  todos?: number;
}

const SKIP = new Set(['node_modules', '.git', 'reports', 'test-results', 'playwright-report']);

/** Build the output file tree for the explorer. */
export function readTree(dir = OUTPUT_DIR, rel = ''): TreeNode[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => !SKIP.has(e.name));
  const dirs = entries.filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name));
  const files = entries.filter((e) => e.isFile()).sort((a, b) => a.name.localeCompare(b.name));
  const nodes: TreeNode[] = [];
  for (const d of dirs) {
    const childRel = rel ? `${rel}/${d.name}` : d.name;
    nodes.push({ name: d.name, path: childRel, type: 'dir', children: readTree(path.join(dir, d.name), childRel) });
  }
  for (const f of files) {
    const childRel = rel ? `${rel}/${f.name}` : f.name;
    const todos = countTodos(path.join(dir, f.name));
    nodes.push({ name: f.name, path: childRel, type: 'file', todos });
  }
  return nodes;
}

function countTodos(file: string): number {
  if (!/\.(ts|tsx)$/.test(file)) return 0;
  try {
    const txt = fs.readFileSync(file, 'utf8');
    return (txt.match(/TODO\(copilot\)/g) || []).length;
  } catch {
    return 0;
  }
}

/** Safely read a file within OUTPUT_DIR (prevents path traversal). */
export function readOutputFile(relPath: string): string | null {
  const target = path.resolve(OUTPUT_DIR, relPath);
  if (!target.startsWith(OUTPUT_DIR)) return null;
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) return null;
  return fs.readFileSync(target, 'utf8');
}

function stripAnsi(s: string): string {
  return s.replace(/\x1b\[[0-9;]*m/g, '');
}
