// Phase 1 end-to-end check on a phone viewport against the real Supabase project.
// Creates a temporary TEST device + TEST people, runs the flow, then deletes them.
// Needs: production server on :3000, .env.local, SUPABASE_PROJECT_REF (Management API token via proxy).
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { createClient } from '@supabase/supabase-js';
import { sql } from './db_apply.mjs';

const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stamp = Date.now(); const email = `e2e-${stamp}@test.pearl.local`; const password = `T${stamp}x!`;
const results = []; const check = (name, ok, extra = '') => { results.push([ok ? 'PASS' : 'FAIL', name, extra]); console.log(ok ? 'PASS' : 'FAIL', name, extra); };
let userId;
try {
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (error) throw error; userId = u.user.id;
  await sql(`insert into devices(auth_user_id, site_id, label) select '${userId}', id, 'E2E test phone' from sites where code='MASMA';
             insert into people(name, role, home_site_id, pin_hash) select 'E2E Admin', 'admin', id, extensions.crypt('1234', extensions.gen_salt('bf', 6)) from sites where code='MASMA';
             insert into people(name, role, home_site_id, pin_hash) select 'E2E Operator', 'operator', id, extensions.crypt('5678', extensions.gen_salt('bf', 6)) from sites where code='MASMA';`);

  const browser = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined });
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  const pin = async (d) => { const box = page.getByRole('textbox', { name: 'PIN', exact: true }).last(); await box.waitFor(); await box.fill(d); await page.waitForTimeout(150); };   // device keyboard (no on-screen keypad)

  await page.goto('http://localhost:3000/');
  await page.waitForURL('**/setup'); check('unsigned device is sent to /setup', true);
  await page.getByLabel('Device email').fill(email); await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in device' }).click();
  await page.getByText('Who are you?').waitFor(); check('device sign-in shows the person picker', true);
  await page.screenshot({ path: 'scripts/.shots/1-picker.png' });

  await page.getByRole('button', { name: /E2E Admin/ }).click(); await pin('1234');
  await page.getByRole('link', { name: 'Machines' }).click();
  await page.getByText('PE30', { exact: true }).waitFor();
  const tiles = await page.locator('main .grid > a').count();
  check('admin sees 30 machines after PIN', tiles === 30, `tiles=${tiles}`);
  await page.screenshot({ path: 'scripts/.shots/2-board.png' });

  // wrong PIN message
  await page.getByRole('button', { name: /Switch person/ }).first().click();
  await page.getByRole('button', { name: /E2E Operator/ }).click(); await pin('0000');
  await page.getByText(/Wrong PIN/).waitFor();
  const wrong = await page.getByText(/Wrong PIN/).textContent();
  check('wrong PIN is refused with tries left', /Wrong PIN \(4 tries left\)/.test(wrong ?? ''), wrong);
  await page.getByRole('button', { name: 'Cancel' }).click();

  // Offline: reload works from the service worker, PIN works from cached hash, entry is queued
  await page.reload(); await page.waitForTimeout(1500);   // ensure SW controls the page
  await ctx.setOffline(true);
  await page.reload();
  await page.getByText('Who are you?').waitFor(); check('app opens offline (service worker)', true);
  await page.getByRole('button', { name: /E2E Operator/ }).click(); await pin('5678');
  await page.getByText('PE01', { exact: true }).waitFor();
  check('offline PIN sign-in + machine board from saved copy', await page.getByText('Saved copy (offline)').isVisible());
  const badgeOff = await page.getByLabel('Sync status').textContent();
  check('sync badge shows 1 waiting offline', /Offline · 1 waiting/.test(badgeOff ?? ''), badgeOff);
  await page.screenshot({ path: 'scripts/.shots/3-offline.png' });

  await ctx.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.getByLabel('Sync status').getByText('Synced').waitFor({ timeout: 20000 });
  check('back online: badge shows Synced', true);
  const rows = await sql(`select count(*)::int n from person_sessions s join people p on p.id=s.person_id where p.name='E2E Operator' and s.offline_verified`);
  check('offline session reached the server (offline_verified)', rows[0].n === 1, `n=${rows[0].n}`);

  // Operator has no Admin tab
  check('operator does not see Admin', !(await (async () => { await page.getByRole('link', { name: 'More' }).click(); await page.getByRole('heading', { name: 'More' }).waitFor(); return page.getByRole('link', { name: /^Admin/ }).isVisible(); })()));

  // Admin adds a person through the UI
  await page.getByRole('button', { name: /Switch person/ }).first().click();
  await page.getByRole('button', { name: /E2E Admin/ }).click(); await pin('1234');
  await page.getByRole('link', { name: 'More' }).click(); await page.getByRole('heading', { name: 'More' }).waitFor(); await page.getByRole('link', { name: /^Admin/ }).click();
  await page.getByPlaceholder('Name').fill('E2E New Person');
  await page.waitForFunction(() => !document.querySelector('form button[disabled]'));
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('status').waitFor();
  console.log('STATUS:', await page.getByRole('status').textContent());
  console.log('DB:', JSON.stringify(await sql(`select name, created_by, (select name from people x where x.id=p.created_by) by_name from people p where name='E2E New Person'`)));
  const added = await sql(`select count(*)::int n from people where name='E2E New Person' and created_by = (select id from people where name='E2E Admin')`);
  check('admin adds a person; created_by is the admin', added[0].n === 1);
  await page.screenshot({ path: 'scripts/.shots/4-admin.png' });
  await browser.close();
} catch (e) { check('run', false, e.message); }
finally {
  await sql(`delete from person_sessions where person_id in (select id from people where name like 'E2E %');
             delete from sync_inbox where device_id in (select id from devices where label='E2E test phone');
             delete from people where name like 'E2E %'; delete from devices where label='E2E test phone';
             delete from audit_log where (table_name in ('people','devices') and (after->>'name' like 'E2E %' or after->>'label'='E2E test phone' or before->>'name' like 'E2E %'));`).catch((e) => console.log('cleanup', e.message));
  if (userId) await admin.auth.admin.deleteUser(userId);
  const f = results.filter((r) => r[0] === 'FAIL').length; console.log(`\n${results.length - f} passed, ${f} failed`); process.exit(f ? 1 : 0);
}
