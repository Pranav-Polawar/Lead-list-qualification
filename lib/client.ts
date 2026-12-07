export async function api<T = any>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const opts: RequestInit = { ...init };
  if (init?.json !== undefined) {
    opts.method = opts.method ?? 'POST';
    opts.headers = { 'Content-Type': 'application/json' };
    opts.body = JSON.stringify(init.json);
  }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data as T;
}
export const fmt = (n: number | undefined) => (n ?? 0).toLocaleString('en-US');
