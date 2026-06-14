import { NextRequest, NextResponse } from 'next/server';
import { readOutputFile } from '@/lib/engine';

export const dynamic = 'force-dynamic';

/** Return the content of a generated file (path relative to the output dir). */
export async function GET(req: NextRequest) {
  const rel = req.nextUrl.searchParams.get('path');
  if (!rel) return NextResponse.json({ error: 'missing path' }, { status: 400 });
  const content = readOutputFile(rel);
  if (content === null) return NextResponse.json({ error: 'not found' }, { status: 404 });
  return NextResponse.json({ path: rel, content });
}
