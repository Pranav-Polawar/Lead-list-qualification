import { NextResponse } from 'next/server';
import pdf from 'pdf-parse/lib/pdf-parse.js';
import { q } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const form = await req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'No file uploaded' }, { status: 400 });
  try {
    const { text } = await pdf(Buffer.from(await file.arrayBuffer()));
    const clean = text.replace(/\u0000/g, '').trim();
    if (clean.length < 20) return NextResponse.json({ error: 'Could not extract text from this PDF (is it a scanned image?)' }, { status: 422 });
    await q(`UPDATE campaigns SET icp_text = $2, icp_filename = $3, updated_at = now() WHERE id = $1`, [params.id, clean.slice(0, 60000), file.name]);
    return NextResponse.json({ ok: true, chars: clean.length });
  } catch (e: any) {
    return NextResponse.json({ error: `Failed to read PDF: ${e?.message ?? e}` }, { status: 422 });
  }
}
