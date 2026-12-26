// "Sandbox reset" (docs/sandbox.md): empty the SANDBOX database, build it again from supabase/migrations, then seed the
// dummy accounts and data. It DROPS everything, so scripts/sandbox/guard.mjs allows only the one sandbox database.
//   SANDBOX_DATABASE_URL       sandbox Neon, pooling off (never NEON_DATABASE_URL: this script does not read it)
//   SANDBOX_DEVICE_PASSWORD    password of the two device logins `floor` and `office`
//   SANDBOX_SUPABASE_SERVICE_ROLE_KEY  staging project's service key (creates / updates those two logins)
//   PHOTOS_S3_ACCESS_KEY_ID / PHOTOS_S3_SECRET_ACCESS_KEY  sandbox bucket token (optional: dummy pictures)
//   --local-test   a throwaway Postgres on this machine: no logins, no pictures
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, checkDbUrl } from './sandbox/guard.mjs';
import { deviceLogins } from './sandbox/logins.mjs';
import { uploadPhotos } from './sandbox/photos.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const localTest = process.argv.includes('--local-test');
const url = process.env.SANDBOX_DATABASE_URL;
let parsed;
try { parsed = checkDbUrl(url, { localTest }); } catch (e) { console.error(e.message); process.exit(2); }
const local = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
if (!localTest) for (const k of ['SANDBOX_DEVICE_PASSWORD', 'SANDBOX_SUPABASE_SERVICE_ROLE_KEY']) {
  if (!process.env[k]) { console.error(`STOP: ${k} is not set. Nothing was changed.`); process.exit(2); }
}

const { default: pg } = await import('pg');
const db = new pg.Client({ connectionString: url, ssl: local ? false : { rejectUnauthorized: true }, statement_timeout: 120_000 });
const read = (f) => fs.readFileSync(path.join(here, f), 'utf8');
const t0 = Date.now();
const step = (m) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s  ${m}`);

try {
  await db.connect();
  // second lock, after the host name: a database with tables but no sandbox mark is somebody's data
  const { rows: [has] } = await db.query(`select to_regclass('public._sandbox_marker') is not null as mark,
    (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'p')) as tables`);
  if (!has.mark && has.tables > 0) throw new Error(`STOP: this database has ${has.tables} tables and no sandbox mark. Nothing was changed.`);
  // the two logins first: if the sign-in service refuses, the old sandbox stays as it is
  const logins = localTest ? { floor: '00000000-0000-4000-8000-000000000f10', office: '00000000-0000-4000-8000-000000000ff1' }
    : await deviceLogins(process.env.SANDBOX_SUPABASE_SERVICE_ROLE_KEY, process.env.SANDBOX_DEVICE_PASSWORD);
  step(localTest ? 'local test: no device logins' : 'device logins floor and office are ready');

  // the mark goes in first, so a reset that stops half way can simply be run again
  await db.query(`create table if not exists public._sandbox_marker (made_at timestamptz not null default now()); alter table public._sandbox_marker enable row level security`);
  await db.query(read('sandbox/wipe.sql'));
  await db.query(`create table public._sandbox_marker (made_at timestamptz not null default now()); alter table public._sandbox_marker enable row level security;
    insert into public._sandbox_marker default values; grant usage on schema public to public`);
  await db.query(read('sandbox/shim.sql'));
  // the mark is ours, not the app's: the app's roles never see it
  await db.query('revoke all on public._sandbox_marker from anon, authenticated, service_role; set search_path = public, extensions');

  const dir = path.join(here, '..', 'supabase', 'migrations');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  await db.query('create table public._migrations (name text primary key, applied_at timestamptz default now()); alter table public._migrations enable row level security');
  let defaults = true;
  for (const f of files) {
    // up to the move to Neon (13-12-2026, around 0112) new tables were open by default, as on Supabase; since then every
    // grant is written in the migration. The sandbox gets the same rights as the live database this way.
    if (defaults && Number(f.slice(0, 4)) > 112) {
      await db.query(`alter default privileges in schema public revoke all on tables from anon, authenticated, service_role;
        alter default privileges in schema public revoke all on sequences from anon, authenticated, service_role;
        alter default privileges in schema public revoke all on functions from anon, authenticated, service_role`);
      defaults = false;
    }
    try {
      // one query text = one transaction, as scripts/db_apply.mjs does
      await db.query(`${fs.readFileSync(path.join(dir, f), 'utf8')}\n;insert into public._migrations(name) values ('${f}');`);
    } catch (e) { throw new Error(`migration ${f} failed: ${e.message}`); }
    await db.query('reset app.importing; set search_path = public, extensions');
  }
  step(`${files.length} migrations applied`);

  await db.query(`select set_config('sandbox.floor_user', $1, false), set_config('sandbox.office_user', $2, false)`, [logins.floor, logins.office]);
  await db.query(read('sandbox/seed.sql'));
  step('dummy accounts and data are in');

  if (!localTest) step(await uploadPhotos(db));
  await db.query("notify pgrst, 'reload schema'");
  step(`DONE. ${config.appUrl} — sign in as floor or office, PIN 1111`);
} catch (e) {
  console.error(e.message.startsWith('STOP') ? e.message : `FAILED: ${e.message}${e.where ? `\n  at ${e.where.split('\n')[0]}` : ''}`);
  process.exitCode = 1;
} finally {
  await db.end().catch(() => {});
}
