// Load a snapshot of Kodllin seeds, blocks and molies (from the 01-12-2026 backup) so batches can be loaded with real numbers.
// Status: Active → available, Scrap → scrapped (molies: Available → available, In Process → in_use).
// This is a SNAPSHOT for Phase 2 testing/pilot. The full history import (Phase 6) upserts the same rows by kodllin_id.
// Usage: SUPABASE_PROJECT_REF=xxxx node scripts/import_pieces_snapshot.mjs <kodllin-backup/raw>
import fs from 'node:fs'; import path from 'node:path'; import { sql } from './db_apply.mjs';

const RAW = process.argv[2] || '../kodllin-backup/raw';
function rows(name) {
  const dir = path.join(RAW, name); const out = []; const seen = new Set();
  for (const f of fs.readdirSync(dir).filter((f) => f.startsWith('page-')).sort()) {
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    let d = j.items ?? j.data ?? j; if (!Array.isArray(d)) d = d.data ?? [];
    for (const r of d) if (!seen.has(r.id)) { seen.add(r.id); out.push(r); }
  }
  return out;
}
const st = (r) => (r.status && typeof r.status === 'object' ? r.status.status : r.status);
const n = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const q = (s) => `'${JSON.stringify(s).replace(/'/g, "''")}'::jsonb`;

async function load(table, data, select) {
  for (let i = 0; i < data.length; i += 1500) {
    const chunk = data.slice(i, i + 1500);
    await sql(`${select.replace('$DATA', q(chunk))}`);
  }
  console.log(table, data.length);
}

const seeds = rows('seeds').map((r) => ({ k: r.id, no: r.seed_no, bc: r.barcode_no, lot: r.lot_no, size: r.size_id, color: r.seed_color, stress: r.seed_stress,
  w: n(r.cr_weight ?? r.weight), l: n(r.length), wd: n(r.width), h: n(r.height), g: r.grow_count ?? 0, s: st(r) === 'Scrap' ? 'scrapped' : 'available' }));
await load('seeds', seeds, `insert into seeds(seed_no, barcode, lot_no, site_id, size_band_id, color_id, stress_id, weight, length, width, height, grow_count, status, kodllin_id)
  select x.no, x.bc, x.lot, (select id from sites where code='MASMA'), (select id from size_bands where kodllin_id = x.size),
         (select id from colors where kodllin_id = x.color), (select id from stress_types where kodllin_id = x.stress),
         x.w, x.l, x.wd, x.h, coalesce(x.g,0), x.s, x.k
  from jsonb_to_recordset($DATA) as x(k int, no text, bc text, lot text, size int, color int, stress int, w numeric, l numeric, wd numeric, h numeric, g int, s text)
  on conflict (seed_no) do nothing`);

const blocks = rows('block').map((r) => ({ k: r.id, no: r.block_no, bc: r.barcode_no, size: r.size_id, color: r.block_color, stress: r.block_stress,
  w: n(r.cr_weight ?? r.weight), l: n(r.length), wd: n(r.width), h: n(r.height), g: r.grow_count ?? 0, sep: r.seed_separate === 1 || r.seed_separate === '1',
  s: st(r) === 'Scrap' ? 'scrapped' : 'available', parent: r.parent_block_id, seed: r.seed_id }));
await load('blocks', blocks, `insert into blocks(block_no, barcode, site_id, size_band_id, color_id, stress_id, weight, length, width, height, grow_count, seed_separated, status, kodllin_id)
  select x.no, x.bc, (select id from sites where code='MASMA'), (select id from size_bands where kodllin_id = x.size),
         (select id from colors where kodllin_id = x.color), (select id from stress_types where kodllin_id = x.stress),
         x.w, x.l, x.wd, x.h, coalesce(x.g,0), coalesce(x.sep,false), x.s, x.k
  from jsonb_to_recordset($DATA) as x(k int, no text, bc text, size int, color int, stress int, w numeric, l numeric, wd numeric, h numeric, g int, sep boolean, s text)
  on conflict (block_no) do nothing`);
// parent and seed links (after all rows exist)
await load('block links', blocks.filter((b) => b.parent || b.seed), `update blocks b set
    parent_block_id = (select id from blocks p where p.kodllin_id = x.parent),
    seed_id = (select id from seeds s where s.kodllin_id = x.seed)
  from jsonb_to_recordset($DATA) as x(k int, parent int, seed int) where b.kodllin_id = x.k`);

const molies = rows('moly').map((r) => ({ k: r.id, no: r.moly_no, t: r.type_id, s: st(r) === 'In Process' ? 'in_use' : 'available' }));
await load('molies', molies, `insert into molies(moly_no, moly_type_id, site_id, status, kodllin_id)
  select x.no, (select id from moly_types where kodllin_id = x.t), (select id from sites where code='MASMA'), x.s, x.k
  from jsonb_to_recordset($DATA) as x(k int, no text, t int, s text) on conflict (moly_no) do nothing`);

console.log(await sql(`select (select count(*) from seeds) seeds, (select count(*) from seeds where status='available') seeds_avail,
  (select count(*) from blocks) blocks, (select count(*) from blocks where status='available') blocks_avail,
  (select count(*) from blocks where parent_block_id is not null) child_plates, (select count(*) from blocks where seed_id is not null) with_seed,
  (select count(*) from molies) molies, (select count(*) from molies where status='available') molies_avail,
  (select count(*) from seeds where size_band_id is null) seeds_no_size`));
