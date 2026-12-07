import { Pool } from 'pg';

const g = globalThis as unknown as { __pool?: Pool };

export const pool: Pool =
  g.__pool ?? (g.__pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 }));

export async function q<T = any>(text: string, params: unknown[] = []): Promise<T[]> {
  const r = await pool.query(text, params as any[]);
  return r.rows as T[];
}
