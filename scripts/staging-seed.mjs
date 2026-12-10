// Put one STAGING machine into "Running" so the e2e specs that need a running cycle (hourly reading, sign-off,
// offline sync) can run. Uses the server's own functions (floor_batch_load_core, floor_cycle_start_core), so the
// data is what the app itself would write. Idempotent: does nothing if the machine is already Running.
// Usage: SUPABASE_STAGING_REF=<ref> [E2E_MACHINE=PE01] node scripts/staging-seed.mjs
// Token: SUPABASE_ACCESS_TOKEN or injected by the cloud proxy. Refuses to run against SUPABASE_PROD_REF.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

if (process.env.HTTPS_PROXY && !process.env.NODE_USE_ENV_PROXY) {   // Node's fetch needs this to use the proxy
  process.exit(spawnSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1' } }).status ?? 1);
}
const ref = process.env.SUPABASE_STAGING_REF;
if (!ref) { console.error('Set SUPABASE_STAGING_REF'); process.exit(2); }
if (ref === process.env.SUPABASE_PROD_REF) { console.error('refusing: that is the production project'); process.exit(2); }
const code = process.env.E2E_MACHINE || 'PE01';
if (!/^[A-Z0-9-]{2,12}$/.test(code)) { console.error('bad machine code'); process.exit(2); }
const token = process.env.SUPABASE_ACCESS_TOKEN || 'proxy-injected';

async function sql(query) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
  const t = await r.text(); if (!r.ok) throw new Error(`${r.status} ${t.slice(0, 500)}`); return JSON.parse(t || '[]');
}

const [m] = await sql(`select m.id, m.site_id, s.state, (select d.auth_user_id from devices d where d.site_id = m.site_id and d.deleted_at is null order by d.created_at limit 1) as device_user
  from machines m join machine_state s on s.machine_id = m.id where m.code = '${code}'`);
if (!m) { console.error(`machine ${code} not found`); process.exit(1); }
if (!m.device_user) { console.error(`no device on ${code}'s site: create the staging test device first`); process.exit(1); }
if (m.state === 'operational') { console.log(`${code} is already Running`); process.exit(0); }

const run = randomUUID(), batch = randomUUID(), cycle = randomUUID(), photo = randomUUID(), tag = Date.now().toString(36).toUpperCase();
// 4 test seeds on a 3x3 grid inside the holder circle (seed 10 mm, holder 30 mm → cells (1,2) (2,1) (2,2) (2,3))
const cells = [[1, 2], [2, 1], [2, 2], [2, 3]].map(([row, col], i) => ({ cell_no: i + 1, row, col, piece_type: 'seed', piece_id: randomUUID() }));
const seeds = cells.map((c, i) => `('${c.piece_id}', 'E2E-${tag}-${i + 1}', '${m.site_id}', 'available', 0.05, 10, 10, 0.5)`).join(',');
const load = { batch_id: batch, machine_id: m.id, seed_size: 10, holder_size: 30, cells, notes: 'E2E staging seed' };
const start = { cycle_id: cycle, machine_id: m.id, batch_id: batch, run_no: `E2E-${tag}`, start_at: new Date(Date.now() - 3_600_000).toISOString(),
                photos: [{ id: photo, path: 'e2e/staging-seed-plotting.jpg', kind: 'plotting' }], remark: 'E2E staging seed' };
const j = (o) => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`;

// one request = one transaction: the machine is either Running afterwards or nothing changed
// act as that site's device for this transaction only (what auth.uid() reads for a signed-in phone)
const out = await sql(`
  select set_config('request.jwt.claims', '${JSON.stringify({ sub: m.device_user, role: 'authenticated' })}', true);
  insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status, operator_name)
  select '${run}', '${m.id}', '${m.site_id}', (select id from checklist_templates where active order by created_at limit 1), now() - interval '2 hours', now() - interval '90 minutes', 'completed', 'E2E staging seed';
  select floor_set_state('${m.id}', 'available', now() - interval '90 minutes', null, null, '${run}');
  insert into seeds(id, seed_no, site_id, status, weight, length, width, height) values ${seeds};
  select floor_batch_load_core(${j(load)}, now() - interval '80 minutes');
  select floor_cycle_start_core(${j(start)}, now() - interval '60 minutes') as started;`);
console.log(`${code} is Running:`, JSON.stringify(out.at(-1)?.started ?? out));
