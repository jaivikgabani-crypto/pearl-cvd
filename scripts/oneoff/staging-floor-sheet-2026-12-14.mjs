// Test data (owner 14-12-2026): put the STAGING floor where the real floor is, from the hand-written machine sheet of 14-12-2026
// (machine, hours running, pcs, run name, height / ct, power W, remarks). Uses the app's own server functions
// (floor_checklist_start, floor_set_state, floor_batch_load, floor_cycle_start, floor_reading_add, floor_machine_down), one
// transaction per machine. Only touches machines still in "prep needed" (PE02 is already running DEC01-26: it gets the reading only).
// Pieces are test seeds SHEET-<machine>-<n>: ct = sheet ct / pcs, height = sheet height (mm), L = W from volume (3.52 g/cm³).
// Usage: SUPABASE_STAGING_REF=<ref> node scripts/oneoff/staging-floor-sheet-2026-12-14.mjs   (refuses SUPABASE_PROD_REF)
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

if (process.env.HTTPS_PROXY && !process.env.NODE_USE_ENV_PROXY) {
  process.exit(spawnSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1' } }).status ?? 1);
}
const ref = process.env.SUPABASE_STAGING_REF;
if (!ref) { console.error('Set SUPABASE_STAGING_REF'); process.exit(2); }
if (ref === process.env.SUPABASE_PROD_REF) { console.error('refusing: that is the production project'); process.exit(2); }
const token = process.env.SUPABASE_ACCESS_TOKEN || 'proxy-injected';
async function sql(query) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
  const t = await r.text(); if (!r.ok) throw new Error(`${r.status} ${t.slice(0, 400)}`); return JSON.parse(t || '[]');
}
const j = (o) => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`;
const s = (v) => `'${String(v).replace(/'/g, "''")}'`;

// h = hours running (null = "start up": started 1 h ago); x = height mm; ct = total ct; w = power W
const RUN = [
  { m: 'PE02', reading_only: true, x: 0.85, ct: 31.14, remark: 'Start up' },
  { m: 'PE03', h: 98, pcs: 30, run: 'PE04/AUG01-26', x: 3.67, ct: 127.78, w: 5850, remark: '12 pcs dots / carpeting · marked 6d' },
  { m: 'PE05', h: 202, pcs: 10, run: 'DEC01-26', x: 0.56, ct: 31.785, w: 8430 },
  { m: 'PE06', h: 13, pcs: 36, run: 'PE10/NOV01-26', x: 1.94, ct: 80.97, w: 7980 },
  { m: 'PE07', h: 185, pcs: 34, run: 'JUN02-26', x: 3.46, ct: 150.98, w: 7790, remark: 'marked 2d' },
  { m: 'PE08', clean: true },
  { m: 'PE09', h: 149, pcs: 33, run: 'NOV01-26', x: 2.20, ct: 98.79, w: 5800 },
  { m: 'PE10', h: null, pcs: 7, run: 'MAY02-26', x: 5.59, ct: 194.63, remark: 'Start up' },
  { m: 'PE11', h: 62, pcs: 17, run: 'DEC01-26', x: 0.71, ct: 35.81, w: 7980 },
  { m: 'PE13', down: 'Maintenance' },
  { m: 'PE14', h: 29, pcs: 36, run: 'DEC01-26', x: 0.62, ct: 49.25, w: 8490, remark: '1 pc move' },
  { m: 'PE16', h: null, pcs: 26, run: 'NOV01-26', x: 0.74, ct: 32.02, remark: 'Start up' },
  { m: 'PE17', h: 96, pcs: 36, run: 'PE14/NOV01-26', x: 3.42, ct: 134.77, w: 7220, remark: 'marked L' },
  { m: 'PE18', clean: true },
  { m: 'PE19', h: 268, pcs: 28, run: 'DEC01-26', x: 0.73, ct: 35.735, w: 7990 },
  { m: 'PE20', h: 125, pcs: 26, run: 'JUN02-26', x: 2.93, ct: 93.76, w: 7980 },
  { m: 'PE21', down: 'Power supply' },
  { m: 'PE22', h: 102, pcs: 17, run: 'PE26/PE08/PE30/SEP01-26', x: 0.53, ct: 31.38, w: 7400 },
  { m: 'PE23', h: 228, pcs: 36, run: 'DEC01-26', x: 0.84, ct: 43.59, w: 7700, remark: 'marked L' },
  { m: 'PE24', h: 63, pcs: 37, run: 'DEC01-26', x: 1.68, ct: 63.47, w: 8000 },
  { m: 'PE25', h: null, pcs: 32, run: 'PE26/OCT01-26', x: 3.57, ct: 146.85, remark: 'Start up' },
  { m: 'PE26', h: 102, pcs: 26, run: 'DEC02-26', x: 1.04, ct: 47.35, w: 7800, recipe: 'Seed Run', remark: 'marked Seed' },
  { m: 'PE27', h: 197, pcs: 16, run: 'PE30/AUG02-26', x: 3.48, ct: 134.66, w: 7500, remark: 'marked L' },
  { m: 'PE28', h: 151, pcs: 28, run: 'NOV01-26', x: 1.72, ct: 66.32, w: 5850 },
];

// cells of a 10 mm grid inside an 80 mm holder (52 fit), centre first
const SS = 10, HS = 80, G = HS / SS, GRID = [];
for (let r = 1; r <= G; r++) for (let c = 1; c <= G; c++) {
  const cx = (c - 0.5) * SS - HS / 2, cy = (r - 0.5) * SS - HS / 2, d = Math.hypot(cx, cy);
  if (d <= HS / 2) GRID.push({ row: r, col: c, d });
}
GRID.sort((a, b) => a.d - b.d);

const now = Date.now(), iso = (ms) => new Date(ms).toISOString(), H = 3_600_000;
const recipes = Object.fromEntries((await sql(`select name, id from recipes where deleted_at is null`)).map((r) => [r.name, r.id]));
const reading = (mid, e, at) => j({ reading_id: randomUUID(), machine_id: mid, record_type: 'hourly', taken_at: iso(at), ...(e.w ? { power: e.w } : {}),
  remark: [`Sheet 14-12: ${e.x} mm · ${e.ct} ct`, e.remark].filter(Boolean).join(' · ') });

for (const e of RUN) {
  const [m] = await sql(`select m.id, m.site_id, s.state, (select d.auth_user_id from devices d where d.site_id = m.site_id and d.deleted_at is null order by d.created_at limit 1) du
    from machines m join machine_state s on s.machine_id = m.id where m.code = ${s(e.m)}`);
  if (!m) { console.log(e.m, 'not found'); continue; }
  const as = `select set_config('request.jwt.claims', ${s(JSON.stringify({ sub: m.du, role: 'authenticated' }))}, true);`;
  try {
    if (e.reading_only) {
      if (m.state !== 'operational') { console.log(e.m, `skipped (is ${m.state}, expected running)`); continue; }
      await sql(`${as} select floor_reading_add(${reading(m.id, e, now)}, now());`); console.log(e.m, 'reading added'); continue;
    }
    if (m.state !== 'prep_needed') { console.log(e.m, `skipped (already ${m.state})`); continue; }
    if (e.clean) { await sql(`${as} select floor_checklist_start(${j({ machine_id: m.id, run_id: randomUUID() })}, now());`); console.log(e.m, 'cleaning'); continue; }
    if (e.down) { await sql(`${as} select floor_machine_down(${j({ machine_id: m.id, reason: e.down })}, now());`); console.log(e.m, 'down:', e.down); continue; }

    const startMs = now - (e.h ?? 1) * H, run = randomUUID(), batch = randomUUID(), cycle = randomUUID();
    const ct = +(e.ct / e.pcs).toFixed(3), side = +Math.sqrt((ct * 0.2 / 3.52) * 1000 / e.x).toFixed(1);   // mm: ct→g→cm³→mm³ / height
    const cells = GRID.slice(0, e.pcs).map((g, i) => ({ cell_no: i + 1, row: g.row, col: g.col, piece_type: 'seed', piece_id: randomUUID(),
      start_length: side, start_width: side, start_height: e.x, start_weight: ct }));
    const seeds = cells.map((c, i) => `('${c.piece_id}', 'SHEET-${e.m}-${i + 1}', '${m.site_id}', 'available', ${ct}, ${side}, ${side}, ${e.x})`).join(',');
    const load = { batch_id: batch, machine_id: m.id, seed_size: SS, holder_size: HS, cells, recipe_id: recipes[e.recipe ?? 'Main Run'], notes: 'Test data from floor sheet 14-12-2026' };
    const start = { cycle_id: cycle, machine_id: m.id, batch_id: batch, run_no: e.run.includes('/') ? e.run : `${e.m}/${e.run}`, start_at: iso(startMs),
      photos: [{ id: randomUUID(), path: 'e2e/staging-seed-plotting.jpg', kind: 'plotting' }], remark: e.remark ?? null };
    await sql(`${as}
      insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status, operator_name)
      select '${run}', '${m.id}', '${m.site_id}', (select id from checklist_templates where active order by created_at limit 1), ${s(iso(startMs - 2 * H))}, ${s(iso(startMs - 1.5 * H))}, 'completed', 'Floor sheet 14-12';
      select floor_set_state('${m.id}', 'available', ${s(iso(startMs - 1.5 * H))}, null, null, '${run}');
      insert into seeds(id, seed_no, site_id, status, weight, length, width, height) values ${seeds};
      select floor_batch_load(${j(load)}, ${s(iso(startMs - 0.5 * H))});
      select floor_cycle_start(${j(start)}, ${s(iso(startMs))});
      select floor_reading_add(${reading(m.id, e, now - 5 * 60_000)}, now());`);
    console.log(e.m, `running ${start.run_no} · ${e.pcs} pcs · ${e.h ?? 'start up'} h`);
  } catch (err) { console.log(e.m, 'FAILED', err.message); }
}
