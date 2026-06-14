import { NextResponse } from 'next/server';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { OUTPUT_DIR, ROOT } from '@/lib/engine';

export const dynamic = 'force-dynamic';

/**
 * Build a lean zip of the generated framework (excluding node_modules/reports) and stream it.
 * Uses `tar` (bsdtar ships with Win10+/macOS/Linux, writes zip via `-a` + `.zip`) with
 * --exclude; falls back to a .NET ZipFile PowerShell script if tar is unavailable.
 */
export async function GET() {
  if (!fs.existsSync(OUTPUT_DIR)) return NextResponse.json({ error: 'no output to download — run a conversion first' }, { status: 404 });
  const zipPath = path.join(ROOT, 'converted-framework.zip');
  try { if (fs.existsSync(zipPath)) fs.rmSync(zipPath, { force: true }); } catch {}

  const okTar = await run('tar', [
    '-a', '-c', '-f', zipPath,
    '-C', OUTPUT_DIR,
    '--exclude=node_modules', '--exclude=reports', '--exclude=test-results',
    '--exclude=playwright-report', '--exclude=tsconfig.backbone.json', '--exclude=.git',
    '.',
  ]);

  if (!okTar || !fs.existsSync(zipPath)) {
    const ok = await runPowerShellZip(OUTPUT_DIR, zipPath);
    if (!ok || !fs.existsSync(zipPath)) {
      return NextResponse.json({ error: 'failed to build zip on the server' }, { status: 500 });
    }
  }

  const buf = fs.readFileSync(zipPath);
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="converted-framework.zip"',
      'Content-Length': String(buf.length),
    },
  });
}

function run(cmd: string, args: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { shell: false });
    p.on('error', () => resolve(false));
    p.on('close', (c) => resolve(c === 0));
  });
}

/** Fallback: build the zip with .NET via a temp script file (avoids inline-quoting pitfalls). */
function runPowerShellZip(src: string, zip: string): Promise<boolean> {
  const scriptPath = path.join(ROOT, '.make-zip.ps1');
  const script = [
    `$src = ${JSON.stringify(src)}`,
    `$zip = ${JSON.stringify(zip)}`,
    `if (Test-Path $zip) { Remove-Item $zip -Force }`,
    `Add-Type -AssemblyName System.IO.Compression.FileSystem`,
    `$ex = 'node_modules','reports','test-results','playwright-report','.git'`,
    `$z = [System.IO.Compression.ZipFile]::Open($zip,'Create')`,
    `Get-ChildItem $src -Recurse -File | Where-Object { $p = $_.FullName.Substring($src.Length+1); -not ($ex | Where-Object { $p -like "$_*" -or $p -like "*\\$_\\*" }) -and $p -ne 'tsconfig.backbone.json' } | ForEach-Object {`,
    `  $rel = $_.FullName.Substring($src.Length+1).Replace('\\','/')`,
    `  [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z,$_.FullName,$rel) | Out-Null`,
    `}`,
    `$z.Dispose()`,
  ].join('\n');
  fs.writeFileSync(scriptPath, script, 'utf8');
  return run('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath]);
}
