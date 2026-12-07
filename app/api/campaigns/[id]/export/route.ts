import { q } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const HEADER = ['email', 'first_name', 'last_name', 'title', 'company', 'company_domain', 'industry', 'employees', 'location'];
const cell = (v: unknown) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@]/.test(s)) s = `'${s}`; // neutralise spreadsheet formula injection
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Streams the qualified leads in keyset-paginated pages, so memory stays flat for any list size. */
export async function GET(_: Request, { params }: { params: { id: string } }) {
  const [c] = await q(`SELECT name FROM campaigns WHERE id = $1`, [params.id]);
  if (!c) return new Response('Not found', { status: 404 });
  const enc = new TextEncoder();
  let last = '0';
  const stream = new ReadableStream<Uint8Array>({
    start(ctrl) { ctrl.enqueue(enc.encode(HEADER.join(',') + '\r\n')); },
    async pull(ctrl) {
      const rows = await q(
        `SELECT id, email, first_name, last_name, title, company, domain, industry, employees, location
         FROM leads WHERE campaign_id = $1 AND qualified AND id > $2 ORDER BY id LIMIT 2000`, [params.id, last]);
      if (!rows.length) return ctrl.close();
      last = rows[rows.length - 1].id;
      ctrl.enqueue(enc.encode(rows.map((r) => [r.email, r.first_name, r.last_name, r.title, r.company, r.domain, r.industry, r.employees, r.location].map(cell).join(',')).join('\r\n') + '\r\n'));
    },
  });
  const fname = c.name.replace(/[^\w\-]+/g, '_').slice(0, 60) || 'campaign';
  return new Response(stream, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${fname}_qualified.csv"` } });
}
