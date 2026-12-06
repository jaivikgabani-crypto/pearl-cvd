// Full replay from a clean local DB, in sheet order. Snapshots after each phase (resume with START=<phase>).
//   node test-data/replay/run.mjs            → everything
//   START=pe28 node test-data/replay/run.mjs → restore the snapshot taken before pe28 and go on from there
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { DB, results } from './lib.mjs';
import * as E from './engine.mjs';
import * as pe17 from './pe17.mjs';
import * as pe02 from './pe02.mjs';
import * as pe28 from './pe28.mjs';
import { extras } from './extras.mjs';

const ADMIN = DB.replace('postgres:postgres@', 'supabase_admin:postgres@');   // local superuser, for snapshot restores only
const SNAP = '/tmp/replay-snap'; fs.mkdirSync(SNAP, { recursive: true });
const OUT = 'test-data/replay/out'; fs.mkdirSync(OUT, { recursive: true });
const psql = (f) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-q', '-f', f], { stdio: 'inherit' });
const save = (name, extra) => { execFileSync('pg_dump', [DB, '-Fc', '--data-only', '-n', 'public', '-f', `${SNAP}/${name}.dump`], { stdio: 'ignore' }); fs.writeFileSync(`${SNAP}/${name}.json`, JSON.stringify(extra)); };
const TRUNC = `do $$ begin execute (select 'truncate ' || string_agg(format('%I.%I', schemaname, tablename), ', ') || ' cascade' from pg_tables where schemaname = 'public'); end $$;`;
const load = (name) => { execFileSync('psql', [ADMIN, '-v', 'ON_ERROR_STOP=1', '-q', '-c', TRUNC]); execFileSync('pg_restore', ['-d', ADMIN, '--data-only', '--disable-triggers', '-n', 'public', `${SNAP}/${name}.dump`], { stdio: 'inherit' }); return JSON.parse(fs.readFileSync(`${SNAP}/${name}.json`, 'utf8')); };
const order = ['pe17a', 'pe02', 'pe28', 'pe02c7', 'pe17b', 'extras'];
const start = process.env.START ?? 'pe17a', stop = process.env.STOP;
let st = {}; const phones = [];
const report = {};
try {
  if (start === 'pe17a') psql('test-data/replay/reset.sql'); else if (process.env.RESUME) st = JSON.parse(fs.readFileSync(`${SNAP}/${start}.json`, 'utf8'));   // keep the DB as it is (resume mid-phase)
  else st = load(start);
  for (const ph of order.slice(order.indexOf(start))) {
    console.log('── phase', ph, new Date().toISOString());
    if (ph !== start) save(ph, st);
    if (ph === 'pe17a') { const P = await pe17.phase1(); phones.push(P); await P.browser.close(); st.jun = pe17.ctx.jun; }
    if (ph === 'pe02') { report.pe02 = await pe02.part1(st.jun, process.env.FROM); st.sep = pe02.ctx.sep; await pe02.ctx.P.browser.close(); }
    if (ph === 'pe28') { report.pe28 = await pe28.run(st.sep); await pe28.ctx.P.browser.close(); }
    if (ph === 'pe02c7') { const P = await E.floorPhone('PE02 phone C7', E.at('09-11-26', '06:00 PM')); pe02.ctx.P = P; report.pe02c7 = await pe02.part2(); await P.browser.close(); }
    if (ph === 'pe17b') { const P = await E.floorPhone('PE17 phone 2', E.at('10-06-26', '06:00 PM')); pe17.ctx.P = P; report.pe17 = await pe17.phase2(P); await P.browser.close(); }
    if (ph === 'extras') report.extras = await extras();
    if (ph === stop) break;
  }
  save('end', st);
} catch (e) { console.log('ERROR', e.message.split('\n').slice(0, 5).join(' | ')); }
fs.writeFileSync(`${OUT}/replay-${start}.json`, JSON.stringify({ results, stats: E.stats, report }, null, 1));
console.log(JSON.stringify(E.stats.syncErrors), 'readings', E.stats.readings, 'notes', E.stats.notes.filter((n) => !n.startsWith('unknown signer')).length);
process.exit(0);
