import { NextResponse } from 'next/server';
import { q } from '@/lib/db';
import { snapshot } from '@/lib/summary';

export const dynamic = 'force-dynamic';
type Ctx = { params: { id: string } };

export async function GET(_: Request, { params }: Ctx) {
  const s = await snapshot(params.id).catch(() => null);
  if (!s) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(s);
}

export async function PATCH(req: Request, { params }: Ctx) {
  const b = await req.json();
  await q(`UPDATE campaigns SET company_prompt = COALESCE($2, company_prompt), title_prompt = COALESCE($3, title_prompt), updated_at = now() WHERE id = $1`,
    [params.id, typeof b.company_prompt === 'string' ? b.company_prompt : null, typeof b.title_prompt === 'string' ? b.title_prompt : null]);
  return NextResponse.json({ ok: true });
}

export async function DELETE(_: Request, { params }: Ctx) {
  await q(`DELETE FROM campaigns WHERE id = $1`, [params.id]);
  return NextResponse.json({ ok: true });
}
