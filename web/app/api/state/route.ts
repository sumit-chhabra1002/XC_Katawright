import { NextResponse } from 'next/server';
import { readReport, readTree, OUTPUT_DIR } from '@/lib/engine';
import fs from 'node:fs';

export const dynamic = 'force-dynamic';

/** Initial dashboard state: migration report + output file tree (if a conversion exists). */
export async function GET() {
  const exists = fs.existsSync(OUTPUT_DIR);
  return NextResponse.json({
    hasOutput: exists,
    report: exists ? readReport() : undefined,
    tree: exists ? readTree() : [],
  });
}
