import { NextResponse } from 'next/server';
import { q } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET(req: Request, { params }: { params: { id: string } }) {
  const sp = new URL(req.url).searchParams;
  const page = Math.max(1, Number(sp.get('page')) || 1);
  const size = Math.min(200, Math.max(1, Number(sp.get('size')) || 50));
  const where = ['campaign_id = $1'];
  const p: unknown[] = [params.id];
  const add = (sql: string, v: unknown) => { p.push(v); where.push(sql.replace(/\?/g, `$${p.length}`)); };
  const cf = sp.get('company_fit'), tf = sp.get('title_fit'), st = sp.get('status'), s = sp.get('q')?.trim();
  if (cf === 'fit' || cf === 'no_fit') add('company_fit = ?', cf);
  if (tf === 'fit' || tf === 'no_fit') add('title_fit = ?', tf);
  if (st === 'qualified') where.push('qualified = true');
  else if (st === 'dropped') where.push(`status = 'dropped'`);
  if (s) add(`(email ILIKE '%' || ? || '%' OR company_raw ILIKE '%' || ? || '%')`, s);
  const w = where.join(' AND ');
  const [{ n }] = await q(`SELECT count(*)::int AS n FROM leads WHERE ${w}`, p);
  const rows = await q(
    `SELECT id, email, COALESCE(first_name, first_name_raw) AS first_name, last_name, title, COALESCE(company, company_raw) AS company,
            company_fit, title_fit, status, drop_reason, qualified
     FROM leads WHERE ${w} ORDER BY id LIMIT ${size} OFFSET ${(page - 1) * size}`, p);
  return NextResponse.json({ rows, total: n, page, size });
}
