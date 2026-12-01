// Apply supabase/migrations/*.sql in order through the Supabase Management API.
// Usage: SUPABASE_PROJECT_REF=xxxx node scripts/db_apply.mjs   (token: SUPABASE_ACCESS_TOKEN or injected by proxy)
// Records applied files in public._migrations; already-applied files are skipped.
import fs from 'node:fs'; import path from 'node:path';
const ref = process.env.SUPABASE_PROJECT_REF; if (!ref) { console.error('Set SUPABASE_PROJECT_REF'); process.exit(1); }
const token = process.env.SUPABASE_ACCESS_TOKEN || 'proxy-injected';
export async function sql(query) {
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
