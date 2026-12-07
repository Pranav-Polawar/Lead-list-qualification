'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, fmt } from '@/lib/client';

type Snap = { campaign: any; summary: any };
const STEPS = ['Import', 'Clean', 'Company Fit', 'Title Fit', 'Finalize'];
const stepIndex = (stage: string, status: string) => {
  if (status === 'completed') return 5;
  return ({ import: 0, preprocess: 1, prompts: 1, company_fit: 2, title_fit: 3, post_checks: 4, finalize: 4, completed: 5 } as any)[stage] ?? 0;
};

export default function CampaignPage({ params }: { params: { id: string } }) {
  const id = params.id;
  const [snap, setSnap] = useState<Snap | null>(null);
  const [tab, setTab] = useState<'overview' | 'prompts' | 'leads'>('overview');
  const [err, setErr] = useState('');
  const looping = useRef(false);

  const refresh = useCallback(() => api<Snap>(`/api/campaigns/${id}`).then(setSnap).catch((e) => setErr(e.message)), [id]);
  useEffect(() => { refresh(); }, [refresh]);

  // Drives the pipeline: each tick call does ~40s of server work. Runs whenever the campaign is 'processing' –
  // so re-opening the page after a closed tab or a crash automatically resumes from the last completed batch.
  const status = snap?.campaign.status;
  useEffect(() => {
    if (status !== 'processing' || looping.current) return;
    looping.current = true;
    let cancelled = false;
    (async () => {
      try {
        while (!cancelled) {
          const s = await api<Snap>(`/api/campaigns/${id}/tick`, { method: 'POST' });
          setSnap(s);
          if (s.campaign.status !== 'processing') break;
          await new Promise((r) => setTimeout(r, 400));
        }
      } catch (e: any) { setErr(e.message); }
      finally { looping.current = false; }
    })();
    return () => { cancelled = true; looping.current = false; };
  }, [status, id]);

  async function control(action: string) {
    setErr('');
    try { await api(`/api/campaigns/${id}/control`, { json: { action } }); await refresh(); } catch (e: any) { setErr(e.message); }
  }

  if (!snap) return <p className="muted">{err || 'Loading…'}</p>;
  const { campaign: c, summary: s } = snap;
  const idx = stepIndex(c.stage, c.status);

  return (
    <>
      <div className="row between wrap">
        <div className="row"><Link href="/" className="muted">←</Link><h1>{c.name}</h1><span className={`badge ${c.status}`}>{c.status}</span></div>
        <div className="row">
          {c.status === 'processing' && <button className="btn" onClick={() => control('stop')}>Stop</button>}
          {(c.status === 'paused' || c.status === 'failed') && <button className="btn primary" onClick={() => control('resume')}>Resume</button>}
          {s.qualified > 0 && <a className="btn primary" href={`/api/campaigns/${id}/export`}>Export CSV</a>}
        </div>
      </div>
      {(err || c.error) && <div className="err">{err || c.error}</div>}

      {c.status !== 'draft' && (
        <div className="card">
          <div className="steps">{STEPS.map((l, i) => <div key={l} className={`step ${i < idx ? 'done' : i === idx ? 'cur' : ''}`}><div className="dot">{i < idx ? '✓' : ''}</div>{l}</div>)}</div>
          {c.status !== 'completed' && <>
            <div className="row between"><span className="muted">{c.status === 'processing' ? 'Processing leads…' : `Paused at: ${c.stage.replace('_', ' ')}`}</span><b>{s.progress}%</b></div>
            <div className="bar" style={{ marginTop: 8 }}><div style={{ width: `${s.progress}%` }} /></div>
          </>}
        </div>
      )}

      <div className="tabs">
        {(['overview', 'prompts', 'leads'] as const).map((t) => <button key={t} className={`tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>)}
      </div>

      {tab === 'overview' && <Overview s={s} c={c} />}
      {tab === 'prompts' && <Prompts id={id} c={c} onChange={refresh} control={control} />}
      {tab === 'leads' && <Leads id={id} />}
    </>
  );
}

function Stat({ l, v, cls = '' }: { l: string; v: number; cls?: string }) {
  return <div className={`stat ${cls}`}><div className="l">{l}</div><div className="v">{fmt(v)}</div></div>;
}

function Overview({ s, c }: { s: any; c: any }) {
  const rows: [string, number][] = [
    ['Blank emails (dropped)', s.blank], ['Malformed emails (dropped)', s.malformed], ['Duplicate emails (dropped)', s.duplicate],
    ['Rows that failed to parse during import', s.import_errors],
    ['Company no fit', s.company_no_fit], ['Title no fit', s.title_no_fit],
    ['Personal email (dropped)', s.personal], ['Domain mismatch (dropped)', s.domain_mismatch],
  ];
  return (
    <>
      <div className="stats">
        <Stat l="Total Imported" v={s.total} /><Stat l="After Cleaning" v={s.after_cleaning} />
        <Stat l="Company Fit" v={s.company_fit} /><Stat l="Title Fit" v={s.title_fit} />
      </div>
      <div className="stats">
        <Stat l="Dropped – Personal Email" v={s.personal} cls="warn" /><Stat l="Dropped – Domain Mismatch" v={s.domain_mismatch} cls="warn" />
        <Stat l="Final Qualified Leads" v={s.qualified} cls="good" />
      </div>
      <div className="card">
        <h2>Processing Breakdown</h2>
        <table><tbody>{rows.map(([l, v]) => <tr key={l}><td>{l}</td><td style={{ textAlign: 'right' }}><b>{fmt(v)}</b></td></tr>)}</tbody></table>
      </div>
      {c.icp_excerpt && <details className="card"><summary><b>ICP text</b> <span className="muted">({c.icp_filename})</span></summary><pre style={{ whiteSpace: 'pre-wrap' }}>{c.icp_excerpt}</pre></details>}
    </>
  );
}

function Prompts({ id, c, onChange, control }: { id: string; c: any; onChange: () => void; control: (a: string) => void }) {
  const [cp, setCp] = useState<string>(c.company_prompt ?? '');
  const [tp, setTp] = useState<string>(c.title_prompt ?? '');
  const [saved, setSaved] = useState(false);
  const loaded = useRef(!!c.company_prompt);
  useEffect(() => { // prompts are generated mid-pipeline; pick them up once they exist
    if (!loaded.current && c.company_prompt) { loaded.current = true; setCp(c.company_prompt); setTp(c.title_prompt ?? ''); }
  }, [c.company_prompt, c.title_prompt]);

  async function save() {
    await api(`/api/campaigns/${id}`, { method: 'PATCH', json: { company_prompt: cp, title_prompt: tp } });
    setSaved(true); setTimeout(() => setSaved(false), 1500); onChange();
  }
  if (!c.company_prompt && !cp) return <div className="card muted">Prompts are generated from the ICP once preprocessing finishes.</div>;
  return (
    <>
      <div className="card"><h2>Company-Fit Prompt</h2><textarea value={cp} onChange={(e) => setCp(e.target.value)} /></div>
      <div className="card"><h2>Title-Fit Prompt</h2><textarea value={tp} onChange={(e) => setTp(e.target.value)} /></div>
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn" onClick={save}>{saved ? 'Saved ✓' : 'Save prompts'}</button>
        <button className="btn primary" onClick={async () => { await save(); await control('rerun'); }}>Save &amp; re-run fit with these prompts</button>
        {c.status === 'paused' && c.stage === 'company_fit' && <button className="btn primary" onClick={async () => { await save(); await control('resume'); }}>Save &amp; continue</button>}
      </div>
      <p className="muted">Editing prompts does not change past results until you re-run. Re-running keeps the email cleaning results and only repeats company fit, title fit and the post-fit checks.</p>
    </>
  );
}

function Leads({ id }: { id: string }) {
  const [f, setF] = useState({ company_fit: 'all', title_fit: 'all', status: 'all', q: '' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ rows: any[]; total: number; size: number } | null>(null);
  const qs = new URLSearchParams({ ...f, page: String(page), size: '50' }).toString();
  useEffect(() => { const t = setTimeout(() => api(`/api/campaigns/${id}/leads?${qs}`).then(setData).catch(() => {}), 200); return () => clearTimeout(t); }, [id, qs]);
  const set = (k: string, v: string) => { setPage(1); setF({ ...f, [k]: v }); };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.size)) : 1;
  const sel = (k: keyof typeof f, opts: [string, string][]) => <select value={f[k]} onChange={(e) => set(k, e.target.value)}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
  return (
    <div className="card">
      <div className="filters">
        <input type="text" placeholder="Search email or company…" value={f.q} onChange={(e) => set('q', e.target.value)} />
        {sel('company_fit', [['all', 'Company Fit: All'], ['fit', 'Fit'], ['no_fit', 'No fit']])}
        {sel('title_fit', [['all', 'Title Fit: All'], ['fit', 'Fit'], ['no_fit', 'No fit']])}
        {sel('status', [['all', 'Status: All'], ['qualified', 'Qualified'], ['dropped', 'Dropped']])}
      </div>
      <div className="tablewrap"><table>
        <thead><tr><th>Email</th><th>First Name</th><th>Company</th><th>Title</th><th>Company Fit</th><th>Title Fit</th><th>Result</th></tr></thead>
        <tbody>
          {data?.rows.map((r) => (
            <tr key={r.id}>
              <td>{r.email || <span className="muted">—</span>}</td><td>{r.first_name}</td><td>{r.company}</td><td>{r.title}</td>
              <td>{r.company_fit ? <span className={`badge ${r.company_fit}`}>{r.company_fit.replace('_', ' ')}</span> : '—'}</td>
              <td>{r.title_fit ? <span className={`badge ${r.title_fit}`}>{r.title_fit.replace('_', ' ')}</span> : '—'}</td>
              <td>{r.qualified ? <span className="badge fit">qualified</span> : r.drop_reason ? <span className="badge dropped">{r.drop_reason.replace('_', ' ')}</span> : <span className="muted">—</span>}</td>
            </tr>
          ))}
          {data && !data.rows.length && <tr><td colSpan={7} className="muted">No leads match.</td></tr>}
        </tbody>
      </table></div>
      <div className="pager">
        <span className="muted">{data ? `${fmt((page - 1) * data.size + Math.min(1, data.total))}–${fmt(Math.min(page * data.size, data.total))} of ${fmt(data.total)}` : ''}</span>
        <button className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</button>
        <span>{page} / {fmt(pages)}</span>
        <button className="btn" disabled={page >= pages} onClick={() => setPage(page + 1)}>›</button>
      </div>
    </div>
  );
}
