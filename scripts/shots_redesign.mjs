// Screenshots of the main screens (read only) on a phone and a PC, for design review. Removes its test login afterwards.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { sql } from './db_apply.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stamp = Date.now(); const email = `shots-${stamp}@test.pearl.local`; const password = `T${stamp}x!`;
const pages = (process.env.PAGES ?? '/,/machines,/machine?code=PE01,/laser,/stock,/utilities,/more').split(',');
let userId;
try {
  const { data: u } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); userId = u.user.id;
  await sql(`insert into devices(auth_user_id, site_id, label) select '${userId}', id, 'SHOTS phone' from sites where code='MASMA';
    insert into people(name, role, home_site_id, pin_hash) select 'Raj Shots', 'supervisor', id, extensions.crypt('4444', extensions.gen_salt('bf', 6)) from sites where code='MASMA'`);
  const browser = await chromium.launch();
  for (const [tag, opt] of [['phone', devices['Pixel 7']], ['pc', { viewport: { width: 1366, height: 800 } }]]) {
    const page = await (await browser.newContext(opt)).newPage();
    await page.goto('http://localhost:3000/setup'); await page.getByLabel('Device email').fill(email); await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in device' }).click(); await page.getByRole('button', { name: /Raj Shots/ }).click();
    await page.getByRole('textbox', { name: 'PIN', exact: true }).fill('4444'); await page.waitForTimeout(3500);
    for (const p of pages) { await page.goto(`http://localhost:3000${p}`); await page.waitForTimeout(Number(process.env.WAIT ?? 3500));
      if (process.env.OPEN) { await page.getByText(process.env.OPEN).first().click().catch(() => {}); await page.waitForTimeout(3000); }   // e.g. OPEN='Kodllin record (all fields)'
      if (process.env.TYPE) await page.getByLabel(/^Final height (piece|cell) /).first().click().catch(() => {}); for (const v of (process.env.TYPE ?? '').split(',').filter(Boolean)) { await page.keyboard.type(v); await page.keyboard.press('Enter'); await page.waitForTimeout(150); }   // e.g. TYPE='2.41,2.38'
      if (process.env.EVAL) { await page.evaluate(process.env.EVAL); await page.waitForTimeout(1200); }   // e.g. EVAL to show a save card
      await page.screenshot({ path: `scripts/.shots/rd-${tag}-${p.replace(/[^a-z0-9]+/gi, '_') || 'home'}.png`, fullPage: tag === 'phone' && process.env.FULL !== '0' }); }
  }
  await browser.close();
} finally {
  await sql(`delete from audit_log where device_id in (select id from devices where label='SHOTS phone') or person_id in (select id from people where name = 'Raj Shots');
    delete from person_sessions where person_id in (select id from people where name = 'Raj Shots'); delete from people where name = 'Raj Shots';
    delete from sync_inbox where device_id in (select id from devices where label = 'SHOTS phone'); delete from devices where label = 'SHOTS phone';`).catch((e) => console.log(e.message));
  if (userId) await admin.auth.admin.deleteUser(userId);
  console.log('shots done');
}
