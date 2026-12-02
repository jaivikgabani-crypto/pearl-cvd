// Utilities readings on a phone viewport, offline first, on a TEST form (never the real chillers): number pad, two-number gas value, yes/no chip,
// Save & next unit, "nothing changed" warning, history table; admin adds a new reading form. Removes its test data afterwards.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { sql } from './db_apply.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stamp = Date.now(); const email = `e2eu-${stamp}@test.pearl.local`; const password = `T${stamp}x!`;
const results = []; const check = (name, ok, extra = '') => { results.push(ok); console.log(ok ? 'PASS' : 'FAIL', name, extra); };
let userId, page; const t0 = new Date().toISOString();
try {
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (error) throw error; userId = u.user.id;
  await sql(`do $$ declare masma uuid := (select id from sites where code='MASMA'); f uuid; begin
    insert into devices(auth_user_id, site_id, label) values ('${userId}', masma, 'E2EU phone');
    insert into people(name, role, home_site_id, pin_hash) values ('E2EU Op', 'operator', masma, extensions.crypt('4444', extensions.gen_salt('bf', 6))),
      ('E2EU Admin', 'admin', masma, extensions.crypt('5555', extensions.gen_salt('bf', 6)));
    insert into utility_forms(code, name, icon, sort_order, unit_label, every_hours, site_id, fields) values ('e2e_comp', 'E2E Compressor', '🔧', 1, 'Compressor', 8, masma,
      '[{"key":"pressure","label":"Pressure","unit":"bar","type":"number","main":true},{"key":"gas","label":"Gas","type":"pair","main":true},
        {"key":"alarm","label":"Alarm","type":"yesno","main":true},{"key":"oil","label":"Oil","type":"select","options":["OK","Low"]}]') returning id into f;
    insert into utility_units(form_id, site_id, name, sort_order) values (f, masma, 'TC-1', 1), (f, masma, 'TC-2', 2);
  end $$;`);

  const browser = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined });
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  page = await ctx.newPage(); page.on('pageerror', (e) => console.log('pageerror', e.message));
  let lastPin = '';
  const pinIfAsked = async () => { const box = page.getByRole('textbox', { name: 'PIN', exact: true }).last(); if (await box.waitFor({ timeout: 2500 }).then(() => true, () => false)) { await box.fill(lastPin); await page.waitForTimeout(200); } };   // every save asks for the PIN
  const pin = async (d) => { lastPin = d; const box = page.getByRole('textbox', { name: 'PIN', exact: true }).last(); await box.waitFor(); await box.fill(d); await page.waitForTimeout(150); };   // device keyboard (no on-screen keypad)
  const syncWait = async () => {
    await page.waitForTimeout(300); await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForFunction(async () => {
      const db = await new Promise((ok) => { const r = indexedDB.open('pearl-cvd'); r.onsuccess = () => ok(r.result); });
      const n = await new Promise((ok) => { const g = db.transaction('outbox').objectStore('outbox').index('status').count('pending'); g.onsuccess = () => ok(g.result); });
      db.close(); if (n) window.dispatchEvent(new Event('pearl-sync')); return n === 0;
    }, null, { timeout: 60000, polling: 1000 });
  };
  const comp = () => page.locator('section').filter({ hasText: 'E2E Compressor' });
  await page.goto('http://localhost:3000/setup');
  await page.getByLabel('Device email').fill(email); await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in device' }).click();
  await page.getByRole('button', { name: /E2EU Op/ }).click(); await pin('4444');
  await page.getByRole('link', { name: 'More' }).click(); await page.getByRole('heading', { name: 'More' }).waitFor(); await page.getByRole('link', { name: /^Utilities/ }).click();
  await comp().waitFor({ timeout: 20000 });
  check('utilities: Kodllin forms + test form listed', await page.getByRole('heading', { name: /Chiller/ }).isVisible() && await page.getByRole('heading', { name: /H2 generator/ }).isVisible()
    && await comp().getByText('never', { exact: true }).first().isVisible());
  await page.screenshot({ path: 'scripts/.shots/util-1-list.png', fullPage: true });

  // offline: TC-1 — pressure via pad, gas 200/6.8 via pad with slash, alarm YES → Save & next: TC-2
  await ctx.setOffline(true);
  await comp().getByRole('button', { name: /TC-1/ }).click();
  await page.getByRole('textbox', { name: 'Pressure', exact: true }).fill('7.5'); await page.keyboard.press('Enter');
  check('Enter moves to the next value (Gas)', await page.getByRole('textbox', { name: 'Gas', exact: true }).evaluate((el) => el === document.activeElement));
  await page.keyboard.type('200/6.8');
  await page.getByRole('group', { name: 'Alarm' }).getByRole('button', { name: 'YES' }).click();
  await page.screenshot({ path: 'scripts/.shots/util-2-entry.png', fullPage: true });
  await page.getByRole('button', { name: /Save & next: TC-2/ }).click(); await pinIfAsked();
  await page.getByRole('heading', { name: /E2E Compressor · TC-2/ }).waitFor();
  check('save & next goes to the next unit that is due', true);
  await page.getByRole('button', { name: /^Save/ }).first().click();
  check('empty reading refused', await page.getByText('Enter at least one value.').isVisible());
  await page.getByRole('textbox', { name: 'Pressure', exact: true }).fill('7');
  await page.getByRole('button', { name: /^Save/ }).first().click(); await pinIfAsked();
  await comp().waitFor();
  check('offline: list shows "waiting to sync"', await comp().getByText(/waiting to sync/).first().isVisible());

  await ctx.setOffline(false); await syncWait();
  const rows = await sql(`select un.name, r.vals, r.shift from utility_readings r join utility_units un on un.id = r.unit_id join utility_forms f on f.id = r.form_id where f.code = 'e2e_comp' order by un.name`);
  check('synced: TC-1 7.5 bar (number), gas 200/6.8, alarm YES; TC-2 7', rows.length === 2 && rows[0].vals.pressure === 7.5 && rows[0].vals.gas === '200/6.8' && rows[0].vals.alarm === 'YES' && rows[1].vals.pressure === 7, JSON.stringify(rows));

  // TC-1 again: last values prefilled → Save → nothing changed warning → Save anyway
  await page.reload(); await comp().waitFor({ timeout: 20000 });
  const seen = await comp().getByText(/ago · E2EU Op/).first().waitFor({ timeout: 15000 }).then(() => true, () => false);
  check('list shows who read it last (from server)', seen);
  await comp().getByRole('button', { name: /TC-1/ }).click();
  check('reopen: last values prefilled, "same as last"', (await page.getByRole('textbox', { name: 'Pressure', exact: true }).inputValue()) === '7.5' && await page.getByText('same as last').first().isVisible());
  await page.getByRole('button', { name: /^Save/ }).first().click();
  check('nothing changed → warning', await page.getByText('Nothing changed since the last reading. Save the same values anyway?').isVisible());
  await page.getByRole('button', { name: 'Save anyway' }).click(); await pinIfAsked(); await comp().waitFor(); await syncWait();
  check('save anyway → stored', Number((await sql(`select count(*) n from utility_readings r join utility_forms f on f.id = r.form_id where f.code = 'e2e_comp'`))[0].n) === 3);

  // history table
  await comp().getByRole('button', { name: 'History' }).click();
  await page.locator('tbody tr').first().waitFor({ timeout: 15000 });
  check('history: 3 rows with values', (await page.locator('tbody tr').count()) === 3 && await page.locator('tbody').getByText('200/6.8').first().isVisible());
  await page.screenshot({ path: 'scripts/.shots/util-3-history.png', fullPage: true });
  await page.getByRole('button', { name: 'Back' }).click();

  // admin adds a new form
  await page.getByRole('button', { name: /Switch person/ }).click();
  await page.getByRole('button', { name: /E2EU Admin/ }).click(); await pin('5555');
  await page.getByRole('link', { name: 'More' }).click(); await page.getByRole('heading', { name: 'More' }).waitFor(); await page.getByRole('link', { name: /^Admin/ }).click(); await page.getByRole('tab', { name: 'Utilities' }).click();
  await page.getByRole('button', { name: '+ New reading form' }).click();
  await page.getByLabel('Form name').fill('E2E UPS'); await page.getByLabel('Field 1 name').fill('Load'); await page.getByLabel('Field 1 unit').fill('%');
  await page.getByRole('button', { name: '+ Add field' }).click(); await page.getByLabel('Field 2 name').fill('Battery'); await page.getByLabel('Field 2 type').selectOption('select');
  await page.getByLabel('Field 2 choices').fill('OK, Weak');
  await page.getByRole('button', { name: 'Save form' }).click(); await page.getByText(/^Saved\./).waitFor();
  await page.getByRole('link', { name: 'More' }).click(); await page.getByRole('heading', { name: 'More' }).waitFor(); await page.getByRole('link', { name: /^Utilities/ }).click();
  check('admin: new form "E2E UPS" appears on Utilities', await page.getByRole('heading', { name: 'E2E UPS' }).waitFor({ timeout: 15000 }).then(() => true, () => false));
  await browser.close();
} catch (e) { check('run', false, e.message.split('\n').slice(0, 3).join(' | ')); await page?.screenshot({ path: 'scripts/.shots/util-fail.png', fullPage: true }).catch(() => {}); }
finally {
  try {
    await sql(`do $$ declare ppl uuid[] := array(select id from people where name like 'E2EU %'); begin
      delete from audit_log where at >= '${t0}'::timestamptz and (device_id in (select id from devices where label='E2EU phone') or person_id = any(ppl));
      delete from utility_readings where form_id in (select id from utility_forms where code = 'e2e_comp' or name like 'E2E %');
      delete from utility_units where form_id in (select id from utility_forms where code = 'e2e_comp' or name like 'E2E %');
      delete from utility_forms where code = 'e2e_comp' or name like 'E2E %';
      delete from sync_inbox where device_id in (select id from devices where label = 'E2EU phone');
      delete from person_sessions where person_id = any(ppl); delete from people where id = any(ppl); delete from devices where label = 'E2EU phone';
    end $$;`);
  } catch (e) { console.log('cleanup error', e.message); }
  if (userId) await admin.auth.admin.deleteUser(userId);
  console.log(`\n${results.filter(Boolean).length} passed, ${results.filter((x) => !x).length} failed`); process.exit(results.every(Boolean) ? 0 : 1);
}
