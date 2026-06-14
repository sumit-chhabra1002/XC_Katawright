import { NextRequest, NextResponse } from 'next/server';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { runConversion, readTree, WORKSPACE } from '@/lib/engine';

export const dynamic = 'force-dynamic';
export const maxDuration = 600;

/**
 * Trigger a conversion. Two input modes:
 *  - multipart/form-data with a `project` zip file -> extracted to the workspace, then converted
 *  - application/json { inputPath, scope, scopeLabel } -> convert a Katalon project already on disk
 */
export async function POST(req: NextRequest) {
  const ctype = req.headers.get('content-type') || '';
  try {
    let inputPath: string;
    let scope: string | undefined;
    let scopeLabel: string | undefined;

    if (ctype.includes('multipart/form-data')) {
      const form = await req.formData();
      const file = form.get('project') as File | null;
      scope = (form.get('scope') as string) || undefined;
      scopeLabel = (form.get('scopeLabel') as string) || undefined;
      if (!file) return NextResponse.json({ ok: false, error: 'no project zip uploaded' }, { status: 400 });
      inputPath = await extractUpload(file);
    } else {
      const body = await req.json();
      inputPath = body.inputPath;
      scope = body.scope;
      scopeLabel = body.scopeLabel;
      if (!inputPath || !fs.existsSync(inputPath)) {
        return NextResponse.json({ ok: false, error: 'inputPath not found on server' }, { status: 400 });
      }
    }

    const result = await runConversion({ inputPath, scope, scopeLabel });
    return NextResponse.json({ ...result, tree: readTree() });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}

/** Save the uploaded zip and extract it, returning the detected Katalon project root. */
async function extractUpload(file: File): Promise<string> {
  fs.mkdirSync(WORKSPACE, { recursive: true });
  const zipPath = path.join(WORKSPACE, 'upload.zip');
  // Name the extraction folder after the uploaded zip so the report shows the real project name.
  const baseName = (file.name || 'project').replace(/\.zip$/i, '').replace(/[^A-Za-z0-9 _-]+/g, '').trim() || 'project';
  const dest = path.join(WORKSPACE, baseName);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.writeFileSync(zipPath, Buffer.from(await file.arrayBuffer()));
  fs.mkdirSync(dest, { recursive: true });

  // Prefer `tar` (bsdtar ships with Windows 10+/macOS/Linux and reads zip) — it is far faster
  // than PowerShell Expand-Archive on projects with many small files. Fall back to Expand-Archive.
  const ok = await tryExtract('tar', ['-xf', zipPath, '-C', dest]);
  if (!ok) {
    await new Promise<void>((resolve, reject) => {
      const ps = spawn('powershell', ['-NoProfile', '-Command', `Expand-Archive -Path "${zipPath}" -DestinationPath "${dest}" -Force`], { shell: true });
      ps.on('close', (c) => (c === 0 ? resolve() : reject(new Error('unzip failed'))));
    });
  }

  return detectKatalonRoot(dest);
}

/** Run an extractor; resolve true on exit 0, false on error/non-zero (so we can fall back). */
function tryExtract(cmd: string, args: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { shell: false });
    p.on('error', () => resolve(false));
    p.on('close', (c) => resolve(c === 0));
  });
}

/** Walk the extracted folder to find the directory containing Object Repository / Test Cases. */
function detectKatalonRoot(dir: string): string {
  const markers = ['Object Repository', 'Test Cases', 'Profiles'];
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop()!;
    const entries = fs.readdirSync(cur, { withFileTypes: true });
    const names = new Set(entries.filter((e) => e.isDirectory()).map((e) => e.name));
    if (markers.some((m) => names.has(m))) return cur;
    for (const e of entries) if (e.isDirectory()) stack.push(path.join(cur, e.name));
  }
  return dir;
}
