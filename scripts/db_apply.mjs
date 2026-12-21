// Apply supabase/migrations/*.sql in order through the Supabase Management API.
// Usage: SUPABASE_PROJECT_REF=xxxx node scripts/db_apply.mjs   (token: SUPABASE_ACCESS_TOKEN or injected by proxy)
// Records applied files in public._migrations; already-applied files are skipped.
import fs from 'node:fs'; import path from 'node:path';
// DATABASE_URL set (owner 14-12-2026: the live data is on Neon): statements go straight to that database with `pg`
// (the Kodllin top-up runs in GitHub Actions with NEON_DATABASE_URL). Returns the rows of the last statement, as the API does.
const dbUrl = process.env.DATABASE_URL;
const ref = process.env.SUPABASE_PROJECT_REF; if (!ref && !dbUrl && !process.argv.includes('--check')) { console.error('Set SUPABASE_PROJECT_REF or DATABASE_URL'); process.exit(1); }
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
    } catch (e) { if (attempt >= 2) throw e; await new Promise((s) => setTimeout(s, 3000)); continue; }
    if (r.ok) return JSON.parse(t || '[]');
    if ((r.status >= 500 || r.status === 429) && attempt < 2) { await new Promise((s) => setTimeout(s, 3000)); continue; }   // one retry only (14-12-2026: no long loops)
    throw new Error(`${r.status} ${t.slice(0, 2000)}`);
  }
}
// Owner 14-12-2026 "fast, predictable, fail-safe": check the files first, --dry-run lists what would run, each file runs with
// its ledger row in one transaction (all or nothing), and the first error stops everything with the file name and the message.
if ((process.argv[1] || '').endsWith('db_apply.mjs')) {
  const dry = process.argv.includes('--dry-run');
  const dir = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'supabase', 'migrations');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  // one known historic pair (21-12-2026): 0130_packet_goes_to_laser.sql was applied by hand on 20-12 next to 0130_cycle_stages_and_segments.sql and is
  // recorded under that name in _migrations; it is in the repo so the repo matches Neon. Any other duplicate number still stops.
  const TWIN_0130 = ['0130_cycle_stages_and_segments.sql', '0130_packet_goes_to_laser.sql'];
  const nums = files.map((f) => (f === TWIN_0130[1] ? `${f.slice(0, 4)}b` : f.slice(0, 4))); const dup = nums.filter((n, i) => nums.indexOf(n) !== i);
  const bad = files.filter((f) => !/^\d{4}_[a-z0-9_]+\.sql$/.test(f));
  if (dup.length || bad.length) { console.error(`STOP: migration file names: ${dup.length ? `duplicate numbers ${[...new Set(dup)].join(', ')}` : ''} ${bad.length ? `bad names ${bad.join(', ')}` : ''}`); process.exit(2); }
  if (process.argv.includes('--check')) { console.log(`OK: ${files.length} migration files, numbers unique`); process.exit(0); }   // CI: names only, no database
  try {
    await sql('create table if not exists public._migrations (name text primary key, applied_at timestamptz default now()); alter table public._migrations enable row level security;');
    const done = new Set((await sql('select name from public._migrations')).map((r) => r.name));
    const pending = files.filter((f) => !done.has(f));
    const unknown = [...done].filter((n) => !files.includes(n));
    if (unknown.length) console.log(`note: applied on the database but not in this branch: ${unknown.join(', ')} (merge main first?)`);
    console.log(`${files.length} files, ${done.size} applied, ${pending.length} pending${pending.length ? `: ${pending.join(', ')}` : ''}`);
    if (dry) process.exit(0);
    for (const f of pending) {
      const body = fs.readFileSync(path.join(dir, f), 'utf8');
      try { await sql(`${body}\n;insert into public._migrations(name) values ('${f}');`); }
      catch (e) { console.error(`FAILED ${f} (nothing of it was kept): ${e.message}`); process.exit(1); }
      console.log('applied', f);
    }
    console.log(pending.length ? 'OK: all pending migrations applied' : 'OK: nothing to apply');
  } catch (e) { console.error(`FAILED: ${e.message}`); process.exit(1); }
}
