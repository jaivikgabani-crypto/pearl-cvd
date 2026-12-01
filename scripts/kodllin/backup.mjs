#!/usr/bin/env node
// Kodllin rescue backup (Phase 0). Read-only: sends GET requests only (plus POSTs you enable yourself).
// Node 18+ and no dependencies. Usage:
//   node backup.mjs discover kodllin.har   -> writes endpoints.json from a browser HAR recording
//   node backup.mjs run                    -> downloads every enabled endpoint + all photos into raw/
//   node backup.mjs photos                 -> (re)scan raw/ and download missing photos only
//   node backup.mjs summary                -> print counts from what is already downloaded
// The token is read from env KODLLIN_TOKEN or asked at runtime. It is never written to disk.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const RAW = process.env.BACKUP_RAW ? path.resolve(process.env.BACKUP_RAW) : path.join(ROOT, 'raw');
const CONFIG = path.join(ROOT, 'endpoints.json');
const PAGE_PARAMS = new Set(['page', 'per_page', 'perpage', 'limit', 'offset', 'length', 'start', 'pagesize', 'page_size', '_', 'draw']);
const IMG_RE = /(?:https?:\/\/[^\s"'<>\\]+?|[A-Za-z0-9_\-.\/%]+)\.(?:jpe?g|png|webp|gif|heic|bmp)(?:\?[^\s"'<>\\]*)?/gi;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toLocaleTimeString('en-IN'), ...a);
const writeJson = (f, d) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(d, null, 2)); };
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const safeName = (s) => s.replace(/[^A-Za-z0-9_.\-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 120) || 'root';

// ---------------------------------------------------------------- discover
function normalizePath(p) {
  return p.split('/').map((seg) => (/^\d+$/.test(seg) ? '{id}' : seg)).join('/');
}

function discover(harFile) {
  if (!harFile || !fs.existsSync(harFile)) die(`HAR file not found: ${harFile}`);
  const har = readJson(harFile);
  const entries = har?.log?.entries || [];
  const eps = new Map();
  const photoDirs = new Set();
  let origin = null;

  for (const e of entries) {
    let u;
    try { u = new URL(e.request.url); } catch { continue; }
    const mime = e.response?.content?.mimeType || '';
    if (mime.startsWith('image/') || /\.(jpe?g|png|webp|gif)$/i.test(u.pathname)) {
      photoDirs.add(u.origin + u.pathname.replace(/[^/]+$/, ''));
      continue;
    }
    const i = u.pathname.indexOf('/apis/api/');
    if (i < 0) continue;
    origin = origin || u.origin;
    const method = e.request.method.toUpperCase();
    if (method !== 'GET' && method !== 'POST') continue;
    const p = normalizePath(u.pathname);
    const query = {};
    for (const [k, v] of u.searchParams) if (!PAGE_PARAMS.has(k.toLowerCase())) query[k] = v;
    const key = `${method} ${p} ${JSON.stringify(Object.keys(query).sort().map((k) => [k, query[k]]))}`;
    if (eps.has(key)) continue;
    const rel = p.slice(p.indexOf('/apis/api/') + '/apis/api/'.length);
    const isDetail = p.includes('{id}');
    const looksReadOnly = /(list|index|get|search|report|datatable|history|histories|stock|available|view|show|detail|filter)/i.test(rel);
    eps.set(key, {
      name: safeName(method === 'POST' ? `POST_${rel}` : rel) + (Object.keys(query).length ? '__' + safeName(Object.values(query).join('_')) : ''),
      method,
      path: p,
      query,
      ...(method === 'POST' ? { body: tryParse(e.request.postData?.text) } : {}),
      type: isDetail ? 'detail' : 'list',
      ...(isDetail ? { idsFrom: null, idField: 'id' } : {}),
      // GET is safe by definition. POST is OFF until a person checks it only reads data.
      enabled: method === 'GET' ? true : false,
      ...(method === 'POST' ? { note: looksReadOnly ? 'POST that looks like a list/report: check, then enable' : 'POST: may change data, keep disabled unless sure' } : {}),
    });
  }

  // Guess which list provides the ids for each detail endpoint (longest shared path prefix).
  const all = [...eps.values()];
  const lists = all.filter((x) => x.type === 'list' && x.method === 'GET');
  for (const d of all.filter((x) => x.type === 'detail')) {
    const prefix = d.path.split('{id}')[0].replace(/\/$/, '');
    let best = null, bestLen = -1;
    for (const l of lists) {
      const common = commonPrefix(l.path, prefix);
      if (common > bestLen) { best = l; bestLen = common; }
    }
    d.idsFrom = best ? best.name : null;
    d.note = 'Check idsFrom = the list endpoint whose rows have these ids';
  }

  const config = {
    origin: origin || 'https://pearl.kodllin.com',
    perPage: 100,
    concurrency: 3,
    delayMs: 150,
    photoBases: [...photoDirs].sort(),
    expect: {
      _comment: 'Counts from KODLLIN_STUDY.md section 3. Put the endpoint name on the left once you know which one it is.',
    },
    endpoints: all.sort((a, b) => a.name.localeCompare(b.name)),
  };
  if (fs.existsSync(CONFIG)) fs.copyFileSync(CONFIG, CONFIG + '.bak');
  writeJson(CONFIG, config);
  log(`Found ${all.length} API endpoints (${lists.length} GET lists, ${all.filter((x) => x.type === 'detail').length} detail, ${all.filter((x) => x.method === 'POST').length} POST disabled) and ${photoDirs.size} photo folders.`);
  log(`Wrote ${CONFIG}. It holds NO token. Delete the .har file now: it contains your login token.`);
}

function commonPrefix(a, b) { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; }
function tryParse(t) { if (!t) return null; try { return JSON.parse(t); } catch { return t; } }

// ---------------------------------------------------------------- http
let TOKEN = null;
let CFG = null;

async function askToken() {
  if (process.env.KODLLIN_TOKEN) return process.env.KODLLIN_TOKEN.trim();
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  rl._writeToOutput = function (s) { if (s.includes('Paste')) process.stdout.write(s); else process.stdout.write('*'); };
  const t = await new Promise((r) => rl.question('Paste your Kodllin token (hidden) and press Enter: ', r));
  rl.close();
  process.stdout.write('\n');
  return t.trim().replace(/^Bearer\s+/i, '').replace(/^"|"$/g, '');
}

async function http(url, { method = 'GET', body = null, auth = true, binary = false } = {}) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const headers = { Accept: binary ? '*/*' : 'application/json' };
      // Send the token only to the Kodllin server itself.
      if (auth && new URL(url).origin === new URL(CFG.origin).origin) headers.Authorization = `Bearer ${TOKEN}`;
      if (body != null) headers['Content-Type'] = 'application/json';
      const res = await fetch(url, { method, headers, body: body != null ? JSON.stringify(body) : undefined });
      if (res.status === 401 || res.status === 419) {
        die(`Kodllin said 401 (token expired or wrong). Log in again, copy a fresh token, and re-run: finished files are kept and skipped.`);
      }
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) return { ok: false, status: res.status };
      if (binary) return { ok: true, status: res.status, buf: Buffer.from(await res.arrayBuffer()), type: res.headers.get('content-type') || '' };
      const text = await res.text();
      try { return { ok: true, status: res.status, json: JSON.parse(text) }; }
      catch { return { ok: false, status: res.status, error: 'not JSON (maybe a login page: token problem?)' }; }
    } catch (err) {
      if (attempt === 4) return { ok: false, status: 0, error: String(err.message || err) };
      await sleep(1000 * 2 ** attempt);
    }
  }
}

function buildUrl(p, query = {}, extra = {}) {
  const u = new URL(p, CFG.origin);
  for (const [k, v] of Object.entries({ ...query, ...extra })) u.searchParams.set(k, v);
  return u.toString();
}

// Find the rows array and pagination info in common Laravel / custom shapes.
function extractPage(json) {
  const meta = {};
  const pickMeta = (o) => {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return;
    for (const k of ['current_page', 'last_page', 'total', 'per_page', 'next_page_url', 'lastPage', 'totalRecords', 'recordsTotal', 'count'])
      if (o[k] !== undefined && meta[k] === undefined) meta[k] = o[k];
  };
  let rows = null;
  const visit = (o, depth) => {
    if (rows || depth > 3 || !o || typeof o !== 'object') return;
    if (Array.isArray(o)) { rows = o; return; }
    pickMeta(o); pickMeta(o.meta); pickMeta(o.pagination);
    for (const k of ['data', 'items', 'rows', 'records', 'result', 'results', 'list']) if (o[k] !== undefined) { visit(o[k], depth + 1); if (rows) return; }
    for (const v of Object.values(o)) if (Array.isArray(v) && v.length && typeof v[0] === 'object') { rows = v; return; }
  };
  visit(json, 0);
  const last = Number(meta.last_page ?? meta.lastPage) ||
    (meta.total && meta.per_page ? Math.ceil(meta.total / meta.per_page) : 0);
  const total = Number(meta.total ?? meta.totalRecords ?? meta.recordsTotal ?? 0) || null;
  return { rows: rows || [], lastPage: last || null, total, hasNext: meta.next_page_url !== undefined ? !!meta.next_page_url : null };
}

// ---------------------------------------------------------------- run
async function runList(ep) {
  const dir = path.join(RAW, ep.name);
  fs.mkdirSync(dir, { recursive: true });
  const ids = [];
  let page = 1, lastPage = null, total = null, rowsSeen = 0, prevFirst = null;
  while (page <= 5000) {
    const f = path.join(dir, `page-${String(page).padStart(4, '0')}.json`);
    let json;
    if (fs.existsSync(f)) json = readJson(f);
    else {
      const url = buildUrl(ep.path, ep.query, { page, per_page: CFG.perPage, limit: CFG.perPage });
      const r = await http(url, { method: ep.method, body: ep.method === 'POST' ? withPage(ep.body, page) : null });
      if (!r.ok) { log(`  ! ${ep.name} page ${page}: ${r.status} ${r.error || ''}`); break; }
      json = r.json;
      writeJson(f, json);
      await sleep(CFG.delayMs);
    }
    const pg = extractPage(json);
    lastPage = pg.lastPage ?? lastPage; total = pg.total ?? total;
    const first = pg.rows[0] ? JSON.stringify(pg.rows[0]).slice(0, 300) : null;
    if (!pg.rows.length || (page > 1 && first === prevFirst)) { if (page > 1 && first === prevFirst) fs.rmSync(f); break; }
    prevFirst = first;
    rowsSeen += pg.rows.length;
    for (const row of pg.rows) ids.push(row);
    if (lastPage && page >= lastPage) break;
    if (pg.hasNext === false) break;
    page++;
  }
  log(`  ${ep.name}: ${rowsSeen} rows${total ? ` (server says ${total})` : ''}, ${page} page(s)`);
  return { rows: rowsSeen, total, pages: page, items: ids };
}

function withPage(body, page) {
  if (!body || typeof body !== 'object') return body;
  return { ...body, page, per_page: CFG.perPage, limit: CFG.perPage };
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}

async function runDetail(ep, listResults) {
  const src = listResults[ep.idsFrom];
  if (!src) { log(`  - ${ep.name}: skipped, idsFrom "${ep.idsFrom}" not downloaded`); return { rows: 0 }; }
  const dir = path.join(RAW, ep.name);
  fs.mkdirSync(dir, { recursive: true });
  const ids = [...new Set(src.items.map((r) => r?.[ep.idField || 'id']).filter((v) => v != null))];
  let ok = 0, fail = 0;
  await pool(ids, CFG.concurrency, async (id) => {
    const f = path.join(dir, `${safeName(String(id))}.json`);
    if (fs.existsSync(f)) { ok++; return; }
    const sub = (v) => typeof v === 'string' ? v.replace('{id}', String(id)) : v;
    const fill = (o) => o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, sub(v)])) : o;
    const r = await http(buildUrl(ep.path.replace('{id}', encodeURIComponent(id)), fill(ep.query)),
      { method: ep.method || 'GET', body: ep.method === 'POST' ? fill(ep.body) : null });
    if (r.ok) { writeJson(f, r.json); ok++; } else { fail++; fs.appendFileSync(path.join(dir, '_failed.txt'), `${id}\t${r.status}\t${r.error || ''}\n`); }
    await sleep(CFG.delayMs);
  });
  log(`  ${ep.name}: ${ok}/${ids.length} records${fail ? `, ${fail} failed (see _failed.txt)` : ''}`);
  return { rows: ok, total: ids.length, failed: fail };
}

function* walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) { if (d.name !== 'photos') yield* walk(p); }
    else if (d.name.endsWith('.json')) yield p;
  }
}

// Each photo folder seen in the HAR plus its parent folders, deepest first:
// .../storage/uploads/seed/ -> .../storage/uploads/ -> .../storage/ -> origin/
function photoBaseLadder() {
  const out = [];
  for (const b of CFG.photoBases || []) {
    const u = new URL(b.endsWith('/') ? b : b + '/');
    const segs = u.pathname.split('/').filter(Boolean);
    for (let i = segs.length; i >= 0; i--) out.push(u.origin + '/' + segs.slice(0, i).join('/') + (i ? '/' : ''));
  }
  return [...new Set(out)];
}

async function runPhotos() {
  const found = new Set();
  for (const f of walk(RAW)) {
    const text = fs.readFileSync(f, 'utf8').replace(/\\\//g, '/').replace(/\\\\\//g, '/');
    for (const m of text.matchAll(IMG_RE)) {
      const s = m[0];
      if (s.length < 5 || /^\.+$/.test(s)) continue;
      found.add(s);
    }
  }
  const manifestFile = path.join(RAW, 'photos', 'manifest.json');
  const manifest = fs.existsSync(manifestFile) ? readJson(manifestFile) : {};
  const todo = [...found].filter((s) => !manifest[s] || manifest[s].status !== 'ok');
  log(`Photos: ${found.size} references found, ${found.size - todo.length} already saved, ${todo.length} to download.`);
  let done = 0;
  await pool(todo, CFG.concurrency, async (ref) => {
    const candidates = ref.startsWith('http')
      ? [ref]
      : [...photoBaseLadder().map((b) => new URL(ref.replace(/^\/+/, ''), b).toString()),
         new URL(ref, CFG.origin).toString()];
    let saved = null;
    for (const url of [...new Set(candidates)]) {
      const r = await http(url, { binary: true });
      if (r.ok && r.buf.length > 100 && !r.type.includes('html')) {
        const u = new URL(url);
        const file = path.join(RAW, 'photos', safeName(u.host), ...u.pathname.split('/').filter(Boolean).map(safeName));
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, r.buf);
        saved = { status: 'ok', url, file: path.relative(RAW, file), bytes: r.buf.length, sha256: crypto.createHash('sha256').update(r.buf).digest('hex') };
        break;
      }
    }
    manifest[ref] = saved || { status: 'missing', tried: candidates };
    if (++done % 200 === 0) { writeJson(manifestFile, manifest); log(`  photos ${done}/${todo.length}`); }
    await sleep(CFG.delayMs / 2);
  });
  writeJson(manifestFile, manifest);
  const vals = Object.values(manifest);
  const okN = vals.filter((v) => v.status === 'ok').length;
  log(`Photos saved: ${okN}, missing: ${vals.length - okN}. Details in raw/photos/manifest.json`);
  if (vals.length - okN > 0 && !(CFG.photoBases || []).length) log('  Tip: no photoBases in endpoints.json. Open a few photos in Kodllin while recording the HAR so their folder is found.');
  return { ok: okN, missing: vals.length - okN };
}

function loadConfig() {
  if (!fs.existsSync(CONFIG)) die('endpoints.json not found. Run: node backup.mjs discover kodllin.har');
  CFG = readJson(CONFIG);
}

async function run({ photosOnly = false } = {}) {
  loadConfig();
  TOKEN = await askToken();
  if (!TOKEN) die('No token given.');
  fs.mkdirSync(RAW, { recursive: true });
  const summary = { started: new Date().toISOString(), origin: CFG.origin, endpoints: {} };
  if (!photosOnly) {
    const listResults = {};
    const eps = CFG.endpoints.filter((e) => e.enabled);
    log(`Downloading ${eps.length} endpoints from ${CFG.origin} (read-only)...`);
    for (const ep of eps.filter((e) => e.type !== 'detail')) {
      const r = await runList(ep);
      listResults[ep.name] = r;
      summary.endpoints[ep.name] = { rows: r.rows, serverTotal: r.total, pages: r.pages };
    }
    for (const ep of eps.filter((e) => e.type === 'detail')) {
      const r = await runDetail(ep, listResults);
      summary.endpoints[ep.name] = r;
    }
  }
  summary.photos = process.env.SKIP_PHOTOS ? { ok: 0, missing: 0, skipped: true } : await runPhotos();
  summary.finished = new Date().toISOString();
  writeJson(path.join(RAW, '_summary.json'), summary);
  printSummary(summary);
}

function printSummary(summary) {
  console.log('\n================ SUMMARY ================');
  const exp = CFG.expect || {};
  for (const [name, r] of Object.entries(summary.endpoints || {})) {
    const e = exp[name];
    const flag = e ? (r.rows >= e ? 'OK  ' : 'LOW ') : '    ';
    const server = r.serverTotal && r.serverTotal !== r.rows ? `  (server total ${r.serverTotal}!)` : '';
    console.log(`${flag}${String(r.rows).padStart(7)}  ${name}${e ? `  expected ~${e}` : ''}${server}`);
  }
  if (summary.photos) console.log(`\nPhotos: ${summary.photos.ok} saved, ${summary.photos.missing} missing`);
  console.log('\nFolder to back up (2 copies): ' + RAW);
}

function summaryOnly() {
  loadConfig();
  const f = path.join(RAW, '_summary.json');
  if (!fs.existsSync(f)) die('No raw/_summary.json yet. Run the backup first.');
  printSummary(readJson(f));
}

function die(msg) { console.error('\nSTOP: ' + msg); process.exit(1); }

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'discover') discover(arg);
else if (cmd === 'run') await run();
else if (cmd === 'photos') await run({ photosOnly: true });
else if (cmd === 'summary') summaryOnly();
else console.log('Usage:\n  node backup.mjs discover kodllin.har\n  node backup.mjs run\n  node backup.mjs photos\n  node backup.mjs summary');
