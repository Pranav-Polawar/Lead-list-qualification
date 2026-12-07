import { NextResponse } from 'next/server';
import { q } from '@/lib/db';
import { mapRow, Mapped } from '@/lib/columns';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type Ok = { rowNo: number; raw: string; m: Mapped };

/** Receives one parsed chunk of CSV rows (the browser streams the file in ~500KB pieces) and bulk-inserts it. */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const body = await req.json();
  const rows: unknown[] = Array.isArray(body.rows) ? body.rows : [];
  const start = Number(body.startRow) || 1;
  const [c] = await q(`SELECT status FROM campaigns WHERE id = $1`, [params.id]);
  if (!c) return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
  if (c.status !== 'draft') return NextResponse.json({ error: 'Campaign already started' }, { status: 409 });

  const errs: [number, string][] = (Array.isArray(body.errors) ? body.errors : []).map((e: any) => [Number(e.row) || start, String(e.message).slice(0, 300)]);
  const ok: Ok[] = [];
  rows.forEach((r, i) => {
    try { ok.push({ rowNo: start + i, raw: JSON.stringify(r), m: mapRow(r as any) }); }
    catch (e: any) { errs.push([start + i, String(e?.message ?? e).slice(0, 300)]); }
  });

  if (ok.length) {
    const col = (f: (x: Ok) => unknown) => ok.map(f);
    await q(
      `INSERT INTO leads (campaign_id, row_no, raw, email, first_name_raw, last_name, title, company_raw, domain, industry, employees, location, description, company_extra, title_extra, company_sig, title_key)
       SELECT $1::uuid, t.row_no, t.raw::jsonb, t.email, t.fn, t.ln, t.title, t.company, t.domain, t.industry, t.employees, t.location, t.description, t.cextra, t.textra, t.sig, t.tkey
       FROM unnest($2::int[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[], $11::text[], $12::text[], $13::text[], $14::text[], $15::text[], $16::text[], $17::text[])
         AS t(row_no, raw, email, fn, ln, title, company, domain, industry, employees, location, description, cextra, textra, sig, tkey)`,
      [params.id, col((x) => x.rowNo), col((x) => x.raw), col((x) => x.m.email), col((x) => x.m.first_name_raw), col((x) => x.m.last_name),
        col((x) => x.m.title), col((x) => x.m.company_raw), col((x) => x.m.domain), col((x) => x.m.industry), col((x) => x.m.employees),
        col((x) => x.m.location), col((x) => x.m.description), col((x) => x.m.company_extra), col((x) => x.m.title_extra), col((x) => x.m.company_sig), col((x) => x.m.title_key)],
    );
  }
  if (errs.length) {
    await q(`INSERT INTO import_errors (campaign_id, row_no, message) SELECT $1::uuid, * FROM unnest($2::int[], $3::text[])`,
      [params.id, errs.map((e) => e[0]), errs.map((e) => e[1])]);
  }
  await q(`UPDATE campaigns SET total_leads = total_leads + $2, csv_filename = COALESCE($3, csv_filename), updated_at = now() WHERE id = $1`,
    [params.id, ok.length, body.filename ? String(body.filename).slice(0, 200) : null]);
  return NextResponse.json({ inserted: ok.length, errors: errs.length });
}
