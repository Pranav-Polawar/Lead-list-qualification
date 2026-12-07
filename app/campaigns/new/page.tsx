'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import Papa from 'papaparse';
import { api, fmt } from '@/lib/client';

/** Streams the CSV from disk in ~500KB chunks and posts each chunk, so file size is never limited by request-body caps or browser memory. */
async function uploadCsv(id: string, file: File, onProgress: (pct: number, rows: number) => void) {
  let rowNo = 1;
  await new Promise<void>((resolve, reject) => {
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: 'greedy',
      chunkSize: 512 * 1024,
      chunk: async (res, parser) => {
        parser.pause();
        try {
          const errors = res.errors.map((e) => ({ row: rowNo + (e.row ?? 0), message: `${e.code}: ${e.message}` }));
          await api(`/api/campaigns/${id}/import`, { json: { rows: res.data, errors, startRow: rowNo, filename: file.name } });
          rowNo += res.data.length;
          onProgress(Math.min(100, Math.round(((res.meta.cursor ?? 0) / file.size) * 100)), rowNo - 1);
          parser.resume();
        } catch (e) { parser.abort(); reject(e); }
      },
      complete: () => resolve(),
      error: (e) => reject(e),
    });
  });
}

export default function NewCampaign() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [csv, setCsv] = useState<File | null>(null);
  const [icp, setIcp] = useState<File | null>(null);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function submit() {
    setErr('');
    if (!name.trim() || !csv || !icp) return setErr('Please enter a name and choose both files.');
    setBusy(true);
    let id: string | null = null;
    try {
      id = (await api('/api/campaigns', { json: { name, pause_for_prompts: review } })).id;
      setMsg('Reading ICP PDF…');
      const fd = new FormData(); fd.append('file', icp);
      await api(`/api/campaigns/${id}/icp`, { method: 'POST', body: fd });
      await uploadCsv(id!, csv, (p, r) => setMsg(`Importing leads… ${p}% (${fmt(r)} rows)`));
      await api(`/api/campaigns/${id}/control`, { json: { action: 'start' } });
      router.push(`/campaigns/${id}`);
    } catch (e: any) {
      setErr(e.message);
      if (id) await api(`/api/campaigns/${id}`, { method: 'DELETE' }).catch(() => {});
      setBusy(false); setMsg('');
    }
  }

  return (
    <div style={{ maxWidth: 620 }}>
      <h1>Create Campaign</h1>
      <div className="card">
        <label style={{ marginTop: 0 }}>Campaign Name</label>
        <input type="text" placeholder="e.g. Honeybadger – Tech Companies" value={name} onChange={(e) => setName(e.target.value)} disabled={busy} />
        <label>Upload Leads CSV</label>
        <div className="filebox"><input type="file" accept=".csv,text/csv" disabled={busy} onChange={(e) => setCsv(e.target.files?.[0] ?? null)} /><div>{csv ? `${csv.name} (${(csv.size / 1e6).toFixed(1)} MB)` : 'CSV (thousands of rows supported)'}</div></div>
        <label>Upload ICP (PDF)</label>
        <div className="filebox"><input type="file" accept="application/pdf,.pdf" disabled={busy} onChange={(e) => setIcp(e.target.files?.[0] ?? null)} /><div>{icp ? icp.name : 'PDF (ICP / Targeting Definition)'}</div></div>
        <label className="row" style={{ fontWeight: 400 }}><input type="checkbox" checked={review} onChange={(e) => setReview(e.target.checked)} disabled={busy} /> Pause after prompt generation so I can review/edit the prompts</label>
        {err && <div className="err">{err}</div>}
        {msg && <p className="muted">{msg}</p>}
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
          <button className="btn" onClick={() => router.push('/')} disabled={busy}>Cancel</button>
          <button className="btn primary" onClick={submit} disabled={busy}>{busy ? 'Working…' : 'Create Campaign'}</button>
        </div>
      </div>
    </div>
  );
}
