import { readFileSync } from 'node:fs';
import { Pool } from 'pg';

async function main() {
  for (const f of ['.env.local', '.env']) { try { (process as any).loadEnvFile(f); } catch { /* file missing */ } }
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await pool.query(readFileSync('schema.sql', 'utf8'));
  await pool.end();
  console.log('Schema applied.');
}
main().catch((e) => { console.error(e); process.exit(1); });
