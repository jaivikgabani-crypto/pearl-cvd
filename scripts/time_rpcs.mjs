// Times the start-up data calls as a signed-in phone would make them (read only). Removes its test login afterwards.
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { sql } from './db_apply.mjs';
const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stamp = Date.now(); const email = `time-${stamp}@test.pearl.local`; const password = `T${stamp}x!`;
let userId;
try {
  const { data: u } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); userId = u.user.id;
  await sql(`insert into devices(auth_user_id, site_id, label) select '${userId}', id, 'TIME phone' from sites where code='MASMA'`);
  const c = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  let t = Date.now(); await c.auth.signInWithPassword({ email, password }); console.log('sign in', Date.now() - t, 'ms');
  for (const [fn, args] of [['device_bootstrap', { p_app_version: 'x' }], ['floor_snapshot', {}], ['floor_pieces', {}], ['laser_snapshot', {}], ['utility_snapshot', {}], ['stock_summary', {}]]) {
    for (let i = 0; i < 2; i++) { t = Date.now(); const { data, error } = await c.rpc(fn, args); console.log(fn.padEnd(18), String(Date.now() - t).padStart(5), 'ms', error ? error.message : `${(JSON.stringify(data).length / 1024).toFixed(0)} kB`); }
  }
} finally { if (userId) { await sql(`delete from devices where auth_user_id='${userId}'`); await admin.auth.admin.deleteUser(userId); } }
