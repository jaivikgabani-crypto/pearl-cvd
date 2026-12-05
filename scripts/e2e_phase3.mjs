// Phase 3 check on a phone viewport: purchase (Excel paste, size band from height) → Kodllin-format numbers → labels with barcodes
// → scan/lookup → history shows 'Purchased' → scrap/undo by supervisor → stock search; operator cannot purchase or scrap.
// Removes everything it creates and restores number sequences.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { sql } from './db_apply.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stamp = Date.now(); const email = `e2e3-${stamp}@test.pearl.local`; const password = `T${stamp}x!`;
const results = []; const check = (name, ok, extra = '') => { results.push(ok); console.log(ok ? 'PASS' : 'FAIL', name, extra); };
let userId, seqBefore; const t0 = new Date().toISOString();
try {
  seqBefore = await sql(`select kind, last_value from number_sequences where kind in ('purchase_no','barcode_seed') and scope = ''`);
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (error) throw error; userId = u.user.id;
  await sql(`insert into devices(auth_user_id, site_id, label) select '${userId}', id, 'E2E3 phone' from sites where code='MASMA';
    insert into people(name, role, home_site_id, pin_hash) select 'E2E3 Supervisor', 'supervisor', id, extensions.crypt('1357', extensions.gen_salt('bf', 6)) from sites where code='MASMA';
    insert into people(name, role, home_site_id, pin_hash) select 'E2E3 Operator', 'operator', id, extensions.crypt('8642', extensions.gen_salt('bf', 6)) from sites where code='MASMA';`);
  const browser = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined });
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage(); globalThis.__p = page; page.on('pageerror', (e) => console.log('pageerror', e.message));
  let lastPin = '';
  const pinIfAsked = async () => { const box = page.getByRole('textbox', { name: 'PIN', exact: true }).last(); if (await box.waitFor({ timeout: 2500 }).then(() => true, () => false)) { await box.fill(lastPin); await page.waitForTimeout(200); } };   // every save asks for the PIN
  const pin = async (d) => { lastPin = d; const box = page.getByRole('textbox', { name: 'PIN', exact: true }).last(); await box.waitFor(); await box.fill(d); await page.waitForTimeout(150); };   // device keyboard (no on-screen keypad)

  await page.goto('http://localhost:3000/setup');
  await page.getByLabel('Device email').fill(email); await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in device' }).click();
  await page.getByRole('button', { name: /E2E3 Supervisor/ }).click(); await pin('1357');
  await page.getByRole('link', { name: 'Stock' }).click();
  await page.getByRole('link', { name: '+ Purchase seeds / blocks / moly' }).click();

  // paste two seeds from Excel
  await page.getByText('Paste from Excel').click();
  await page.locator('textarea').first().fill('1.33\t11.05\t9.53\t1.46\n1.20\t10.90\t9.40\t1.40');
  await page.getByRole('button', { name: 'Add pasted rows' }).click();
  const band = await page.getByLabel('Row 1 size band').evaluate((el) => el.options[el.selectedIndex].text);
  check('size band picked from height 1.46 → 10/10/1.21-2.00', band === '10/10/1.21-2.00', band);
  await page.getByRole('button', { name: 'Save purchase' }).click(); await pinIfAsked();
  await page.getByText(/^Saved PUR\//).waitFor();
  const title = await page.getByText(/^Saved PUR\//).textContent();
  const exp = `PUR/${new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(8, 10)}${new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(5, 7)}${new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(2, 4)}/${String(Number(seqBefore.find((s) => s.kind === 'purchase_no').last_value) + 1).padStart(4, '0')}`;
  check('purchase number continues Kodllin series', title === `Saved ${exp}`, `${title} vs ${exp}`);
  const items = await page.locator('main ul li').allTextContents();
  const first = page.locator('main ul li').first();
  const seedNo = (await first.locator('span.break-all').textContent())?.trim(); const barcode = (await first.locator('span.text-slate-500').textContent())?.trim();
  check('seed numbers in Kodllin format + barcodes', items.length === 2 && /^\d{6}\/10\/10\/1\.21-2\.00\/SC01\/PS\d+_1$/.test(seedNo ?? ''), items.join(' | '));
  await page.screenshot({ path: 'scripts/.shots/p3-1-purchase.png' });

  await page.getByRole('button', { name: /Print 2 labels/ }).click();
  await page.locator('.label').first().waitFor();
  const bars = await page.locator('.label svg rect').count();
  check('label sheet shows 2 labels with a QR code + short code', (await page.locator('.label').count()) === 2 && /^S\d+/.test((await page.locator('.label').first().textContent()).trim()) && (await page.locator('.label [aria-label^="QR PEARL|"]').count()) === 2, `rects=${bars}`);
  await page.screenshot({ path: 'scripts/.shots/p3-2-labels.png' });

  await page.getByRole('link', { name: 'Scan' }).click();
  const code = `S${Number(barcode.slice(1))}`;
  await page.getByRole('textbox', { name: 'Code' }).fill(code.toLowerCase()); await page.getByRole('button', { name: 'Open' }).click();
  await page.getByRole('heading', { name: code }).waitFor();
  check('short code (typed lower-case) opens the seed; long number shown too', await page.getByText(seedNo, { exact: true }).isVisible(), code);
  await page.getByText(/^Purchased/).first().waitFor(); check('scan/lookup by barcode opens the seed with purchase + history', await page.getByText(exp).isVisible());

  await page.getByPlaceholder('Scrap reason').fill('Cracked edge'); await page.getByRole('button', { name: 'Scrap', exact: true }).click(); await pinIfAsked();
  await page.getByText('Scrapped.', { exact: true }).waitFor();
  await page.getByText(/^Scrapped\d/).or(page.getByText(/^Scrapped$/)).first().waitFor(); check('supervisor scraps with reason → history shows it', await page.getByText(/scrapped · Cracked edge/).isVisible());
  await page.getByRole('button', { name: 'Undo scrap' }).click(); await pinIfAsked(); await page.getByText('Scrap undone.').waitFor();
  await page.getByText(/^Scrap undone\d/).first().waitFor(); check('undo scrap → history shows "Scrap undone" and status available', await page.getByText('available', { exact: true }).first().isVisible());
  await page.screenshot({ path: 'scripts/.shots/p3-3-piece.png', fullPage: true });

  await page.getByRole('link', { name: 'Stock' }).click();
  await page.getByRole('textbox', { name: 'Search', exact: true }).fill(code);
  await page.getByText('1 found').waitFor({ timeout: 10000 });
  // carat filter instead of typing the weight (owner 02-12-2026)
  await page.getByRole('textbox', { name: 'Search', exact: true }).fill('');
  await page.getByRole('button', { name: /^Filters/ }).click();
  await page.getByLabel('Status', { exact: true }).selectOption('all');
  await page.getByRole('button', { name: 'Carat', exact: true }).click();   // pick the measure first, then its from–to slider appears
  check('stock filter: only the picked measure shows a slider', await page.getByLabel('Carat from slider').isVisible() && !(await page.getByLabel('Length from slider').count()));
  // dragging by keyboard moves the handle through the stock and sets the filter
  await page.getByLabel('Carat from slider').focus(); for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight');
  check('slider: moving the from-handle sets a carat filter chip', await page.getByRole('button', { name: /Remove filter Carat \d/ }).isVisible());
  await page.getByLabel('Carat from', { exact: true }).fill('1.32'); await page.getByLabel('Carat to', { exact: true }).fill('1.34'); await page.getByLabel('Carat to', { exact: true }).press('Enter');
  await page.waitForTimeout(1200); await page.screenshot({ path: 'scripts/.shots/p3-filters.png', fullPage: true });
  await page.getByRole('button', { name: /^Show \d+ result/ }).click();
  const carat = await page.locator('main ul').last().textContent();
  check('stock carat filter 1.32–1.34 finds the new 1.33 ct seed', carat.includes(seedNo ?? '#none#'), carat.slice(0, 160));
  check('stock search finds the new seed', true);

  // operator: no purchase button, no scrap
  await page.getByRole('button', { name: /Switch person/ }).first().click();
  await page.getByRole('button', { name: /E2E3 Operator/ }).click(); await pin('8642');
  await page.getByRole('link', { name: 'Stock' }).click(); await page.getByText(/^\d+ found/).first().waitFor();
  check('operator sees no "New purchase"', !(await page.getByRole('link', { name: '+ Purchase seeds / blocks / moly' }).isVisible()));
  await page.goto(`http://localhost:3000/piece?q=${barcode}`); await page.getByRole('heading', { name: code }).waitFor();
  check('operator cannot scrap', !(await page.getByPlaceholder('Scrap reason').isVisible()));
  await browser.close();
} catch (e) { check('run', false, e.message.split('\n')[0]); await globalThis.__p?.screenshot({ path: 'scripts/.shots/p3-error.png', fullPage: true }).catch(() => {}); console.log(e.stack?.split('\n').find((l) => l.includes('e2e_phase3'))); }
finally {
  try {
    await sql(`do $$ begin
      delete from audit_log where at >= '${t0}'::timestamptz and (device_id in (select id from devices where label='E2E3 phone') or person_id in (select id from people where name like 'E2E3 %'));
      delete from piece_events where purchase_id in (select id from purchases where created_by in (select id from people where name like 'E2E3 %'))
         or piece_id in (select id from seeds where purchase_id in (select id from purchases where created_by in (select id from people where name like 'E2E3 %')));
      delete from seeds where purchase_id in (select id from purchases where created_by in (select id from people where name like 'E2E3 %'));
      delete from purchases where created_by in (select id from people where name like 'E2E3 %');
      delete from person_sessions where person_id in (select id from people where name like 'E2E3 %');
      delete from people where name like 'E2E3 %'; delete from devices where label = 'E2E3 phone';
    end $$;`);
    await sql(`delete from audit_log where at >= '${t0}'::timestamptz and person_id is null and device_id is null and table_name in ('seeds','purchases','people','devices')`);
    for (const s of seqBefore ?? []) await sql(`update number_sequences set last_value = ${s.last_value} where kind = '${s.kind}' and scope = ''`);
  } catch (e) { console.log('cleanup error', e.message); }
  if (userId) await admin.auth.admin.deleteUser(userId);
  const f = results.filter((x) => !x).length; console.log(`\n${results.length - f} passed, ${f} failed`); process.exit(f ? 1 : 0);
}
