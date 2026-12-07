import { NextResponse } from 'next/server';
import { q } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const rows = await q(`SELECT id, name, status, stage, total_leads, created_at FROM campaigns ORDER BY created_at DESC LIMIT 200`);
  return NextResponse.json({ campaigns: rows });
}

export async function POST(req: Request) {
  const { name, pause_for_prompts } = await req.json();
  if (!name || !String(name).trim()) return NextResponse.json({ error: 'Campaign name is required' }, { status: 400 });
  const [row] = await q(`INSERT INTO campaigns (name, pause_for_prompts) VALUES ($1, $2) RETURNING id`, [String(name).trim().slice(0, 200), !!pause_for_prompts]);
  return NextResponse.json({ id: row.id });
}
