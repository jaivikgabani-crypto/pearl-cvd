// Kodllin photos → Cloudflare R2 + linked to their seed / block / batch / grown piece / machine (owner 13-12-2026).
// Only the new database (Neon) gets the links: the live Vercel app cannot read R2. Re-runnable at every step.
//   node scripts/kodllin_photos.mjs map <kodllin raw dir> <out.json.gz>   → which photo belongs to which Kodllin record
//   node scripts/kodllin_photos.mjs upload <map.json.gz> <done.jsonl>     → Kodllin → R2 (original + ≤1600 px preview), resumable
//   node scripts/kodllin_photos.mjs sql <map.json.gz> [done.jsonl]         → SQL that adds the photo rows (run on Neon; skips unknown records)
// upload needs NODE_USE_ENV_PROXY=1 (Kodllin token + Cloudflare key injected by the proxy), CF_ACCOUNT, CF_EMAIL.
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import crypto from 'node:crypto';

const [cmd, a1, a2] = process.argv.slice(2);
const KODLLIN = 'https://pearl.kodllin.com/apis/storage/app/';
const BUCKET = 'pearl-photos', SITE = 'MASMA';
const readGz = (f) => JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString());
const isImg = (s) => typeof s === 'string' && /\.(jpe?g|png|webp)$/i.test(s) && !s.startsWith('/img/');
const ref = (s) => (s.includes('/') ? s.replace(/^\/+/, '').replace(/^public\//, '') : `seed_img/${s}`);   // 'x.jpg' → seed_img/x.jpg, 'batch/x.jpeg' stays
const key = (r) => `${SITE}/kodllin/${r}`;
const url = (r) => KODLLIN + (r.startsWith('batch/') ? `public/${r}` : r);
const ist = (t) => (t ? `${t.replace(' ', 'T').slice(0, 19)}+05:30` : null);
const parse = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return null; } };
function* files(dir) { if (!fs.existsSync(dir)) return; for (const f of fs.readdirSync(dir)) if (f.endsWith('.json')) yield JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); }
function* rows(dir) { for (const o of files(dir)) { const d = o?.data ?? o; for (const r of Array.isArray(d) ? d : [d]) if (r) yield r; } }

if (cmd === 'map') {
  const raw = a1, out = new Map();
  const add = (s, t, k, kind, at) => { if (!isImg(s) || k == null) return; const r = ref(s); const id = `${r}|${t}|${k}`; if (!out.has(id)) out.set(id, { r, t, k: Number(k), kind, at: ist(at) }); };
  for (const s of rows(path.join(raw, 'seeds'))) add(s.img_src, 'seed', s.id, 'piece', s.created_at);
  for (const b of rows(path.join(raw, 'block'))) add(b.img_src, 'block', b.id, 'piece', b.created_at);
  for (const t of rows(path.join(raw, 'seed-transactions'))) add(t.img_url, 'seed', t.seed_id, 'piece', t.created_at);
  for (const t of rows(path.join(raw, 'block-transactions'))) add(t.img_url, 'block', t.block_id, 'piece', t.created_at);
  for (const b of rows(path.join(raw, 'growing-batch-details'))) {
    add(b.photo, 'batch', b.id, 'plotting', b.created_at);
    for (const c of parse(b.seed_details) || []) add(c.image_src, String(c.type).toLowerCase() === 'block' ? 'block' : 'seed', c.id, 'piece', b.created_at);
  }
  for (const b of rows(path.join(raw, 'growing-batchs'))) add(b.photo, 'batch', b.id, 'plotting', b.created_at);
  for (const c of rows(path.join(raw, 'chocolate'))) add(c.img_src, 'chocolate', c.id, 'result', c.created_at);
  for (const m of rows(path.join(raw, 'get-machine-images')))
    for (const k of ['front', 'left_top', 'left_bottom', 'right_top', 'right_bottom', 'back_top']) add(m[`${k}_image`], 'machine', m.machine_id, k, m.created_at);
  const list = [...out.values()];
  fs.writeFileSync(a2, zlib.gzipSync(JSON.stringify(list)));
  const by = list.reduce((m, x) => ((m[`${x.t}:${x.kind}`] = (m[`${x.t}:${x.kind}`] || 0) + 1), m), {});
  console.log(`links ${list.length}, distinct photos ${new Set(list.map((x) => x.r)).size}`, by);
}

if (cmd === 'upload') {
  const sharp = (await import('sharp')).default;
  const { CF_ACCOUNT, CF_EMAIL } = process.env;
  const done = new Set(fs.existsSync(a2) ? fs.readFileSync(a2, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).r) : []);
  const todo = [...new Set(readGz(a1).map((x) => x.r))].filter((r) => !done.has(r));
  console.log(`to copy ${todo.length}, already done ${done.size}`);
  const put = async (k, body, type) => {
    for (let i = 0; i < 4; i++) {
      const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT}/r2/buckets/${BUCKET}/objects/${k.split('/').map(encodeURIComponent).join('/')}`,
        { method: 'PUT', headers: { 'X-Auth-Email': CF_EMAIL, 'X-Auth-Key': 'proxy-injected', 'Content-Type': type }, body }).catch((e) => ({ ok: false, status: String(e) }));
      if (res.ok) return; await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
      if (i === 3) throw new Error(`R2 ${res.status}`);
    }
  };
  let n = 0, bytes = 0; const t0 = Date.now();
  const worker = async () => {
    for (let r; (r = todo.shift()); ) {
      let line;
      try {
        let res; for (let i = 0; i < 3; i++) { res = await fetch(url(r), { headers: { Authorization: 'Bearer proxy-injected' } }).catch(() => null); if (res?.ok || res?.status === 404) break; await new Promise((x) => setTimeout(x, 3000)); }
        if (!res?.ok) line = { r, status: 'missing', http: res?.status ?? 'error' };
        else {
          const buf = Buffer.from(await res.arrayBuffer());
          const type = /\.png$/i.test(r) ? 'image/png' : /\.webp$/i.test(r) ? 'image/webp' : 'image/jpeg';
          const prev = await sharp(buf).rotate().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer().catch(() => buf);
          await put(key(r), buf, type); await put(`preview/${key(r)}`, prev, 'image/jpeg');
          bytes += buf.length; line = { r, status: 'ok', bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') };
        }
      } catch (e) { line = { r, status: 'failed', error: String(e?.message ?? e) }; }
      if (line.status !== 'failed') fs.appendFileSync(a2, JSON.stringify(line) + '\n'); else console.error('FAILED', r, line.error);
      if (++n % 100 === 0) console.log(`${new Date().toISOString().slice(11, 19)} ${n} done, ${(bytes / 1e9).toFixed(2)} GB, ${((bytes / 1e6) / ((Date.now() - t0) / 1000)).toFixed(2)} MB/s`);
    }
  };
  await Promise.all(Array.from({ length: Number(process.env.CONCURRENCY || 6) }, worker));
  console.log(`finished: ${n} this run, ${(bytes / 1e9).toFixed(2)} GB`);
}

if (cmd === 'sql') {
  const text = (f) => (f.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(f)) : fs.readFileSync(f)).toString();
  const ok = a2 && fs.existsSync(a2) ? new Set(text(a2).split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.status === 'ok').map((x) => x.r)) : null;
  const list = readGz(a1).filter((x) => !ok || ok.has(x.r));
  const ns = (s) => { const h = crypto.createHash('sha1').update(`pearl-kodllin-photo:${s}`).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${(8 + (parseInt(h[16], 16) & 3)).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`; };
  const data = list.map((x) => ({ id: ns(`${x.r}|${x.t}|${x.k}`), p: key(x.r), t: x.t, k: x.k, kind: x.kind, at: x.at }));
  const lit = `$j$${JSON.stringify(data)}$j$::jsonb`;
  process.stdout.write(`begin;
select set_config('app.importing', 'on', true);
with x as (select * from jsonb_to_recordset(${lit}) as x(id uuid, p text, t text, k int, kind text, at timestamptz)),
e as (
  select x.*, case x.t when 'seed' then (select id from seeds where kodllin_id = x.k) when 'block' then (select id from blocks where kodllin_id = x.k)
                       when 'batch' then (select id from batches where kodllin_id = x.k) when 'machine' then (select id from machines where kodllin_id = x.k)
                       when 'chocolate' then (select origin_cycle_id from chocolates where kodllin_id = x.k) end as eid,
         case x.t when 'chocolate' then 'cycle' else x.t end as etype
  from x),
ins as (
  insert into photos (id, site_id, storage_path, entity_type, entity_id, kind, taken_at)
  select id, (select id from sites where code = '${SITE}'), p, etype, eid, kind, coalesce(at, now()) from e where eid is not null
  on conflict (id) do nothing returning entity_type)
select (select count(*) from x) as links_in_file, (select count(*) from e where eid is null) as no_matching_record,
       (select count(*) from ins) as added, (select string_agg(t || ' ' || n, ', ') from (select entity_type t, count(*) n from ins group by 1) s) as added_by_type;
commit;
`);
}
