// Label printing: N labels must give exactly N pages of 50×25 mm (no blank labels in between). Prints to PDF in Chrome with the label page size.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { sql } from './db_apply.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stamp = Date.now(); const email = `e2el-${stamp}@test.pearl.local`; const password = `T${stamp}x!`;
const results = []; const check = (name, ok, extra = '') => { results.push(ok); console.log(ok ? 'PASS' : 'FAIL', name, extra); };
let userId;
try {
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (error) throw error; userId = u.user.id;
  await sql(`insert into devices(auth_user_id, site_id, label) select '${userId}', id, 'E2EL pc' from sites where code='MASMA';
    insert into people(name, role, home_site_id, pin_hash) select 'E2EL Op', 'operator', id, extensions.crypt('4444', extensions.gen_salt('bf', 6)) from sites where code='MASMA'`);
  const browser = await chromium.launch(); const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  await page.goto('http://localhost:3000/setup');
  await page.getByLabel('Device email').fill(email); await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in device' }).click();
  await page.getByRole('button', { name: /E2EL Op/ }).click();
  const box = page.getByRole('textbox', { name: 'PIN', exact: true }); await box.pressSequentially('44');
  const look = await box.evaluate((el) => { const cs = getComputedStyle(el); return { color: cs.color, caret: cs.caretColor }; });
  check('PIN digits are never drawn (text + caret transparent, dots only)', /rgba\(0, 0, 0, 0\)/.test(look.color) && /rgba\(0, 0, 0, 0\)/.test(look.caret), JSON.stringify(look));
  await page.screenshot({ path: 'scripts/.shots/pin-typing.png' });
  await box.pressSequentially('44');
  await page.getByRole('link', { name: 'Machines' }).waitFor(); await page.waitForTimeout(800);
  for (const n of [1, 2, 7, 25]) {
    const items = Array.from({ length: n }, (_, i) => ({ no: `221126/10/10/1.21-2.00/SC01/PS274_${i}`, barcode: String(1000003600 + i), code: `S${3600 + i}`, line2: `${(3 + i / 10).toFixed(2)} ct` }));
    await page.evaluate((it) => sessionStorage.setItem('pearl-labels', JSON.stringify(it)), items);
    await page.goto('http://localhost:3000/labels'); await page.locator('.label').nth(n - 1).waitFor(); await page.waitForTimeout(400);
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    check(`${n} labels → ${n} pages (no blank labels)`, pages === n, `${pages} pages`);
    if (n === 7) fs.writeFileSync('scripts/.shots/labels-7.pdf', pdf);
  }
  await browser.close();
} catch (e) { check('run', false, e.message.split('\n').slice(0, 3).join(' | ')); }
finally {
  try { await sql(`delete from audit_log where device_id in (select id from devices where label='E2EL pc') or person_id in (select id from people where name like 'E2EL %');
    delete from person_sessions where person_id in (select id from people where name like 'E2EL %'); delete from people where name like 'E2EL %';
    delete from sync_inbox where device_id in (select id from devices where label = 'E2EL pc'); delete from devices where label = 'E2EL pc';`); } catch (e) { console.log('cleanup error', e.message); }
  if (userId) await admin.auth.admin.deleteUser(userId);
  console.log(`\n${results.filter(Boolean).length} passed, ${results.filter((x) => !x).length} failed`); process.exit(results.every(Boolean) ? 0 : 1);
}
