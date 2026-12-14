// Kodllin → Pearl CVD history import (Phase 6). Re-runnable: every record is upserted by kodllin_id.
// Usage: SUPABASE_PROJECT_REF=xxxx node scripts/kodllin_import.mjs <kodllin raw dir> [--snapshot]
// Rules (owner decisions 01-12-2026):
//  • Pieces the new app has touched are never overwritten (status/size stay as the floor recorded them).
//  • Parallel run: per machine, Kodllin batches/cycles/readings/checklists dated at or after the machine's first new-app
//    activity are NOT imported (they would double-count); they are listed in import_mismatches for comparison.
//  • Kodllin's 13 duplicate block numbers: the later record gets "-2" (barcode/short code unchanged).
//  • Growth metrics are recomputed with the app formulas and compared with Kodllin's stored values.
import fs from 'node:fs'; import path from 'node:path'; import { sql } from './db_apply.mjs';

const RAW = process.argv[2]; if (!RAW) { console.error('usage: kodllin_import.mjs <raw dir> [--snapshot]'); process.exit(1); }
const SNAPSHOT = process.argv.includes('--snapshot');
const log = (...a) => console.log(new Date().toLocaleTimeString('en-IN'), ...a);
const IMPORTING = "select set_config('app.importing', 'on', false);";

// ───────────── reading the backup ─────────────
function rows(name) {
  const dir = path.join(RAW, name); if (!fs.existsSync(dir)) return [];
  const out = []; const seen = new Set();
  for (const f of fs.readdirSync(dir).filter((f) => f.startsWith('page-')).sort()) {
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    let d = Array.isArray(j) ? j : j.items ?? j.data ?? j; if (!Array.isArray(d)) d = d.data ?? [];
    for (const r of d) if (r && r.id != null && !seen.has(r.id)) { seen.add(r.id); out.push(r); }
  }
  return out;
}
function details(name) {
  const dir = path.join(RAW, name); const m = new Map(); if (!fs.existsSync(dir)) return m;
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('page-'))) {
    try { const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); m.set(f.replace('.json', ''), j); } catch { /* skip */ }
  }
  return m;
}
const st = (r) => (r?.status && typeof r.status === 'object' ? r.status.status : r?.status);
const num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const txt = (v) => (v === null || v === undefined || v === '' ? null : String(v));
const ist = (v) => (v ? String(v).replace(' ', 'T') : null);   // 'YYYY-MM-DD HH:MM:SS' local IST → converted in SQL
function unser(s) {
  if (!s) return []; if (Array.isArray(s)) return s;
  let t = String(s); if (t.startsWith('s:')) t = t.slice(t.indexOf('"') + 1, t.lastIndexOf('"'));
  try { const v = JSON.parse(t); return Array.isArray(v) ? v : []; } catch { return []; }
}
const lit = (o) => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`;
// At most `size` rows and about MAX_BYTES of data per request; a request the API still refuses as too large (413) is
// split in half and retried (nightly run 13-12-2026 stopped at "413 request entity too large" on raw machine records).
const MAX_BYTES = 1_000_000;
async function sendRows(rows, build) {
  try { await sql(IMPORTING + build(lit(rows))); }
  catch (e) {
    if (!/^413\b/.test(String(e?.message)) || rows.length < 2) throw e;
    const half = Math.ceil(rows.length / 2);
    await sendRows(rows.slice(0, half), build); await sendRows(rows.slice(half), build);
  }
}
async function chunked(label, data, build, size = 1500) {
  let part = [], bytes = 0;
  for (const row of data) {
    const b = JSON.stringify(row).length;
    if (part.length && (part.length >= size || bytes + b > MAX_BYTES)) { await sendRows(part, build); part = []; bytes = 0; }
    part.push(row); bytes += b;
  }
  if (part.length) await sendRows(part, build);
  log(`  ${label}: ${data.length}`);
}

// ───────────── load everything ─────────────
log(`reading ${RAW}`);
const K = {
  machines: rows('machine'), status: rows('machine-status-list'), purchases: rows('purchase-seed'), seeds: rows('seeds'), blocks: rows('block'),
  chocolates: rows('chocolate'), molies: rows('moly'), batches: rows('growing-batchs'), issues: rows('issue_trans'), readings: rows('get-pre-process-data'),
  checklists: rows('get-checklist-data'), operators: rows('list_account_operator'), employees: rows('list_account_employe'),
};
const batchDetail = details('growing-batch-details'); const endJobs = details('end-jobs');
const tx = { seed: details('seed-transactions'), block: details('block-transactions'), chocolate: details('chocolate-transactions') };
log(`batches ${K.batches.length}, issues ${K.issues.length}, end-job records ${endJobs.size}, chocolates ${K.chocolates.length}, blocks ${K.blocks.length}, seeds ${K.seeds.length}`);

// Kodllin user id → name (from every embedded user object)
const users = new Map();
(function walk(o, depth = 0) {
  if (!o || typeof o !== 'object' || depth > 6) return;
  if (!Array.isArray(o) && o.id != null && o.first_name) users.set(Number(o.id), [o.first_name, o.last_name].filter(Boolean).join(' '));
  for (const v of Array.isArray(o) ? o : Object.values(o)) if (v && typeof v === 'object') walk(v, depth + 1);
})([K.checklists, K.operators, K.employees, K.issues.slice(0, 400), K.purchases]);

// ───────────── derived facts ─────────────
// Kodllin seldom closes batches, so the real state is derived: the batch currently on a machine is growing (or loaded if it has
// not started), older batches that ran cycles are completed, and drafts that never ran a cycle count as cancelled.
const currentBatch = new Map(K.status.filter((m) => m.crstatus?.batch_id).map((m) => [m.crstatus.batch_id, m.crstatus]));
const jobsPerBatch = K.issues.filter((i) => i.process?.process_name === 'Growing' || i.process_id === 1).reduce((m, i) => m.set(i.batch_id, (m.get(i.batch_id) ?? 0) + 1), new Map());
const batchStatusOf = (b) => {
  const s = st(b) ?? '';
  if (/cancel/i.test(s)) return 'cancelled';
  if (currentBatch.has(b.id)) return jobsPerBatch.get(b.id) ? 'growing' : 'loaded';
  return jobsPerBatch.get(b.id) ? 'completed' : 'cancelled';
};
const cellsOf = new Map();   // kodllin batch id → cells
for (const b of K.batches) {
  const d = batchDetail.get(String(b.id))?.data ?? b;
  const cells = unser(d.seed_details).map((c, i) => ({
    no: Number(c.cell?.no ?? c.cell_no ?? i + 1), row: Number(c.cell?.row ?? 0), col: Number(c.cell?.col ?? 0),
    type: (c.type ?? (/\/SC\d+\//.test(c.seed_no ?? '') ? 'Seed' : 'Block')).toLowerCase().startsWith('seed') ? 'seed' : 'block',
    kid: Number(c.id), w: num(c.seed_weight), l: num(c.length), wd: num(c.width), h: num(c.height) }));
  cellsOf.set(b.id, cells);
}
const lastTx = (kind, kid) => {
  const j = tx[kind].get(String(kid)); let d = j?.data ?? j; if (d && !Array.isArray(d)) d = d.data ?? [];
  return Array.isArray(d) && d.length ? [...d].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] : null;
};
const chocByBatch = new Map(); for (const c of K.chocolates) { const a = chocByBatch.get(c.batch_id) ?? []; a.push(c); chocByBatch.set(c.batch_id, a); }
const batchOf = new Map(K.batches.map((b) => [b.id, b]));
// pieces physically inside a batch that is growing, or completed but its chocolate not yet cut
const inBatch = { seed: new Map(), block: new Map() };
for (const b of K.batches) {
  const s = batchStatusOf(b); if (s === 'cancelled') continue;
  const chocs = chocByBatch.get(b.id) ?? []; const cut = chocs.some((c) => st(c) === 'Completed');
  const where = s === 'growing' || s === 'loaded' ? 'in_batch' : (!cut ? 'consumed' : null);
  if (!where) continue;
  for (const c of cellsOf.get(b.id) ?? []) inBatch[c.type].set(c.kid, where);
}
const attachedSeeds = new Set(K.blocks.filter((b) => b.seed_id && !(b.seed_separate === 1 || b.seed_separate === '1') && !b.parent_block_id && st(b) !== 'Scrap').map((b) => b.seed_id));
const atLaser = (kind, kid) => { const t = lastTx(kind, kid); return t && t.transaction_type === 'Issue Process'; };
const seedStatus = (s) => st(s) === 'Scrap' ? 'scrapped' : inBatch.seed.get(s.id) ?? (attachedSeeds.has(s.id) ? 'consumed' : 'available');
const blockStatus = (b) => st(b) === 'Scrap' ? 'scrapped' : inBatch.block.get(b.id) ?? (atLaser('block', b.id) ? 'at_laser' : 'available');
const chocStatus = (c) => st(c) === 'Completed' ? 'consumed' : st(c) === 'In Growing' ? 'in_machine' : atLaser('chocolate', c.id) ? 'at_laser' : 'available';

// duplicate block numbers: keep the lowest id's name, later ones get -2, -3
const byNo = new Map(); for (const b of [...K.blocks].sort((a, b) => a.id - b.id)) { const a = byNo.get(b.block_no) ?? []; a.push(b); byNo.set(b.block_no, a); }
const blockName = new Map(); let dupes = 0;
for (const [no, list] of byNo) list.forEach((b, i) => { blockName.set(b.id, i === 0 ? no : `${no}-${i + 1}`); if (i) dupes++; });

if (process.argv.includes('--plan')) {
  const cellsTotal = [...cellsOf.values()].reduce((a, c) => a + c.length, 0);
  const st2 = (arr, f) => arr.reduce((m, x) => { const v = f(x); m[v] = (m[v] ?? 0) + 1; return m; }, {});
  const ej = [...endJobs.values()].filter((j) => j?.status === 'success');
  console.log({ batches: K.batches.length, batch_status: st2(K.batches, batchStatusOf), cells: cellsTotal, cells_without_position: [...cellsOf.values()].flat().filter((c) => !c.row || !c.col).length,
    growing_jobs: K.issues.filter((i) => i.process?.process_name === 'Growing' || i.process_id === 1).length, end_job_records: ej.length,
    end_job_cells: ej.reduce((a, j) => a + (j.data.selected_seed?.length ?? 0), 0), seeds: st2(K.seeds, seedStatus), blocks: st2(K.blocks, blockStatus), chocolates: st2(K.chocolates, chocStatus),
    duplicate_blocks: dupes, users_known: users.size, readings: K.readings.length, checklists: K.checklists.length,
    tx_files: { seed: tx.seed.size, block: tx.block.size, chocolate: tx.chocolate.size } });
  process.exit(0);
}

// ───────────── run ─────────────
const run = (await sql(`insert into import_runs(source) values ('${path.basename(path.resolve(RAW))}') returning id`))[0].id;
log(`import run ${run}`);
if (SNAPSHOT) {
  await sql(`create schema if not exists pre_import; do $$ declare t text; begin
    foreach t in array array['purchases','seeds','blocks','chocolates','molies','batches','batch_cells','cycles','cycle_cell_heights','readings','checklist_runs','checklist_run_steps','piece_events','machine_state','parties'] loop
      execute format('drop table if exists pre_import.%I', t); execute format('create table pre_import.%I as table public.%I', t, t);
    end loop; end $$;`);
  log('safety copy of all affected tables → schema pre_import');
}
// per-machine cutoff: first new-app activity (device-made state change)
const cutoffs = new Map((await sql(`select m.kodllin_id k, min(l.at) at from machine_state_log l join machines m on m.id = l.machine_id
  where l.device_id is not null and m.kodllin_id is not null group by m.kodllin_id`)).map((r) => [r.k, new Date(r.at)]));
const istDate = (v) => (v ? new Date(`${String(v).replace(' ', 'T')}+05:30`) : null);
const afterCutoff = (machineKid, when) => { const c = cutoffs.get(machineKid); const d = istDate(when); return !!(c && d && d >= c); };
log(`machines already used in the new app: ${[...cutoffs.keys()].length}`);
const skipped = [];

// 0. clashes during the parallel run: Kodllin records whose number/barcode is already used by a NEW-APP record get a "K" suffix (reported)
const taken = (await sql(`select 'purchase_no' f, purchase_no v from purchases where kodllin_id is null union all select 'purchase_code', purchase_code from purchases where kodllin_id is null
  union all select 'seed_no', seed_no from seeds where kodllin_id is null union all select 'seed_bc', barcode from seeds where kodllin_id is null and barcode is not null
  union all select 'block_no', block_no from blocks where kodllin_id is null union all select 'block_bc', barcode from blocks where kodllin_id is null and barcode is not null
  union all select 'batch_no', batch_no from batches where kodllin_id is null union all select 'choc_no', chocolate_no from chocolates where kodllin_id is null and chocolate_no is not null
  union all select 'choc_bc', barcode from chocolates where kodllin_id is null and barcode is not null`)).reduce((m, r) => { (m[r.f] ??= new Set()).add(r.v); return m; }, {});
const clashes = [];
const k = (field, v, entity, kid) => { if (v && taken[field]?.has(v)) { clashes.push({ entity, k: kid, label: v, note: `same ${field} as a new-app record → imported as ${v}K` }); return `${v}K`; } return v; };
for (const p of K.purchases) { p.purchase_no = k('purchase_no', p.purchase_no, 'purchase', p.id); p.purchase_code = k('purchase_code', p.purchase_code ?? `PS${p.purchase_auto_no}`, 'purchase', p.id); }
for (const x of K.seeds) { x.seed_no = k('seed_no', x.seed_no, 'seed', x.id); x.barcode_no = k('seed_bc', x.barcode_no, 'seed', x.id); }
for (const x of K.blocks) { blockName.set(x.id, k('block_no', blockName.get(x.id), 'block', x.id)); x.barcode_no = k('block_bc', x.barcode_no, 'block', x.id); }
for (const x of K.batches) x.batch_no = k('batch_no', x.batch_no, 'batch', x.id);
for (const x of K.chocolates) { x.chocolate_no = k('choc_no', x.chocolate_no, 'chocolate', x.id); x.barcode_no = k('choc_bc', x.barcode_no, 'chocolate', x.id); }
log(`clashes with new-app numbers: ${clashes.length}`);
// rows already loaded by the snapshot under a name that now belongs to another Kodllin record (duplicate block numbers)
const renames = K.blocks.filter((b) => blockName.get(b.id) !== b.block_no).map((b) => ({ k: b.id, no: blockName.get(b.id) }));
if (renames.length) await sql(IMPORTING + `update blocks t set block_no = x.no from jsonb_to_recordset(${lit(renames)}) x(k int, no text) where t.kodllin_id = x.k`);
log(`duplicate block numbers renamed: ${renames.length}`);

// 1. suppliers + purchases
const parties = [...new Set(K.purchases.map((p) => p.supplier?.company_name).filter(Boolean))];
await sql(IMPORTING + `insert into parties(name, kind) select x, 'supplier' from jsonb_array_elements_text(${lit(parties)}) x where not exists (select 1 from parties where name = x)`);
await chunked('purchases', K.purchases.map((p) => ({ k: p.id, no: p.purchase_no, code: p.purchase_code ?? `PS${p.purchase_auto_no}`, d: p.purchase_date, sup: p.supplier?.company_name ?? null,
  pcs: p.total_pcs ?? 0, w: num(p.weight_ct), pr: num(p.price_ct), tv: num(p.total_price), loc: txt(p.location) })), (D) => `
  insert into purchases(purchase_no, purchase_code, site_id, party_id, purchase_date, kind, consumable_id, total_pcs, weight_ct, price_ct, total_value, location, kodllin_id)
  select x.no, x.code, (select id from sites where code='MASMA'), (select id from parties where name = x.sup limit 1), x.d::date, 'seed',
         (select id from consumables where name='Seed'), x.pcs, x.w, x.pr, x.tv, x.loc, x.k
  from jsonb_to_recordset(${D}) x(k int, no text, code text, d text, sup text, pcs int, w numeric, pr numeric, tv numeric, loc text)
  on conflict (kodllin_id) where kodllin_id is not null do update set purchase_no = excluded.purchase_no, party_id = excluded.party_id, purchase_date = excluded.purchase_date,
    total_pcs = excluded.total_pcs, weight_ct = excluded.weight_ct, price_ct = excluded.price_ct, total_value = excluded.total_value`);

// 2. seeds (new-app-touched seeds keep their status/size)
const TOUCHED = (tbl) => `exists (select 1 from piece_events e where e.piece_id = ${tbl}.id and e.device_id is not null)`;
await chunked('seeds', K.seeds.map((s) => ({ k: s.id, no: s.seed_no, bc: s.barcode_no, lot: txt(s.lot_no), pur: s.purchase_id, size: s.size_id, c: s.seed_color, x: s.seed_stress,
  w: num(s.cr_weight ?? s.weight), l: num(s.length), wd: num(s.width), h: num(s.height), g: s.grow_count ?? 0, s: seedStatus(s), at: ist(s.created_at) })), (D) => `
  insert into seeds(seed_no, barcode, lot_no, site_id, purchase_id, size_band_id, color_id, stress_id, weight, length, width, height, grow_count, status, kodllin_id, created_at)
  select x.no, x.bc, x.lot, (select id from sites where code='MASMA'), (select id from purchases where kodllin_id = x.pur), (select id from size_bands where kodllin_id = x.size),
         (select id from colors where kodllin_id = x.c), (select id from stress_types where kodllin_id = x.x), x.w, x.l, x.wd, x.h, coalesce(x.g,0), x.s, x.k,
         coalesce((x.at::timestamp at time zone 'Asia/Kolkata'), now())
  from jsonb_to_recordset(${D}) x(k int, no text, bc text, lot text, pur int, size int, c int, x int, w numeric, l numeric, wd numeric, h numeric, g int, s text, at text)
  on conflict (kodllin_id) where kodllin_id is not null do update set
    purchase_id = excluded.purchase_id, lot_no = excluded.lot_no, created_at = excluded.created_at,
    status = case when ${TOUCHED('seeds')} then seeds.status else excluded.status end,
    weight = case when ${TOUCHED('seeds')} then seeds.weight else excluded.weight end, length = case when ${TOUCHED('seeds')} then seeds.length else excluded.length end,
    width = case when ${TOUCHED('seeds')} then seeds.width else excluded.width end, height = case when ${TOUCHED('seeds')} then seeds.height else excluded.height end,
    size_band_id = case when ${TOUCHED('seeds')} then seeds.size_band_id else excluded.size_band_id end, grow_count = greatest(seeds.grow_count, excluded.grow_count)`);

// 3. molies (status only if untouched by new-app batches)
await chunked('molies', K.molies.map((m) => ({ k: m.id, no: m.moly_no, t: m.type_id, s: st(m) === 'In Process' ? 'in_use' : 'available', pur: m.purchase_id })), (D) => `
  insert into molies(moly_no, moly_type_id, site_id, status, kodllin_id)
  select x.no, (select id from moly_types where kodllin_id = x.t), (select id from sites where code='MASMA'), x.s, x.k from jsonb_to_recordset(${D}) x(k int, no text, t int, s text, pur int)
  on conflict (kodllin_id) where kodllin_id is not null do update set status = case when exists (select 1 from batch_molies bm join batches b on b.id = bm.batch_id
    where bm.moly_id = molies.id and b.kodllin_id is null and b.status in ('loaded','growing')) then molies.status else excluded.status end`);

// 4. batches (per-machine cutoff)
const batchRows = [];
for (const b of K.batches) {
  const d = batchDetail.get(String(b.id))?.data ?? b;
  const when = d.start_date && String(d.start_date).length > 10 ? d.start_date : (b.start_date ? `${b.start_date} ${b.start_time ?? '00:00:00'}` : b.created_at);
  if (afterCutoff(b.machine_id, when)) { skipped.push({ entity: 'batch', k: b.id, label: b.batch_no, note: 'after new-app start on this machine (compare, not imported)' }); continue; }
  const ss = num(d.seed_size), hs = num(d.holder_size);
  const okSize = ss >= 1 && hs <= 200 && ss < hs;
  batchRows.push({ k: b.id, no: b.batch_no, code: b.transaction_no, m: b.machine_id, recipe: txt(d.recipe_name), dep: num(d.deposition_area), diag: num(d.layout_diagonal),
    nm: num(d.no_of_moly), stack: txt(d.moly_stacking_details), ss: okSize ? ss : null, hs: okSize ? hs : null, notes: txt(d.notes), at: ist(when), s: batchStatusOf(b),
    pcs: num(b.total_seeds) ?? 0, w: num(b.total_issue_weight) ?? 0 });
}
await chunked('batches', batchRows, (D) => `
  insert into batches(id, batch_no, kodllin_batch_code, machine_id, site_id, recipe_id, deposition_area_pct, layout_diagonal_mm, no_of_moly, moly_stacking_text, seed_size, holder_size,
                      notes, loaded_at, status, total_pieces, total_weight, kodllin_id)
  select gen_random_uuid(), x.no, x.code, m.id, m.site_id, (select id from recipes where name = x.recipe and site_id is null limit 1), x.dep, x.diag, x.nm, x.stack, x.ss, x.hs, x.notes,
         coalesce(x.at::timestamp at time zone 'Asia/Kolkata', now()), x.s, x.pcs, x.w, x.k
  from jsonb_to_recordset(${D}) x(k int, no text, code text, m int, recipe text, dep numeric, diag numeric, nm int, stack text, ss int, hs int, notes text, at text, s text, pcs int, w numeric)
  join machines m on m.kodllin_id = x.m
  on conflict (kodllin_id) where kodllin_id is not null do update set status = excluded.status, notes = excluded.notes, moly_stacking_text = excluded.moly_stacking_text,
    total_pieces = excluded.total_pieces, total_weight = excluded.total_weight, recipe_id = excluded.recipe_id`);

// 5. blocks (before cells: cells point at blocks) — duplicates renamed
await chunked('blocks', K.blocks.map((b) => ({ k: b.id, no: blockName.get(b.id), bc: b.barcode_no, size: b.size_id, c: b.block_color, x: b.block_stress, w: num(b.cr_weight ?? b.weight),
  l: num(b.length), wd: num(b.width), h: num(b.height), g: b.grow_count ?? 0, sep: b.seed_separate === 1 || b.seed_separate === '1', s: blockStatus(b), at: ist(b.created_at) })), (D) => `
  insert into blocks(block_no, barcode, site_id, size_band_id, color_id, stress_id, weight, length, width, height, grow_count, seed_separated, status, kodllin_id, created_at)
  select x.no, x.bc, (select id from sites where code='MASMA'), (select id from size_bands where kodllin_id = x.size), (select id from colors where kodllin_id = x.c),
         (select id from stress_types where kodllin_id = x.x), x.w, x.l, x.wd, x.h, coalesce(x.g,0), coalesce(x.sep,false), x.s, x.k, coalesce(x.at::timestamp at time zone 'Asia/Kolkata', now())
  from jsonb_to_recordset(${D}) x(k int, no text, bc text, size int, c int, x int, w numeric, l numeric, wd numeric, h numeric, g int, sep boolean, s text, at text)
  on conflict (kodllin_id) where kodllin_id is not null do update set block_no = excluded.block_no, created_at = excluded.created_at, seed_separated = excluded.seed_separated or blocks.seed_separated,
    status = case when ${TOUCHED('blocks')} then blocks.status else excluded.status end,
    weight = case when ${TOUCHED('blocks')} then blocks.weight else excluded.weight end, height = case when ${TOUCHED('blocks')} then blocks.height else excluded.height end,
    length = case when ${TOUCHED('blocks')} then blocks.length else excluded.length end, width = case when ${TOUCHED('blocks')} then blocks.width else excluded.width end,
    size_band_id = case when ${TOUCHED('blocks')} then blocks.size_band_id else excluded.size_band_id end, grow_count = greatest(blocks.grow_count, excluded.grow_count)`);
// blocks the snapshot had skipped as duplicates now exist with -2; links
await chunked('block links', K.blocks.filter((b) => b.parent_block_id || b.seed_id).map((b) => ({ k: b.id, p: b.parent_block_id, s: b.seed_id })), (D) => `
  update blocks t set parent_block_id = (select id from blocks p where p.kodllin_id = x.p), seed_id = (select id from seeds s where s.kodllin_id = x.s)
  from jsonb_to_recordset(${D}) x(k int, p int, s int) where t.kodllin_id = x.k`);

// 6. batch cells
const cellRows = [];
for (const b of batchRows) for (const c of cellsOf.get(b.k) ?? []) cellRows.push({ b: b.k, no: c.no, r: c.row, c: c.col, t: c.type, p: c.kid, w: c.w, l: c.l, wd: c.wd, h: c.h });
await chunked('batch cells', cellRows, (D) => `
  insert into batch_cells(batch_id, cell_no, row, col, piece_type, seed_id, block_id, start_weight, start_length, start_width, start_height)
  select b.id, x.no, x.r, x.c, x.t, case when x.t = 'seed' then s.id end, case when x.t = 'block' then k.id end, x.w, x.l, x.wd, x.h
  from jsonb_to_recordset(${D}) x(b int, no int, r int, c int, t text, p int, w numeric, l numeric, wd numeric, h numeric)
  join batches b on b.kodllin_id = x.b
  left join seeds s on x.t = 'seed' and s.kodllin_id = x.p left join blocks k on x.t = 'block' and k.kodllin_id = x.p
  where (x.t = 'seed' and s.id is not null) or (x.t = 'block' and k.id is not null)
  on conflict do nothing`, 2000);

// 7. chocolates
await chunked('chocolates', K.chocolates.map((c) => ({ k: c.id, no: c.chocolate_no, bc: c.barcode_no, b: c.batch_id, w: num(c.weight), cw: num(c.cr_weight), l: num(c.length), wd: num(c.width),
  h: num(c.height), c: c.color_id, x: c.stress_id, n: c.total_seeds, s: chocStatus(c), at: ist(c.created_at) })), (D) => `
  insert into chocolates(chocolate_no, barcode, site_id, batch_id, weight, current_weight, length, width, height, color_id, stress_id, total_pieces, status, kodllin_id, created_at)
  select x.no, x.bc, (select id from sites where code='MASMA'), (select id from batches where kodllin_id = x.b), x.w, x.cw, x.l, x.wd, x.h,
         (select id from colors where kodllin_id = x.c), (select id from stress_types where kodllin_id = x.x), x.n, x.s, x.k, coalesce(x.at::timestamp at time zone 'Asia/Kolkata', now())
  from jsonb_to_recordset(${D}) x(k int, no text, bc text, b int, w numeric, cw numeric, l numeric, wd numeric, h numeric, c int, x int, n int, s text, at text)
  on conflict (kodllin_id) where kodllin_id is not null do update set batch_id = excluded.batch_id, current_weight = case when ${TOUCHED('chocolates')} then chocolates.current_weight else excluded.current_weight end,
    height = case when ${TOUCHED('chocolates')} then chocolates.height else excluded.height end, status = case when ${TOUCHED('chocolates')} then chocolates.status else excluded.status end`);
await sql(IMPORTING + `update blocks k set chocolate_id = c.id from chocolates c where c.kodllin_id = (select (b->>'chocolate_id')::int from jsonb_array_elements(${lit(K.blocks.filter((b) => b.chocolate_id).map((b) => ({ id: b.id, chocolate_id: b.chocolate_id })))}) b where (b->>'id')::int = k.kodllin_id limit 1) and k.kodllin_id is not null and k.chocolate_id is null`);

// 8. cycles — built from Kodllin's cycle histories (real start/end times, cycle numbers, stored figures, chocolate).
//    Kodllin jobs are often typed in later as backlog, so their own dates are entry dates; they only supply run no / remarks.
const hist = new Map(); for (const c of K.chocolates) for (const h of c.batch_process_histories ?? []) hist.set(h.id, { ...h, chocolate_id: h.chocolate_id ?? c.id });
const growing = K.issues.filter((i) => i.process?.process_name === 'Growing' || i.process_id === 1).sort((a, b) => a.id - b.id);
const current = new Map(K.status.map((m) => [m.id, m.crstatus]));
const ejByBatchCycle = new Map(); for (const j of endJobs.values()) if (j?.status === 'success') ejByBatchCycle.set(`${j.data.batch_no}:${Number(j.data.cycle_no)}`, j.data);
const jobsByBatch = new Map(); for (const i of growing) if (i.batch_id) { const a = jobsByBatch.get(i.batch_id) ?? []; a.push(i); jobsByBatch.set(i.batch_id, a); }
const histByBatch = new Map(); for (const h of hist.values()) { const a = histByBatch.get(h.batch_id) ?? []; a.push(h); histByBatch.set(h.batch_id, a); }
const cycleRows = []; const heightRows = []; const jobToCycleKid = new Map(); const usedCycleNo = new Map();
// Kodllin overwrites per-cell heights at each End Job, but saves a copy of the cell heights with every chocolate it makes:
// those are the cycle's FINAL heights (verified: 98.4 % identical to End Job finals). Starts are rebuilt from them.
const chocSeedsRaw = details('chocolate-seeds');
const chocFinals = (chocKid) => {
  const j = chocSeedsRaw.get(String(chocKid)); if (!j) return null;
  const m = new Map(); for (const r of unser(j.seed_list)) { const no = Number(r?.cell_no ?? r?.cell?.no); const h = num(r?.height); if (no && h != null) m.set(no, h); }
  return m.size ? m : null;
};
const facedHeight = (chocKid) => {   // latest laser-facing receive of that chocolate
  const j = tx.chocolate.get(String(chocKid)); let d = j?.data ?? j; if (d && !Array.isArray(d)) d = d.data ?? []; if (!Array.isArray(d)) return null;
  const r = d.filter((x) => x.transaction_type === 'Receive Transaction' && x.process_id === 2).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
  return r ? num(r.e_height ?? r.i_height) : null;
};
const derivedCycles = new Set();
const RUNNING_OFFSET = 900000000;   // running cycles have no history yet: kodllin_id = offset + job id
for (const [bid, hs] of histByBatch) {
  const b = batchOf.get(bid); if (!b || !batchRows.some((x) => x.k === bid)) continue;
  const jobs = (jobsByBatch.get(bid) ?? []).filter((i) => st(i) === 'Completed');
  hs.sort((x, y) => Number(x.cycle_no) - Number(y.cycle_no));
  hs.forEach((h, idx) => {
    const cno = Number(h.cycle_no); const key = `${bid}:${cno}`;
    if (afterCutoff(b.machine_id, h.job_start_time)) { skipped.push({ entity: 'cycle', k: h.id, label: `${b.batch_no} C${cno}`, note: 'after new-app start on this machine (compare, not imported)' }); return; }
    if (usedCycleNo.has(key)) { skipped.push({ entity: 'cycle', k: h.id, label: `${b.batch_no} C${cno}`, note: `cycle number ${cno} appears twice in Kodllin history for this batch` }); return; }
    usedCycleNo.set(key, h.id);
    const job = jobs[idx] ?? null; if (job) jobToCycleKid.set(job.id, h.id);
    const e = ejByBatchCycle.get(`${b.batch_no}:${cno}`) ?? null;
    cycleRows.push({ k: h.id, job: e?.job_no ?? job?.transaction_no ?? null, b: bid, m: h.machine_id ?? b.machine_id, no: cno, run: txt(e?.run_no ?? job?.run_no),
      it: cno === 1 ? 'batch' : 'chocolate', sa: ist(h.job_start_time), ea: ist(h.job_end_time),
      late: txt(job?.late_start_reason === 'NA' ? null : job?.late_start_reason), rem: txt(job?.remark), endrem: txt(e?.remark ?? h.remark),
      rid: e?.reason_id ?? null, rname: txt(h.reason), fin: !!(e?.is_final || /final/i.test(h.type ?? '')), s: h.job_end_time ? 'completed' : 'running', choc: h.chocolate_id,
      sb: txt(e?.created_by ?? users.get(Number(h.start_by)) ?? null), eb: txt(users.get(Number(e?.job_end_by ?? h.end_by)) ?? null),
      stored: { avg_growth_rate: num(h.avg_growth_rate), mkb: num(h.mkb_value), net_height: num(h.net_height), run_hours: num(h.run_hours), net_weight: num(h.net_weight),
        avg_growth: num(h.avg_growth), max_seed_size: num(h.max_seed_size), weight_entering: num(h.total_chocolate_weight_entering) } });
    const cellsE = e?.selected_seed ?? [];
    const allSame = cellsE.length > 0 && cellsE.every((c) => num(c.height) === num(c.r_height));
    if (cellsE.length && !allSame) {
      for (const c of cellsE) heightRows.push({ cyc: h.id, b: bid, no: Number(c.cell_no ?? c.cell?.no), sh: num(c.height), fh: num(c.r_height) });
    } else {
      // finals from this cycle's chocolate; starts: batch loading heights (cycle 1), else faced height or previous chocolate's finals
      const fin = chocFinals(h.chocolate_id);
      if (fin) {
        const prev = idx > 0 && Number(hs[idx - 1].cycle_no) === cno - 1 ? hs[idx - 1] : null;
        const faced = prev ? facedHeight(prev.chocolate_id) : null;
        const prevFin = prev ? chocFinals(prev.chocolate_id) : null;
        const loadH = new Map((cellsOf.get(bid) ?? []).map((c) => [c.no, c.h]));
        for (const [no, fh] of fin) {
          const sh = cno === 1 ? loadH.get(no) ?? null : prev ? faced ?? prevFin?.get(no) ?? null : null;
          heightRows.push({ cyc: h.id, b: bid, no, sh, fh });
        }
        derivedCycles.add(h.id);
      }
    }
  });
}
// cycles running now in Kodllin (current machine job, no history row yet)
for (const [mk, cr] of current) {
  const j = cr?.last_job; if (!j || !/operational/i.test(cr?.cr_status?.statusDisplay ?? '') || !batchRows.some((x) => x.k === j.batch_id)) continue;
  if (cutoffs.has(mk)) continue;
  const b = batchOf.get(j.batch_id); const cno = (histByBatch.get(j.batch_id) ?? []).reduce((m, h) => Math.max(m, Number(h.cycle_no)), 0) + 1;
  const kid = RUNNING_OFFSET + j.id; jobToCycleKid.set(j.id, kid);
  cycleRows.push({ k: kid, job: j.transaction_no, b: j.batch_id, m: mk, no: cno, run: txt(j.run_no), it: cno === 1 ? 'batch' : 'chocolate', sa: ist(cr.job_start_time ?? j.created_at), ea: null,
    late: txt(j.late_start_reason === 'NA' ? null : j.late_start_reason), rem: txt(j.remark), endrem: null, rid: null, rname: null, fin: false, s: 'running', choc: null,
    sb: txt(users.get(Number(j.issue_by)) ?? null), eb: null, stored: null });
  usedCycleNo.set(`${j.batch_id}:${cno}`, kid); void b;
}
// Kodllin jobs that are not represented (withdrawn / cancelled / pre-batch / no history) → listed for review
for (const i of growing) {
  if (jobToCycleKid.has(i.id)) continue;
  const why = !i.batch_id ? 'early Kodllin job from before batches existed (kept as raw record)' : !batchOf.has(i.batch_id) ? 'its batch no longer exists in Kodllin (kept as raw record)'
    : st(i) === 'Completed' ? 'completed job without a Kodllin cycle-history row (kept as raw record)' : `job ${st(i)} in Kodllin (not a cycle)`;
  skipped.push({ entity: 'job', k: i.id, label: `${i.transaction_no} ${i.batch_no ?? ''}`, note: why });
}
if (process.argv.includes('--reset-cycles')) {
  // reload imported cycles from scratch (new-app cycles are never touched)
  await sql(IMPORTING + `update machine_state set cycle_id = null where cycle_id in (select id from cycles where kodllin_id is not null);
    update chocolates set origin_cycle_id = null where origin_cycle_id in (select id from cycles where kodllin_id is not null);
    update readings set cycle_id = null where cycle_id in (select id from cycles where kodllin_id is not null);
    update cycles set input_chocolate_id = null, output_chocolate_id = null where kodllin_id is not null;
    delete from cycles where kodllin_id is not null;`);
  log('  imported cycles cleared for a clean reload');
}
await chunked('cycles', cycleRows, (D) => `
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, late_start_reason, start_remark, end_at, end_entered_at, end_reason_id, end_remark,
                     is_final, status, started_by_name, ended_by_name, kodllin_stored, kodllin_job_no, kodllin_id)
  select gen_random_uuid(), b.id, m.id, m.site_id, x.no, x.run, x.it,
         coalesce(x.sa::timestamp at time zone 'Asia/Kolkata', (x.ea::timestamp at time zone 'Asia/Kolkata') - make_interval(secs => coalesce((x.stored->>'run_hours')::numeric, 0) * 3600), now()),
         coalesce(x.sa::timestamp at time zone 'Asia/Kolkata', x.ea::timestamp at time zone 'Asia/Kolkata', now()), x.late, x.rem,
         (x.ea::timestamp at time zone 'Asia/Kolkata'), (x.ea::timestamp at time zone 'Asia/Kolkata'),
         coalesce((select id from closure_reasons where kodllin_id = x.rid), (select id from closure_reasons where lower(name) = lower(x.rname) limit 1)), x.endrem,
         x.fin, x.s, x.sb, x.eb, x.stored, x.job, x.k
  from jsonb_to_recordset(${D}) x(k int, job text, b int, m int, no int, run text, it text, sa text, ea text, late text, rem text, endrem text, rid int, rname text, fin boolean, s text,
                                 choc int, sb text, eb text, stored jsonb)
  join batches b on b.kodllin_id = x.b join machines m on m.kodllin_id = x.m
  on conflict (kodllin_id) where kodllin_id is not null do update set end_at = excluded.end_at, end_entered_at = excluded.end_entered_at, end_reason_id = excluded.end_reason_id,
    end_remark = excluded.end_remark, is_final = excluded.is_final, status = excluded.status, kodllin_stored = excluded.kodllin_stored, ended_by_name = excluded.ended_by_name
  on conflict do nothing`.replace(/\n  on conflict do nothing$/, ''));
// unique (batch_id, cycle_no) clashes are reported instead of failing the whole import
await chunked('cycle → chocolate links', cycleRows.filter((c) => c.choc).map((c) => ({ k: c.k, ch: c.choc })), (D) => `
  update cycles cy set output_chocolate_id = ch.id from jsonb_to_recordset(${D}) x(k int, ch int) join chocolates ch on ch.kodllin_id = x.ch where cy.kodllin_id = x.k;
  update chocolates ch set origin_cycle_id = cy.id from cycles cy where cy.output_chocolate_id = ch.id and ch.origin_cycle_id is null`);
await sql(IMPORTING + `update cycles c set input_chocolate_id = p.output_chocolate_id from cycles p where c.kodllin_id is not null and c.input_type = 'chocolate' and c.input_chocolate_id is null
  and p.batch_id = c.batch_id and p.cycle_no = c.cycle_no - 1`);
// Kodllin End Job records sometimes list a cell twice: keep the last entry per cycle + cell
// (a second copy carries the start height already overwritten with the final): start = lowest recorded height, final = highest final
const hmap = new Map();
for (const h of heightRows.filter((x) => x.no)) {
  const key = `${h.cyc}:${h.no}`; const cur = hmap.get(key);
  if (!cur) { hmap.set(key, { ...h }); continue; }
  if (h.sh != null && (cur.sh == null || h.sh < cur.sh)) cur.sh = h.sh;
  if (h.fh != null && (cur.fh == null || h.fh > cur.fh)) cur.fh = h.fh;
}
const heightUnique = [...hmap.values()];
await chunked('cell heights', heightUnique, (D) => `
  insert into cycle_cell_heights(cycle_id, cell_id, start_height, final_height)
  select cy.id, bc.id, x.sh, x.fh from jsonb_to_recordset(${D}) x(cyc int, b int, no int, sh numeric, fh numeric)
  join cycles cy on cy.kodllin_id = x.cyc join batch_cells bc on bc.batch_id = cy.batch_id and bc.cell_no = x.no
  on conflict (cycle_id, cell_id) do update set start_height = excluded.start_height, final_height = excluded.final_height`, 3000);

// metrics with the app formulas (same as floor_cycle_end); weight entering per Kodllin rules
await sql(IMPORTING + `with m as (
  select c.id, round((extract(epoch from c.end_at - c.start_at) / 3600)::numeric, 2) hours,
         avg(h.start_height) abh, avg(h.final_height) filter (where h.final_height > 0) ag,
         max(h.final_height) filter (where h.final_height > 0) mx, min(h.final_height) filter (where h.final_height > 0) mn,
         (select max(start_width) from batch_cells where batch_id = c.batch_id) mss
  from cycles c join cycle_cell_heights h on h.cycle_id = c.id where c.kodllin_id is not null and c.end_at is not null group by c.id)
  update cycles c set run_hours = m.hours, avg_batch_height = round(m.abh, 2), avg_growth = round(m.ag, 2), net_height = round(m.ag - m.abh, 2),
    avg_growth_rate = case when m.hours > 0 then round((m.ag - m.abh) * 1000 / m.hours, 2) end,
    max_growth_rate = case when m.hours > 0 then round((m.mx - m.abh) * 1000 / m.hours, 2) end,
    min_growth_rate = case when m.hours > 0 then round((m.mn - m.abh) * 1000 / m.hours, 2) end,
    max_seed_size = round(m.mss, 2), mkb_pct = case when m.mss > 0 then round((m.ag - m.abh) * 100 / m.mss, 2) end,
    weight_entering = (c.kodllin_stored->>'weight_entering')::numeric,
    net_weight = (select coalesce(current_weight, weight) from chocolates where id = c.output_chocolate_id) - (c.kodllin_stored->>'weight_entering')::numeric
  from m where m.id = c.id`);
// rebuilt start heights that do not reproduce Kodllin's own figures (e.g. a change in between we cannot see): keep Kodllin's figures
const restored = (await sql(IMPORTING + `with d as (select (x #>> '{}')::int k from jsonb_array_elements(${lit([...derivedCycles])}) x)
  update cycles c set run_hours = (c.kodllin_stored->>'run_hours')::numeric, avg_growth = (c.kodllin_stored->>'avg_growth')::numeric,
    net_height = (c.kodllin_stored->>'net_height')::numeric, avg_growth_rate = (c.kodllin_stored->>'avg_growth_rate')::numeric, mkb_pct = (c.kodllin_stored->>'mkb')::numeric,
    max_seed_size = (c.kodllin_stored->>'max_seed_size')::numeric, weight_entering = (c.kodllin_stored->>'weight_entering')::numeric, net_weight = (c.kodllin_stored->>'net_weight')::numeric
  from d where c.kodllin_id = d.k and c.kodllin_stored ? 'avg_growth_rate' and (c.kodllin_stored->>'avg_growth_rate') is not null
    and (c.avg_growth_rate is null or abs(c.avg_growth_rate - (c.kodllin_stored->>'avg_growth_rate')::numeric) > 0.05)
  returning c.kodllin_id`)).map((r) => r.kodllin_id);
log(`  per-cell heights rebuilt for ${derivedCycles.size} older cycles; ${derivedCycles.size - restored.length} reproduce Kodllin's figures, ${restored.length} keep Kodllin's figures`);
// cycles without per-cell heights in Kodllin (older End Jobs) keep Kodllin's stored figures
await sql(IMPORTING + `update cycles c set run_hours = (c.kodllin_stored->>'run_hours')::numeric, avg_growth = (c.kodllin_stored->>'avg_growth')::numeric,
    net_height = (c.kodllin_stored->>'net_height')::numeric, avg_growth_rate = (c.kodllin_stored->>'avg_growth_rate')::numeric, mkb_pct = (c.kodllin_stored->>'mkb')::numeric,
    max_seed_size = (c.kodllin_stored->>'max_seed_size')::numeric, weight_entering = (c.kodllin_stored->>'weight_entering')::numeric, net_weight = (c.kodllin_stored->>'net_weight')::numeric
  where c.kodllin_id is not null and c.kodllin_stored is not null and not exists (select 1 from cycle_cell_heights h where h.cycle_id = c.id)`);
log('  metrics recomputed with the app formulas (cycles with per-cell heights); Kodllin figures kept for the rest');

// 9. readings
await chunked('readings', K.readings.filter((r) => { const when = `${r.start_date} ${r.start_time ?? '00:00:00'}`; if (afterCutoff(r.machine_id, when)) { skipped.push({ entity: 'reading', k: r.id, label: `${r.start_date}`, note: 'after new-app start on this machine' }); return false; } return true; })
  .map((r) => ({ k: r.id, m: r.machine_id, j: jobToCycleKid.get(r.job_id) ?? null, t: r.record_type === 1 ? 'pre_process' : 'hourly', at: `${r.start_date}T${r.start_time ?? '00:00:00'}`,
    mh: num(r.moly_h), mt: num(r.moly_temp), mtorr: num(r.m_torr), pcs: num(r.total_pcs), pw: num(r.power), rp: num(r.ref_power), ch: num(r.chamber), pl: num(r.planum), h2: num(r.h2),
    ch4: num(r.che), o2: num(r.o2), n2: num(r.n2), rem: [r.size ? `size ${r.size}` : null, r.remark].filter(Boolean).join(' · ') || null })), (D) => `
  insert into readings(id, machine_id, site_id, cycle_id, record_type, taken_at, moly_h, moly_temp, m_torr, total_pcs, power, ref_power, chamber, plenum, h2, ch4, o2, n2, remark, source, kodllin_id)
  select gen_random_uuid(), m.id, m.site_id, (select id from cycles where kodllin_id = x.j), x.t, (x.at::timestamp at time zone 'Asia/Kolkata'), x.mh, x.mt, x.mtorr, x.pcs, x.pw, x.rp, x.ch, x.pl,
         x.h2, x.ch4, x.o2, x.n2, x.rem, 'manual', x.k
  from jsonb_to_recordset(${D}) x(k int, m int, j int, t text, at text, mh numeric, mt numeric, mtorr numeric, pcs int, pw numeric, rp numeric, ch numeric, pl numeric, h2 numeric, ch4 numeric, o2 numeric, n2 numeric, rem text)
  join machines m on m.kodllin_id = x.m
  on conflict (kodllin_id) where kodllin_id is not null do update set cycle_id = excluded.cycle_id`);

// 10. checklists (Kodllin keeps who completed them, not each step)
await chunked('checklists', K.checklists.filter((c) => { if (afterCutoff(c.machine_id, c.created_at)) { skipped.push({ entity: 'checklist', k: c.id, label: c.created_at, note: 'after new-app start on this machine' }); return false; } return true; })
  .map((c) => ({ k: c.id, m: c.machine_id, at: ist(c.created_at), op: txt(c.operator_name) ?? users.get(Number(c.created_by)) ?? null })), (D) => `
  with ins as (
    insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status, operator_name, kodllin_id)
    select gen_random_uuid(), m.id, m.site_id, (select id from checklist_templates where name = 'Machine Cleaning' and site_id = m.site_id limit 1),
           (x.at::timestamp at time zone 'Asia/Kolkata'), (x.at::timestamp at time zone 'Asia/Kolkata'), 'completed', x.op, x.k
    from jsonb_to_recordset(${D}) x(k int, m int, at text, op text) join machines m on m.kodllin_id = x.m
    on conflict (kodllin_id) where kodllin_id is not null do nothing
    returning id, template_id, completed_at, operator_name)
  insert into checklist_run_steps(run_id, step_id, step_no, done_at, done_by, done_by_name, pin_verified)
  select ins.id, s.id, s.step_no, ins.completed_at, null, ins.operator_name, false from ins join checklist_steps s on s.template_id = ins.template_id`);

// 11. piece history from Kodllin transactions
const evName = (t, p) => ({ 'In Batch': 'loaded', 'Generate Block': 'cut_from_chocolate', 'Dept Transfer': 'transferred', Purchase: 'purchased', 'End Job': 'grown', Edit: 'edited',
  Scrap: 'scrapped', 'Scrapped Receive Transaction': 'scrapped', 'Cancel Process': 'laser_cancelled', 'END JOB': 'grown',
  'Issue Process': 'issued', 'Receive Transaction': p === 2 ? 'faced' : p === 13 ? 'received' : p === 1 ? 'grown' : 'received' }[t] ?? 'kodllin_other');
for (const kind of ['seed', 'block', 'chocolate']) {
  const evs = [];
  for (const [kid, j] of tx[kind]) {
    let d = j?.data ?? j; if (d && !Array.isArray(d)) d = d.data ?? []; if (!Array.isArray(d)) continue;
    for (const r of d) evs.push({ p: Number(kid), ref: `tx:${r.id}`, ev: evName(r.transaction_type, r.process_id), at: ist(r.created_at), w: num(r.received_weight ?? r.issue_weight),
      l: num(r.e_length ?? r.i_length), wd: num(r.e_width ?? r.i_width), h: num(r.e_height ?? r.i_height),
      note: [r.transaction_number, r.transaction_type, r.remark].filter(Boolean).join(' · ') });
  }
  const tbl = { seed: 'seeds', block: 'blocks', chocolate: 'chocolates' }[kind]; const noCol = { seed: 'seed_no', block: 'block_no', chocolate: 'chocolate_no' }[kind];
  await chunked(`${kind} history events`, evs, (D) => `
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, weight, length, width, height, site_id, note, kodllin_ref)
    select '${kind}', t.id, t.${noCol}, x.ev, coalesce(x.at::timestamp at time zone 'Asia/Kolkata', now()), x.w, x.l, x.wd, x.h, t.site_id, x.note, x.ref
    from jsonb_to_recordset(${D}) x(p int, ref text, ev text, at text, w numeric, l numeric, wd numeric, h numeric, note text) join ${tbl} t on t.kodllin_id = x.p
    on conflict (piece_type, piece_id, kodllin_ref) where kodllin_ref is not null do nothing`, 3000);
}
// the one-line "Kodllin snapshot" entries are replaced by the real history
await sql(`delete from piece_events e where e.event_type = 'imported' and e.note = 'Kodllin snapshot 01-12-2026'
  and exists (select 1 from piece_events k where k.piece_id = e.piece_id and k.kodllin_ref is not null)`);

// 12. machine board mirrors Kodllin for machines not yet used in the new app
const mirror = K.status.filter((m) => !cutoffs.has(m.id)).map((m) => {
  const s = (m.crstatus?.cr_status?.statusDisplay ?? '').toLowerCase();
  const state = s.includes('operational') ? 'operational' : s.includes('available') ? 'available' : s.includes('prep') ? 'prep_needed' : s.includes('down') ? 'down' : 'prep_needed';
  return { m: m.id, s: state, b: m.crstatus?.batch_id ?? null, j: state === 'operational' ? jobToCycleKid.get(m.crstatus?.last_job?.id) ?? null : null, since: ist(m.crstatus?.updated_at ?? null) };
});
await sql(IMPORTING + `update machine_state ms set state = x.s::machine_state_t,
    batch_id = (select id from batches where kodllin_id = x.b and status in ('loaded','growing','completed')),
    cycle_id = (select id from cycles where kodllin_id = x.j and status = 'running'),
    since = coalesce(x.since::timestamp at time zone 'Asia/Kolkata', ms.since), updated_at = now()
  from jsonb_to_recordset(${lit(mirror)}) x(m int, s text, b int, j int, since text) join machines m on m.kodllin_id = x.m where ms.machine_id = m.id`);
log(`  machine board mirrored from Kodllin for ${mirror.length} machines (others are run in the new app)`);

const dateFixes = [];   // utilities rows whose typed date was impossible
// 12b. utilities monitoring logs → utility_readings (one per Kodllin record; tank rows split per tank)
{
  const nul = (v) => (v == null || ['', 'null', 'NA', 'N/A', '-'].includes(String(v).trim()) ? null : String(v).trim());
  const yn = (v) => { const t = nul(v)?.toUpperCase(); return !t ? null : /^(Y|YES|YAS)$/.test(t) ? 'YES' : /^(N|NO)$/.test(t) ? 'NO' : t; };
  // Kodllin's typed date; when it is clearly a typo (e.g. 2028, 2006) use the moment the entry was made in Kodllin instead, and report it
  const at = (r, form) => {
    const typed = `${String(r.date).slice(0, 10)}T${r.time ?? '00:00:00'}`;
    const m = String(r.created_at ?? '').match(/^(\d{2})-(\d{2})-(\d{4}) (\d{2}:\d{2}:\d{2})/); if (!m) return typed;
    const made = `${m[3]}-${m[2]}-${m[1]}T${m[4]}`; const diff = (new Date(typed) - new Date(made)) / 86_400_000;
    if (diff > 1 || typed < '2025-06-01') {   // future vs the entry, or before Kodllin was used at Pearl; late backlog typing stays as typed
      dateFixes.push({ e: form, k: r.id, label: `${form} #${r.id}`, kv: typed.slice(0, 10), nv: made.slice(0, 10) }); return made; }
    return typed;
  };
  const by = (r) => nul(r.monitoring_by) ?? nul(r.checked_by) ?? nul(r.entry_by) ?? (r.creator ? [r.creator.first_name, r.creator.last_name].filter(Boolean).join(' ') : null) ?? users.get(r.created_by) ?? null;
  const pick = (r, map) => Object.fromEntries(Object.entries(map).map(([k, src]) => [k, typeof src === 'function' ? src(r) : nul(r[src])]).filter(([, v]) => v != null));
  const U = [];
  // before Kodllin had a chiller list (Feb 2026) staff chose machine PE01/PE02/PE03 to mean chiller 1/2/3
  for (const r of rows('chiller')) U.push({ f: 'chiller', k: r.id, unit: r.chiller_id ?? ([1, 2, 3].includes(r.machine_id) ? r.machine_id : null), at: at(r, 'chiller'), by: by(r), rem: null,
    v: pick(r, { set_point: 'set_point', tank_temp: 'tank_temp', amps: 'amps', fla: 'fla', exv: 'exv', ssh: 'ssh', dsh: 'dsh', st: 'st', dt: 'dt', sst: 'sst', sct: 'sct', ea: 'ea', ca: 'ca',
      alarm: (x) => yn(x.alarm), state: (x) => nul(x.remarks)?.toUpperCase() }) });
  for (const r of rows('hydrogen_generator')) U.push({ f: 'h2_generator', k: r.id, at: at(r, 'h2_generator'), by: by(r), rem: nul(r.remarks),
    v: pick(r, { lg_220: (x) => nul(String(x.lg_220 ?? '').replace('%', '')), rs_209: 'rs_209', pt_307: 'pt_307', pt_312: 'pt_312', h1_slpm: 'h1_slpm', te_218: 'te_218',
      in_water_tds: 'in_water_tds', out_water_tds: 'out_water_tds', alarm: (x) => yn(x.alarm) }) });
  for (const r of rows('gas')) U.push({ f: 'gas', k: r.id, at: at(r, 'gas'), by: by(r), rem: nul(r.remarks),
    v: pick(r, { h2_c1: 'h2_c1', h2_c2: 'h2_c2', ch4_c1: 'ch4_c1', ch4_c2: 'ch4_c2', n2_c1: 'n2_c1', n2_c2: 'n2_c2', o2_c1: 'o2_c1', o2_c2: 'o2_c2', ar_c1: 'ar_c1', ar_c2: 'ar_c2',
      cda_bank: 'cda_press_gas_bank', cda_line1: 'cda_press_gas_line1', cda_line2: 'cda_press_gas_line2', cda_line3: 'cda_press_gas_line3' }) });
  for (const r of rows('ro_water')) U.push({ f: 'ro_water', k: r.id, at: at(r, 'ro_water'), by: by(r), rem: nul(r.remarks),
    v: pick(r, { tds: 'tds', ph: 'ph', inlet: 'inlet_water', outlet: 'outlet_water', amp: 'amp', visual: 'visual_check' }) });
  for (const r of rows('tank')) for (let n = 1; n <= 5; n++) {
    const v = pick(r, { tds: `tank${n}_tds`, qty: `tank${n}_qty`, ph: `tank${n}_ph`, visual: `tank${n}_visual_check` });
    if (Object.keys(v).length) U.push({ f: 'tank', k: r.id * 10 + n, unitName: `Tank ${n}`, at: at(r, 'tank'), by: by(r), rem: nul(r.remarks), v });
  }
  for (const r of rows('cylinder-history')) U.push({ f: 'cylinder', k: r.id, at: `${String(r.cylinder_added_at).slice(0, 10)}T09:00:00`, by: nul(r.entry_by), rem: null,
    v: pick(r, { cylinder: (x) => x.cylinder?.cylinder_type ?? null, capacity: 'cylinder_cap', qty: (x) => nul(x.cylinder_qty), supplier: 'remark' }) });
  // numbers where the form says number (Kodllin keeps text)
  const forms = await sql(`select code, fields from utility_forms`); const numKeys = new Map(forms.map((f) => [f.code, new Set(f.fields.filter((x) => x.type === 'number').map((x) => x.key))]));
  for (const u of U) for (const [key, val] of Object.entries(u.v)) if (numKeys.get(u.f)?.has(key)) { const n = num(val); if (n == null) delete u.v[key]; else u.v[key] = n; }
  const masma = "(select id from sites where code = 'MASMA')";
  await chunked('utilities readings', U.filter((u) => Object.keys(u.v).length), (D) => `
    insert into utility_readings(id, form_id, unit_id, site_id, taken_at, shift, vals, remark, by_name, kodllin_id)
    select gen_random_uuid(), f.id, un.id, ${masma}, x.at::timestamp at time zone 'Asia/Kolkata',
           case when extract(hour from x.at::timestamp) >= 9 and extract(hour from x.at::timestamp) < 21 then 'Day' else 'Night' end, x.v, x.rem, x.by, x.k
    from jsonb_to_recordset(${D}) x(f text, k int, unit int, "unitName" text, at text, by text, rem text, v jsonb)
    join utility_forms f on f.code = x.f
    left join utility_units un on un.form_id = f.id and un.site_id = ${masma} and (un.kodllin_id = x.unit or un.name = x."unitName")
    on conflict (form_id, kodllin_id) where kodllin_id is not null do update set vals = excluded.vals, remark = excluded.remark, by_name = excluded.by_name,
      taken_at = excluded.taken_at, unit_id = excluded.unit_id, shift = excluded.shift`, 1000);
  log(`  utilities dates corrected: ${dateFixes.length}`);
}

// 13. raw records for later phases (monitoring logs, laser transactions, machine images, cylinders)
for (const [entity, list] of [['chiller', rows('chiller')], ['hydrogen_generator', rows('hydrogen_generator')], ['gas', rows('gas')], ['cylinder_history', rows('cylinder-history')],
  ['machine_images', rows('get-machine-images')], ['laser_issue', K.issues.filter((i) => [2, 13].includes(i.process_id) || ['Laser Cutting', 'Laser Cutting Pkt'].includes(i.process?.process_name))],
  ['receive', rows('process-receive')], ['growing_job', growing], ['dept_transfer', K.issues.filter((i) => !i.process_id && !i.process)], ['machine_shutdown', rows('report_machine-shutdown')],
  ['machine_status_history', rows('report_machine-status-history')]]) {
  if (!list.length) continue;
  await chunked(`raw ${entity}`, list.map((r) => ({ e: entity, k: r.id, d: r })), (D) => `
    insert into import_raw(entity, kodllin_id, data) select x.e, x.k, x.d from jsonb_to_recordset(${D}) x(e text, k int, d jsonb)
    on conflict (entity, kodllin_id) do update set data = excluded.data, imported_at = now()`, entity === 'growing_job' || entity === 'laser_issue' || entity === 'receive' ? 60 : 400);
}

// 14. mismatch report
await sql(`delete from import_mismatches where run_id = ${run}`);
if (dateFixes.length) await sql(`insert into import_mismatches(run_id, entity, kodllin_id, label, field, kodllin_value, new_value, note)
  select ${run}, x.e, x.k, x.label, 'date typo', x.kv, x.nv, 'date typed in Kodllin is impossible — the day it was entered is used'
  from jsonb_to_recordset(${lit(dateFixes)}) x(e text, k int, label text, kv text, nv text)`);
if (clashes.length) await chunked('number clashes', clashes, (D) => `insert into import_mismatches(run_id, entity, kodllin_id, label, field, note)
  select ${run}, x.entity, x.k, x.label, 'number clash', x.note from jsonb_to_recordset(${D}) x(entity text, k int, label text, note text)`);
if (skipped.length) await chunked('skipped (parallel run)', skipped, (D) => `insert into import_mismatches(run_id, entity, kodllin_id, label, field, note)
  select ${run}, x.entity, x.k, x.label, 'not imported', x.note from jsonb_to_recordset(${D}) x(entity text, k int, label text, note text)`);
await sql(`insert into import_mismatches(run_id, entity, kodllin_id, label, field, kodllin_value, new_value, note)
  select ${run}, 'cycle', c.kodllin_id, c.kodllin_job_no || ' ' || b.batch_no || ' C' || c.cycle_no, f.field, f.kv, f.nv, 'differs by more than 0.02'
  from cycles c join batches b on b.id = c.batch_id
  cross join lateral (values ('avg_growth_rate', (c.kodllin_stored->>'avg_growth_rate'), c.avg_growth_rate::text),
                             ('mkb_pct', (c.kodllin_stored->>'mkb'), c.mkb_pct::text),
                             ('net_height', (c.kodllin_stored->>'net_height'), c.net_height::text),
                             ('run_hours', (c.kodllin_stored->>'run_hours'), c.run_hours::text)) f(field, kv, nv)
  where c.kodllin_id is not null and c.status = 'completed' and f.kv is not null and f.nv is not null and abs(f.kv::numeric - f.nv::numeric) > 0.02`);
await sql(`insert into import_mismatches(run_id, entity, kodllin_id, label, field, note)
  select ${run}, 'cycle', c.kodllin_id, c.kodllin_job_no || ' ' || b.batch_no, 'cell heights', 'no per-cell heights anywhere in Kodllin for this cycle — Kodllin figures kept'
  from cycles c join batches b on b.id = c.batch_id where c.kodllin_id is not null and c.status = 'completed' and not exists (select 1 from cycle_cell_heights h where h.cycle_id = c.id)`);

if (restored.length) await chunked('kept Kodllin figures', restored.map((k) => ({ k })), (D) => `insert into import_mismatches(run_id, entity, kodllin_id, label, field, note)
  select ${run}, 'cycle', c.kodllin_id, b.batch_no || ' C' || c.cycle_no, 'figures', 'per-cell heights rebuilt from Kodllin chocolate records did not reproduce Kodllin''s figures (something changed between cycles) — Kodllin figures kept'
  from jsonb_to_recordset(${D}) x(k int) join cycles c on c.kodllin_id = x.k join batches b on b.id = c.batch_id`);
const counts = (await sql(`select (select count(*) from purchases where kodllin_id is not null) purchases, (select count(*) from seeds where kodllin_id is not null) seeds,
  (select count(*) from blocks where kodllin_id is not null) blocks, (select count(*) from blocks where block_no ~ '-2$') renamed_dupes, (select count(*) from chocolates where kodllin_id is not null) chocolates,
  (select count(*) from batches where kodllin_id is not null) batches, (select count(*) from batch_cells bc join batches b on b.id = bc.batch_id where b.kodllin_id is not null) cells,
  (select count(*) from cycles where kodllin_id is not null) cycles, (select count(*) from cycles where kodllin_id is not null and status = 'completed') cycles_completed,
  (select count(*) from cycle_cell_heights h join cycles c on c.id = h.cycle_id where c.kodllin_id is not null) cell_heights,
  (select count(*) from readings where kodllin_id is not null) readings, (select count(*) from checklist_runs where kodllin_id is not null) checklists,
  (select count(*) from piece_events where kodllin_ref is not null) history_events,
  (select count(*) from utility_readings where kodllin_id is not null) utility_readings,
  (select count(*) from import_mismatches where run_id = ${run} and field = 'not imported') skipped_parallel,
  (select count(*) from import_mismatches where run_id = ${run} and field in ('avg_growth_rate','mkb_pct','net_height','run_hours')) metric_diffs,
  (select count(*) from import_mismatches where run_id = ${run} and field = 'cell heights') cycles_without_heights`))[0];
const expected = { purchases: K.purchases.length, seeds: K.seeds.length, blocks: K.blocks.length, chocolates: K.chocolates.length, batches_in_kodllin: K.batches.length, growing_jobs: growing.length,
  readings: K.readings.length, checklists: K.checklists.length, duplicate_blocks: dupes };
await sql(`update import_runs set finished_at = now(), summary = ${lit({ counts, expected })} where id = ${run}`);
console.log('\nIMPORTED', counts, '\nKODLLIN', expected);
