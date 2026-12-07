import { NextResponse } from 'next/server';
import { q } from '@/lib/db';
import { resetForRerun } from '@/lib/pipeline';

export const dynamic = 'force-dynamic';

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const { action } = await req.json();
  const id = params.id;
  const [c] = await q(`SELECT status, icp_text, total_leads FROM campaigns WHERE id = $1`, [id]);
  if (!c) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  if (action === 'start') {
    if (c.status !== 'draft') return NextResponse.json({ error: 'Already started' }, { status: 409 });
    if (!c.icp_text) return NextResponse.json({ error: 'Upload an ICP PDF first' }, { status: 400 });
    if (!c.total_leads) return NextResponse.json({ error: 'No leads were imported' }, { status: 400 });
    await q(`UPDATE campaigns SET status='processing', stage='preprocess', error=NULL, updated_at=now() WHERE id=$1`, [id]);
  } else if (action === 'stop') {
    await q(`UPDATE campaigns SET status='paused', updated_at=now() WHERE id=$1 AND status='processing'`, [id]);
  } else if (action === 'resume') {
    await q(`UPDATE campaigns SET status='processing', error=NULL, updated_at=now() WHERE id=$1 AND status IN ('paused','failed')`, [id]);
  } else if (action === 'rerun') {
    if (c.status === 'draft') return NextResponse.json({ error: 'Start the campaign first' }, { status: 400 });
    await resetForRerun(id);
  } else {
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
