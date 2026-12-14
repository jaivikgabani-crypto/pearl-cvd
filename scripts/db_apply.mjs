// Apply supabase/migrations/*.sql in order through the Supabase Management API.
// Usage: SUPABASE_PROJECT_REF=xxxx node scripts/db_apply.mjs   (token: SUPABASE_ACCESS_TOKEN or injected by proxy)
// Records applied files in public._migrations; already-applied files are skipped.
import fs from 'node:fs'; import path from 'node:path';
// DATABASE_URL set (owner 14-12-2026: the live data is on Neon): statements go straight to that database with `pg`
// (the Kodllin top-up runs in GitHub Actions with NEON_DATABASE_URL). Returns the rows of the last statement, as the API does.
const dbUrl = process.env.DATABASE_URL;
const ref = process.env.SUPABASE_PROJECT_REF; if (!ref && !dbUrl) { console.error('Set SUPABASE_PROJECT_REF or DATABASE_URL'); process.exit(1); }
const token = process.env.SUPABASE_ACCESS_TOKEN || 'proxy-injected';
let pool = null;
async function pgSql(query) {
  if (!pool) {
    const { default: pg } = await import('pg');
    pool = new pg.Pool({ connectionString: dbUrl, max: 1, allowExitOnIdle: true, statement_timeout: 600_000 });
  }
  const c = await pool.connect();
  try { const res = await c.query(query); const last = Array.isArray(res) ? res[res.length - 1] : res; return last?.rows ?? []; }
  finally { await c.query('reset app.importing').catch(() => {}); c.release(); }   // each API request was its own session: keep the flag per statement
}
export async function sql(query) {
  if (dbUrl) return pgSql(query);
  // retry temporary gateway/timeout errors (5xx, 429, network) with back-off; real SQL errors (4xx) fail at once
  for (let attempt = 1; ; attempt++) {
    let r, t;
    try {
      r = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
      t = await r.text();
    } catch (e) { if (attempt >= 6) throw e; await new Promise((s) => setTimeout(s, 2000 * attempt)); continue; }
    if (r.ok) return JSON.parse(t || '[]');
    if ((r.status >= 500 || r.status === 429) && attempt < 6) { await new Promise((s) => setTimeout(s, 3000 * attempt)); continue; }
    throw new Error(`${r.status} ${t.slice(0, 2000)}`);
  }
}
if ((process.argv[1] || '').endsWith('db_apply.mjs')) {
  await sql('create table if not exists public._migrations (name text primary key, applied_at timestamptz default now()); alter table public._migrations enable row level security;');
  const done = new Set((await sql('select name from public._migrations')).map(r => r.name));
  const dir = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'supabase', 'migrations');
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    if (done.has(f)) { console.log('skip', f); continue; }
    const body = fs.readFileSync(path.join(dir, f), 'utf8');
    await sql(body + `\ninsert into public._migrations(name) values ('${f}');`);
    console.log('applied', f);
  }
}
