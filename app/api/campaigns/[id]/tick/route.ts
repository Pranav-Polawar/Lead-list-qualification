import { NextResponse } from 'next/server';
import { tick } from '@/lib/pipeline';
import { snapshot } from '@/lib/summary';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Does up to ~40s of pipeline work, then returns the fresh snapshot. The client keeps calling this while status === 'processing'. */
export async function POST(_: Request, { params }: { params: { id: string } }) {
  await tick(params.id);
  const s = await snapshot(params.id);
  if (!s) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(s);
}
