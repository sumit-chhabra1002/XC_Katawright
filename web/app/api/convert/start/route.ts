import { NextRequest, NextResponse } from 'next/server';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ENGINE_DIR, OUTPUT_DIR, WORKSPACE } from '@/lib/engine';
import { resetProgress, pushLog, setStage, finish, getProgress } from '@/lib/progress';

export const dynamic = 'force-dynamic';
export const maxDuration = 600;

/**
 * Kick off a conversion in the background and return immediately. Progress is written to the
 * shared in-memory store and read by GET /api/progress (poll-based live pipeline).
 * Accepts multipart `project` zip (+ optional scope) or JSON { inputPath, scope }.
 */
export async function POST(req: NextRequest) {
  if (getProgress().running) return NextResponse.json({ started: false, error: 'a conversion is already running' }, { status: 409 });

  const ctype = req.headers.get('content-type') || '';
  let inputPath = '';
  let scope: string | undefined;
  resetProgress();
  setStage(0, 'active');
  pushLog('Preparing input…');

  try {
    if (ctype.includes('multipart/form-data')) {
      const form = await req.formData();
      const file = form.get('project') as File | null;
      scope = (form.get('scope') as string)?.trim() || undefined;
      if (!file) { finish(false, undefined, 'no project zip'); return NextResponse.json({ started: false }, { status: 400 }); }
      pushLog(`Received ${file.name} (${(file.size / 1048576).toFixed(1)} MB) — extracting…`);
      inputPath = await extractUpload(file.name || 'project', Buffer.from(await file.arrayBuffer()));
    } else {
      const body = await req.json();
      inputPath = body.inputPath;
      scope = (body.scope || '').trim() || undefined;
    }
  } catch (e) {
    finish(false, undefined, (e as Error).message);
    return NextResponse.json({ started: false, error: (e as Error).message }, { status: 400 });
  }

  if (!inputPath || !fs.existsSync(inputPath)) {
    finish(false, undefined, 'input not found on server');
    return NextResponse.json({ started: false, error: 'input not found' }, { status: 400 });
  }

  // Run engine + typecheck in the background (do NOT await — return now so the client can poll).
  void runJob(inputPath, scope);
  return NextResponse.json({ started: true });
}

async function runJob(inputPath: string, scope: string | undefined) {
  try {
    await runEngine(inputPath, scope);
    await runTypecheck();
    let report: any;
    try { report = JSON.parse(fs.readFileSync(path.join(OUTPUT_DIR, 'migration-report.json'), 'utf8')); } catch {}
    for (let i = 0; i < 9; i++) setStage(i, 'done');
    finish(true, report);
  } catch (e) {
    finish(false, undefined, (e as Error).message);
  }
}

function lineToStage(line: string): number | null {
  if (/object repository/i.test(line)) return 1;
  if (/profiles|keyword classes|test cases|test suites/i.test(line)) return 2;
  if (/locators into|page objects/i.test(line)) return 4;
  if (/Ported .* keyword/i.test(line)) return 5;
  if (/Converted .* flows/i.test(line)) return 6;
  if (/Exported .* test-data/i.test(line)) return 7;
  if (/complete/i.test(line)) return 9;
  return null;
}

function runEngine(inputPath: string, scope: string | undefined): Promise<void> {
  return new Promise((resolve) => {
    const args = ['--import', 'tsx', path.join('src', 'cli.ts'), inputPath, '-o', OUTPUT_DIR, '--scope-label', scope || 'Full project'];
    if (scope) args.push('--scope', scope);
    const child = spawn(process.execPath, args, { cwd: ENGINE_DIR, shell: false });
    let buf = '';
    const handle = (data: Buffer) => {
      buf += data.toString();
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const raw of lines) {
        const line = raw.replace(/\x1b\[[0-9;]*m/g, '').replace(/^\s*[•✓]\s*/, '').trim();
        if (!line) continue;
        pushLog(line);
        const st = lineToStage(line);
        if (st !== null) { for (let s = 1; s <= st; s++) setStage(s, 'done'); setStage(Math.min(st + 1, 8), 'active'); }
      }
    };
    child.stdout.on('data', handle);
    child.stderr.on('data', handle);
    child.on('error', (e) => { pushLog('engine error: ' + e.message); resolve(); });
    child.on('close', () => { for (let s = 0; s <= 8; s++) setStage(s, 'done'); resolve(); });
  });
}

function runTypecheck(): Promise<void> {
  return new Promise((resolve) => {
    setStage(9, 'active');
    pushLog('Final check: TypeScript compile…');
    if (!fs.existsSync(path.join(OUTPUT_DIR, 'node_modules'))) {
      pushLog('Skipping tsc (run npm install in the output to enable the compile gate).');
      setStage(9, 'done');
      return resolve();
    }
    const child = spawn('npx', ['tsc', '--noEmit'], { cwd: OUTPUT_DIR, shell: true });
    let errs = 0;
    const count = (d: Buffer) => { errs += (d.toString().match(/error TS/g) || []).length; };
    child.stdout.on('data', count);
    child.stderr.on('data', count);
    child.on('error', () => { setStage(9, 'done'); resolve(); });
    child.on('close', (code) => {
      pushLog(code === 0 ? '✓ TypeScript compile clean (0 errors)' : `tsc reported ${errs} type diagnostic(s)`);
      setStage(9, code === 0 ? 'done' : 'warn');
      resolve();
    });
  });
}

async function extractUpload(fileName: string, buf: Buffer): Promise<string> {
  fs.mkdirSync(WORKSPACE, { recursive: true });
  const zipPath = path.join(WORKSPACE, 'upload.zip');
  const base = fileName.replace(/\.zip$/i, '').replace(/[^A-Za-z0-9 _-]+/g, '').trim() || 'project';
  const dest = path.join(WORKSPACE, base);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(zipPath, buf);

  // Extract the zip. Windows 'tar' (bsdtar) can handle .zip but only on newer builds;
  // PowerShell's Expand-Archive is universally available on Windows 10+ and more reliable.
  // On non-Windows (Linux/macOS CI), fall back to 'unzip' then 'tar'.
  const isWin = process.platform === 'win32';
  await new Promise<void>((resolve, reject) => {
    let p: ReturnType<typeof spawn>;
    if (isWin) {
      // PowerShell Expand-Archive — handles .zip natively, exits non-zero on failure
      p = spawn('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-Command',
        `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${dest}' -Force`,
      ], { shell: false });
    } else {
      // Linux/macOS: prefer unzip, fall back to tar
      p = spawn('unzip', ['-q', '-o', zipPath, '-d', dest], { shell: false });
    }
    let stderr = '';
    p.stderr?.on('data', (d: Buffer) => { stderr += d.toString(); });
    p.on('error', (e) => reject(new Error(`zip extract failed: ${e.message}`)));
    p.on('close', (code) => {
      if (code !== 0) reject(new Error(`zip extract exited ${code}: ${stderr.slice(0, 200)}`));
      else resolve();
    });
  });

  // Walk the extracted tree (BFS) to find the Katalon project root — the directory that
  // directly contains 'Object Repository', 'Test Cases', and 'Profiles' subdirectories.
  const markers = ['Object Repository', 'Test Cases', 'Profiles'];
  const queue = [dest];
  while (queue.length) {
    const cur = queue.shift()!;
    const entries = fs.readdirSync(cur, { withFileTypes: true });
    if (markers.every((m) => entries.some((e) => e.isDirectory() && e.name === m))) return cur;
    for (const e of entries) if (e.isDirectory()) queue.push(path.join(cur, e.name));
  }
  throw new Error(
    `No Katalon project root found in the uploaded zip (looked for folders: ${markers.join(', ')}). ` +
    `Make sure you upload the original Katalon Studio project folder as a zip, not the converted Playwright output.`
  );
}
