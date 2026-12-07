import { q } from './db';
import { generatePrompts, classify } from './llm';
import { cleanCompanyName, cleanFirstName, cleanLastName } from './clean';
import { checkEmail } from './domain';

const BUDGET_MS = 40_000;   // each tick works for at most this long (Vercel function limit is 60s)
const COMPANY_BATCH = 25;   // companies per LLM call
const TITLE_BATCH = 60;     // titles per LLM call
const PARALLEL = 6;         // LLM calls in flight

type Stage = 'import' | 'preprocess' | 'prompts' | 'company_fit' | 'title_fit' | 'post_checks' | 'finalize' | 'completed';

async function isStopped(id: string) {
  const [r] = await q(`SELECT status FROM campaigns WHERE id = $1`, [id]);
  return !r || r.status !== 'processing';
}

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

/**
 * Advances a campaign for up to BUDGET_MS. Safe to call repeatedly and concurrently (a DB lease ensures
 * only one worker runs per campaign). Every stage is idempotent and persists its progress in the leads
 * table, so a stop / crash / redeploy resumes from the last completed batch.
 */
export async function tick(id: string): Promise<void> {
  const leased = await q(
    `UPDATE campaigns SET locked_until = now() + interval '75 seconds'
     WHERE id = $1 AND status = 'processing' AND (locked_until IS NULL OR locked_until < now()) RETURNING *`,
    [id],
  );
  if (!leased.length) return;
  const c = leased[0];
  const deadline = Date.now() + BUDGET_MS;
  try {
    let stage = c.stage as Stage;
    while (stage !== 'completed' && Date.now() < deadline) {
      const next = await runStage(c, stage, deadline);
      if (next === stage) break; // out of time or stopped; resume here next tick
      stage = next;
      await q(`UPDATE campaigns SET stage = $2, updated_at = now() WHERE id = $1`, [id, stage]);
      if (stage === 'company_fit' && c.pause_for_prompts) {
        await q(`UPDATE campaigns SET status = 'paused', pause_for_prompts = false WHERE id = $1`, [id]);
        break;
      }
    }
    if (stage === 'completed') {
      await q(`UPDATE campaigns SET status = 'completed', stage = 'completed', error = NULL, updated_at = now() WHERE id = $1 AND status = 'processing'`, [id]);
    }
  } catch (e: any) {
    await q(`UPDATE campaigns SET status = 'failed', error = $2, updated_at = now() WHERE id = $1`, [id, String(e?.message ?? e).slice(0, 500)]);
  } finally {
    await q(`UPDATE campaigns SET locked_until = NULL WHERE id = $1`, [id]);
  }
}

async function runStage(c: any, stage: Stage, deadline: number): Promise<Stage> {
  const id = c.id as string;
  switch (stage) {
    case 'import':
    case 'preprocess': {
      await q(`UPDATE leads SET status='dropped', drop_reason='blank_email'
               WHERE campaign_id=$1 AND status='ok' AND (email IS NULL OR email = '')`, [id]);
      await q(`UPDATE leads SET status='dropped', drop_reason='malformed_email'
               WHERE campaign_id=$1 AND status='ok'
                 AND email !~ '^[A-Za-z0-9._%+''-]+@[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)*\\.[A-Za-z]{2,}$'`, [id]);
      await q(`UPDATE leads SET status='dropped', drop_reason='duplicate_email'
               WHERE id IN (SELECT id FROM (
                 SELECT id, row_number() OVER (PARTITION BY email ORDER BY row_no, id) AS rn
                 FROM leads WHERE campaign_id=$1 AND status='ok') t WHERE rn > 1)`, [id]);
      return 'prompts';
    }

    case 'prompts': {
      const [cur] = await q(`SELECT icp_text, company_prompt, title_prompt FROM campaigns WHERE id=$1`, [id]);
      if (!cur.company_prompt?.trim() || !cur.title_prompt?.trim()) {
        if (!cur.icp_text?.trim()) throw new Error('No ICP text available to generate prompts from');
        const p = await generatePrompts(cur.icp_text);
        await q(`UPDATE campaigns SET company_prompt = COALESCE(NULLIF(company_prompt,''), $2),
                                      title_prompt = COALESCE(NULLIF(title_prompt,''), $3) WHERE id = $1`,
          [id, p.companyPrompt, p.titlePrompt]);
      }
      return 'company_fit';
    }

    case 'company_fit': {
      while (Date.now() < deadline) {
        if (await isStopped(id)) return stage;
        const [cur] = await q(`SELECT company_prompt FROM campaigns WHERE id=$1`, [id]);
        const rows = await q(
          `SELECT DISTINCT ON (company_sig) company_sig, company_raw, domain, industry, employees, location, description, company_extra
           FROM leads WHERE campaign_id=$1 AND status='ok' AND company_fit IS NULL
           ORDER BY company_sig LIMIT $2`, [id, COMPANY_BATCH * PARALLEL]);
        if (!rows.length) return 'title_fit';
        const sigs: string[] = [], fits: string[] = [];
        await Promise.all(chunk(rows, COMPANY_BATCH).map(async (batch) => {
          const items = batch.map((r: any, i: number) => ({
            id: i, name: r.company_raw, website: r.domain, industry: r.industry,
            employees: r.employees, location: r.location, description: r.description, more: r.company_extra,
          }));
          const res = await classify(cur.company_prompt, items);
          batch.forEach((r: any, i: number) => { sigs.push(r.company_sig); fits.push(res.get(i) ?? 'no_fit'); });
        }));
        await q(`UPDATE leads l SET company_fit = v.fit
                 FROM unnest($2::text[], $3::text[]) AS v(sig, fit)
                 WHERE l.campaign_id=$1 AND l.company_sig = v.sig AND l.status='ok' AND l.company_fit IS NULL`, [id, sigs, fits]);
      }
      return stage;
    }

    case 'title_fit': {
      await q(`UPDATE leads SET title_fit='no_fit'
               WHERE campaign_id=$1 AND status='ok' AND company_fit='fit' AND title_fit IS NULL AND title_key=''`, [id]);
      while (Date.now() < deadline) {
        if (await isStopped(id)) return stage;
        const [cur] = await q(`SELECT title_prompt FROM campaigns WHERE id=$1`, [id]);
        const rows = await q(
          `SELECT DISTINCT ON (title_key) title_key, title, title_extra
           FROM leads WHERE campaign_id=$1 AND status='ok' AND company_fit='fit' AND title_fit IS NULL
           ORDER BY title_key LIMIT $2`, [id, TITLE_BATCH * PARALLEL]);
        if (!rows.length) return 'post_checks';
        const keys: string[] = [], fits: string[] = [];
        await Promise.all(chunk(rows, TITLE_BATCH).map(async (batch) => {
          const res = await classify(cur.title_prompt, batch.map((r: any, i: number) => ({ id: i, title: r.title, context: r.title_extra })));
          batch.forEach((r: any, i: number) => { keys.push(r.title_key); fits.push(res.get(i) ?? 'no_fit'); });
        }));
        await q(`UPDATE leads l SET title_fit = v.fit
                 FROM unnest($2::text[], $3::text[]) AS v(k, fit)
                 WHERE l.campaign_id=$1 AND l.title_key = v.k AND l.status='ok' AND l.company_fit='fit' AND l.title_fit IS NULL`, [id, keys, fits]);
      }
      return stage;
    }

    case 'post_checks': {
      while (Date.now() < deadline) {
        if (await isStopped(id)) return stage;
        const rows = await q(
          `SELECT id, email, domain, first_name_raw, last_name, company_raw FROM leads
           WHERE campaign_id=$1 AND company_fit='fit' AND title_fit='fit' AND post_done=false
           ORDER BY id LIMIT 5000`, [id]);
        if (!rows.length) return 'finalize';
        const ids: string[] = [], reasons: string[] = [], fns: string[] = [], lns: string[] = [], cos: string[] = [];
        for (const r of rows) {
          ids.push(r.id);
          reasons.push(checkEmail(r.email, r.domain ?? ''));
          fns.push(cleanFirstName(r.first_name_raw));
          lns.push(cleanLastName(r.last_name));
          cos.push(cleanCompanyName(r.company_raw));
        }
        await q(`UPDATE leads l SET post_done = true,
                   status = CASE WHEN v.reason = 'ok' THEN 'ok' ELSE 'dropped' END,
                   drop_reason = NULLIF(v.reason, 'ok'),
                   first_name = v.fn, last_name = v.ln, company = v.co
                 FROM unnest($1::bigint[], $2::text[], $3::text[], $4::text[], $5::text[]) AS v(id, reason, fn, ln, co)
                 WHERE l.id = v.id`, [ids, reasons, fns, lns, cos]);
      }
      return stage;
    }

    case 'finalize': {
      await q(`UPDATE leads SET qualified = true
               WHERE campaign_id=$1 AND status='ok' AND company_fit='fit' AND title_fit='fit' AND post_done = true AND qualified = false`, [id]);
      return 'completed';
    }
  }
  return 'completed';
}

/** Clears all fit / post-check results (keeps preprocessing drops) so the fit stages can re-run with edited prompts. */
export async function resetForRerun(id: string): Promise<void> {
  await q(`UPDATE leads SET company_fit=NULL, title_fit=NULL, post_done=false, qualified=false, first_name=NULL, company=NULL,
             status='ok', drop_reason=NULL
           WHERE campaign_id=$1 AND (drop_reason IS NULL OR drop_reason IN ('personal_email','domain_mismatch'))`, [id]);
  await q(`UPDATE campaigns SET stage='company_fit', status='processing', error=NULL, locked_until=NULL, updated_at=now() WHERE id=$1`, [id]);
}
