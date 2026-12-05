// Speed check (owner 05-12-2026 "the link takes a lot of time opening"):
//  · opening a screen on a slow network (8 s) still shows the saved copy within ~3 s
//  · moving between screens does not download the floor data again and again
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { sql } from './db_apply.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stamp = Date.now(); const email = `speed-${stamp}@test.pearl.local`; const password = `T${stamp}x!`;
import http from 'node:http';
let slow = 0;   // ms added to page loads (HTML) when > 0
const proxy = http.createServer((req, res) => {
  const go = () => { const up = http.request({ host: 'localhost', port: 3000, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); up.on('error', () => res.destroy()); req.pipe(up); };
  if (slow && (req.headers.accept ?? '').includes('text/html')) setTimeout(go, slow); else go();
}).listen(3001);
const APP = 'http://localhost:3001';
let userId, pass = 0, fail = 0; const check = (n, ok) => { console.log(ok ? 'PASS' : 'FAIL', n); ok ? pass++ : fail++; };
try {
  const { data: u } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); userId = u.user.id;
  await sql(`insert into devices(auth_user_id, site_id, label) select '${userId}', id, 'SPEED phone' from sites where code='MASMA';
    insert into people(name, role, home_site_id, pin_hash) select 'Sam Speed', 'supervisor', id, extensions.crypt('4444', extensions.gen_salt('bf', 6)) from sites where code='MASMA'`);
  const browser = await chromium.launch(); const ctx = await browser.newContext(devices['Pixel 7']); const page = await ctx.newPage();
  await page.goto(APP + '/setup'); await page.getByLabel('Device email').fill(email); await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in device' }).click(); await page.getByRole('button', { name: /Sam Speed/ }).click();
  await page.getByRole('textbox', { name: 'PIN', exact: true }).fill('4444'); await page.waitForTimeout(4000);
  await page.goto(APP + '/machines'); await page.waitForTimeout(3000);   // service worker ready, copy saved

  let snaps = 0; ctx.on('request', (r) => { if (r.url().includes('/rpc/floor_snapshot')) snaps++; });
  await page.goto(APP + '/machine?code=PE09'); await page.waitForTimeout(2500);
  check(`opening one machine downloads the floor data once (got ${snaps})`, snaps === 1); snaps = 0;
  const nav = page.getByRole('navigation', { name: 'Main' });
  for (const n of ['Today', 'Machines', 'Batches', 'Machines', 'Today']) { await nav.getByRole('link', { name: n }).click(); await page.waitForTimeout(1200); }
  check(`5 taps on the menu within 15 s reuse the copy, no new download (got ${snaps})`, snaps === 0);

  slow = 8000;   // every page load now takes 8 s on the network
  const t = Date.now(); await page.goto(APP + '/machines', { waitUntil: 'domcontentloaded' });
  await page.getByText(/PE0\d/).first().waitFor({ timeout: 15000 }); const ms = Date.now() - t;
  check(`slow network (8 s): the board opens from the saved copy in ${(ms / 1000).toFixed(1)} s`, ms < 4500);
  // phone opened after some hours: the login token is old and renewing it is slow (8 s) → the app must still open from the saved copy
  slow = 0;
  await page.evaluate(() => { const k = 'pearl-device-auth'; const v = JSON.parse(localStorage.getItem(k)); v.expires_at = Math.floor(Date.now() / 1000) - 3600; localStorage.setItem(k, JSON.stringify(v)); });
  await ctx.route(/\/auth\/v1\/token/, async (r) => { await new Promise((ok) => setTimeout(ok, 8000)); await r.continue().catch(() => {}); });
  const t2 = Date.now(); await page.goto(APP + '/machines', { waitUntil: 'domcontentloaded' });
  await page.getByText(/PE0\d/).first().waitFor({ timeout: 20000 }); const ms2 = Date.now() - t2;
  check(`old login token, slow renewal (8 s): the board opens in ${(ms2 / 1000).toFixed(1)} s`, ms2 < 4000);
  await ctx.unroute(/\/auth\/v1\/token/);
  await browser.close();
} finally {
  await sql(`delete from person_sessions where person_id in (select id from people where name='Sam Speed'); delete from people where name='Sam Speed'; delete from devices where label='SPEED phone'`).catch((e) => console.log('cleanup', e.message));
  if (userId) await admin.auth.admin.deleteUser(userId);
}
proxy.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
