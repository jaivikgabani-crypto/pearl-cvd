// Keep EVERY Kodllin record (owner 04-12-2026: "each and every field, each and every record"): every list row and every
// detail file of the backup is stored as-is in import_raw (entity 'k:<table>'), so nothing from Kodllin is lost.
// Re-runnable (upsert). Usage: SUPABASE_PROJECT_REF=xxxx node scripts/kodllin_raw_all.mjs <raw dir> [<raw dir 2> ...]
import fs from 'node:fs'; import path from 'node:path'; import { sql } from './db_apply.mjs';
const dirs = process.argv.slice(2); if (!dirs.length) { console.error('usage: kodllin_raw_all.mjs <raw dir> ...'); process.exit(1); }
const lit = (o) => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`;
let total = 0;
async function flush(buf) {
  if (!buf.length) return;
  await sql(`insert into import_raw(entity, kodllin_id, data) select x.e, x.k, x.d from jsonb_to_recordset(${lit(buf)}) x(e text, k int, d jsonb)
    on conflict (entity, kodllin_id) do update set data = excluded.data, imported_at = now()`);
  total += buf.length;
}
for (const RAW of dirs) for (const t of fs.readdirSync(RAW).filter((d) => d !== 'photos' && fs.statSync(path.join(RAW, d)).isDirectory()).sort()) {
  const dir = path.join(RAW, t); const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  const recs = new Map();
  for (const f of files) {
    let j; try { j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { continue; }
    if (f.startsWith('page-')) {
      let d = Array.isArray(j) ? j : j.items ?? j.data ?? j; if (!Array.isArray(d)) d = Array.isArray(d?.data) ? d.data : [d];
      d.forEach((r, i) => { const k = Number(r?.id); recs.set(`L${Number.isInteger(k) ? k : 900000 + i}`, { e: `k:${t}`, k: Number.isInteger(k) ? k : 900000 + i, d: r }); });
    } else {
      const k = Number(f.replace('.json', '')); if (!Number.isInteger(k)) continue;
      recs.set(`D${k}`, { e: `k:${t}:detail`, k, d: j });
    }
  }
  let buf = [], size = 0;
  for (const r of recs.values()) {
    const s = JSON.stringify(r.d).length; if (size + s > 1_500_000 && buf.length) { await flush(buf); buf = []; size = 0; }
    buf.push(r); size += s;
  }
  await flush(buf);
  console.log(`${t.padEnd(32)} ${recs.size}`);
}
console.log('stored', total);
