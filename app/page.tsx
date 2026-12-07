'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, fmt } from '@/lib/client';

type Row = { id: string; name: string; status: string; total_leads: number; created_at: string };

export default function Dashboard() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState('');

  const load = () => api('/api/campaigns').then((d) => setRows(d.campaigns)).catch((e) => setErr(e.message));
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, []);

  async function remove(id: string) {
    if (!confirm('Delete this campaign and all its leads?')) return;
    await api(`/api/campaigns/${id}`, { method: 'DELETE' });
    load();
  }

  return (
    <>
      <div className="row between"><h1>Campaigns</h1><Link href="/campaigns/new" className="btn primary">+ Create Campaign</Link></div>
      {err && <div className="err">{err}</div>}
      <div className="card tablewrap">
        <table>
          <thead><tr><th>Campaign Name</th><th>Leads</th><th>Status</th><th>Created</th><th /></tr></thead>
          <tbody>
            {rows?.map((r) => (
              <tr key={r.id}>
                <td><Link href={`/campaigns/${r.id}`}><b>{r.name}</b></Link></td>
                <td>{fmt(r.total_leads)}</td>
                <td><span className={`badge ${r.status}`}>{r.status}</span></td>
                <td>{new Date(r.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                <td style={{ textAlign: 'right' }}><button className="btn danger" onClick={() => remove(r.id)}>Delete</button></td>
              </tr>
            ))}
            {rows && !rows.length && <tr><td colSpan={5} className="muted">No campaigns yet. Create your first one.</td></tr>}
            {!rows && <tr><td colSpan={5} className="muted">Loading…</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
