import { q } from './db';

export type Summary = {
  total: number; import_errors: number;
  blank: number; malformed: number; duplicate: number; after_cleaning: number;
  company_fit: number; company_no_fit: number; title_fit: number; title_no_fit: number;
  personal: number; domain_mismatch: number; qualified: number; progress: number;
};

export async function getCampaign(id: string) {
  const rows = await q(`SELECT * FROM campaigns WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

export async function getSummary(c: any): Promise<Summary> {
  const [r] = await q(
    `SELECT count(*)::int AS total,
       count(*) FILTER (WHERE drop_reason='blank_email')::int AS blank,
       count(*) FILTER (WHERE drop_reason='malformed_email')::int AS malformed,
       count(*) FILTER (WHERE drop_reason='duplicate_email')::int AS duplicate,
       count(*) FILTER (WHERE company_fit='fit')::int AS company_fit,
       count(*) FILTER (WHERE company_fit='no_fit')::int AS company_no_fit,
       count(*) FILTER (WHERE title_fit='fit')::int AS title_fit,
       count(*) FILTER (WHERE title_fit='no_fit')::int AS title_no_fit,
       count(*) FILTER (WHERE drop_reason='personal_email')::int AS personal,
       count(*) FILTER (WHERE drop_reason='domain_mismatch')::int AS domain_mismatch,
       count(*) FILTER (WHERE qualified)::int AS qualified
     FROM leads WHERE campaign_id = $1`,
    [c.id],
  );
  const [e] = await q(`SELECT count(*)::int AS n FROM import_errors WHERE campaign_id = $1`, [c.id]);
  const afterCleaning = r.total - r.blank - r.malformed - r.duplicate;
  const s: Summary = {
    ...r, import_errors: e.n, after_cleaning: afterCleaning, progress: 0,
  };
  s.progress = progressOf(c, s);
  return s;
}

function progressOf(c: any, s: Summary): number {
  if (c.status === 'completed') return 100;
  const frac = (done: number, total: number) => (total > 0 ? Math.min(1, done / total) : 1);
  switch (c.stage) {
    case 'import': return 0;
    case 'preprocess': return 3;
    case 'prompts': return 8;
    case 'company_fit': return Math.round(10 + 45 * frac(s.company_fit + s.company_no_fit, s.after_cleaning));
    case 'title_fit': return Math.round(55 + 30 * frac(s.title_fit + s.title_no_fit, s.company_fit));
    case 'post_checks': return 90;
    case 'finalize': return 97;
    default: return 100;
  }
}

export async function snapshot(id: string) {
  const campaign = await getCampaign(id);
  if (!campaign) return null;
  const { icp_text, ...rest } = campaign;
  return { campaign: { ...rest, has_icp: !!icp_text, icp_excerpt: (icp_text ?? '').slice(0, 3000) }, summary: await getSummary(campaign) };
}
