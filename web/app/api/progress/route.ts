import { NextResponse } from 'next/server';
import { getProgress } from '@/lib/progress';

export const dynamic = 'force-dynamic';

/** Current conversion progress (polled by the pipeline view). */
export async function GET() {
  return NextResponse.json(getProgress());
}
