// Result sheet on a phone-sized and a desk-sized screen for a real (Kodllin) batch with regrowths — read only. Removes its test login afterwards.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { sql } from './db_apply.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stamp = Date.now(); const email = `e2er-${stamp}@test.pearl.local`; const password = `T${stamp}x!`;
const results = []; const check = (name, ok, extra = '') => { results.push(ok); console.log(ok ? 'PASS' : 'FAIL', name, extra); };
let userId, page;
try {
  const b = (await sql(`select b.batch_no, (select count(*) from cycles c where c.batch_id = b.id and c.status = 'completed') n,
      (select avg_growth_rate from cycles c where c.batch_id = b.id order by cycle_no limit 1) gr
    from batches b where b.kodllin_id is not null and exists (select 1 from cycle_cell_heights h join cycles c on c.id = h.cycle_id where c.batch_id = b.id)
    order by (select count(*) from cycles c where c.batch_id = b.id) desc, b.batch_no desc limit 1`))[0];
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (error) throw error; userId = u.user.id;
  await sql(`insert into devices(auth_user_id, site_id, label) select '${userId}', id, 'E2ER phone' from sites where code='MASMA';
    insert into people(name, role, home_site_id, pin_hash) select 'E2ER Op', 'operator', id, extensions.crypt('4444', extensions.gen_salt('bf', 6)) from sites where code='MASMA'`);
  const browser = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  page = await ctx.newPage(); page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto('http://localhost:3000/setup');
  await page.getByLabel('Device email').fill(email); await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in device' }).click();
  await page.getByRole('button', { name: /E2ER Op/ }).click(); for (const k of '4444') await page.getByRole('button', { name: k, exact: true }).click();
  await page.getByRole('link', { name: 'Machines' }).waitFor(); await page.waitForTimeout(1000);
  await page.goto(`http://localhost:3000/result?q=${encodeURIComponent(b.batch_no)}`);
  await page.getByRole('heading', { name: `Result data · ${b.batch_no}` }).waitFor({ timeout: 20000 });
  const heads = await page.locator('thead th').allTextContents();
  check(`one column per run (${b.batch_no}: ${b.n} completed)`, heads.some((h) => h.includes('Main run')) && heads.some((h) => h.includes('Re growth 1')), heads.join(' | '));
  const grRow = await page.locator('tbody tr').filter({ hasText: 'Growth rate' }).textContent();
  check('growth rate of the main run shown as stored', grRow.includes(Number(b.gr).toFixed(2)), grRow);
  check('final-height drawing shown', (await page.getByLabel('Final heights').locator('div').count()) > 5);
  await page.screenshot({ path: 'scripts/.shots/result-desk.png', fullPage: true });
  await page.setViewportSize({ width: 412, height: 900 }); await page.screenshot({ path: 'scripts/.shots/result-phone.png', fullPage: true });
  await browser.close();
} catch (e) { check('run', false, e.message.split('\n').slice(0, 3).join(' | ')); await page?.screenshot({ path: 'scripts/.shots/result-fail.png' }).catch(() => {}); }
finally {
  try { await sql(`delete from audit_log where device_id in (select id from devices where label='E2ER phone') or person_id in (select id from people where name like 'E2ER %');
    delete from person_sessions where person_id in (select id from people where name like 'E2ER %'); delete from people where name like 'E2ER %';
    delete from sync_inbox where device_id in (select id from devices where label = 'E2ER phone'); delete from devices where label = 'E2ER phone';`); } catch (e) { console.log('cleanup error', e.message); }
  if (userId) await admin.auth.admin.deleteUser(userId);
  console.log(`\n${results.filter(Boolean).length} passed, ${results.filter((x) => !x).length} failed`); process.exit(results.every(Boolean) ? 0 : 1);
}
