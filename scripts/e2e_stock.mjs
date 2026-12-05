// Stock (owner 05-12-2026): counts always show, lists load fast (no more "0 found" from the 8 s database limit),
// each piece shows rich details (size, weight, band, colour, stress, origin, last event), a failed call says so and keeps
// the list, and a slow old answer never overwrites a newer one. Uses a temporary device / person E2ES …; removes them.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { sql } from './db_apply.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stamp = Date.now(); const email = `e2es-${stamp}@test.pearl.local`; const password = `T${stamp}x!`;
const results = []; const check = (name, ok, extra = '') => { results.push(ok); console.log(ok ? 'PASS' : 'FAIL', name, extra); };
let page, userId; const t0 = new Date().toISOString();
try {
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (error) throw error; userId = u.user.id;
  await sql(`do $$ declare masma uuid := (select id from sites where code='MASMA'); begin
    insert into devices(auth_user_id, site_id, label) values ('${userId}', masma, 'E2ES phone');
    insert into people(name, role, home_site_id, pin_hash) values ('E2ES Lab', 'supervisor', masma, extensions.crypt('6161', extensions.gen_salt('bf', 6)));
  end $$;`);
  const cnt = async (t, st = 'available') => (await sql(`select count(*)::int n from ${t} where site_id = (select id from sites where code='MASMA') ${st === 'all' ? '' : `and status = '${st}'`}`))[0].n;

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  page = await ctx.newPage(); page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto('http://localhost:3000/setup');
  await page.getByLabel('Device email').fill(email); await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in device' }).click();
  await page.getByRole('button', { name: /E2ES Lab/ }).click();
  const box = page.getByRole('textbox', { name: 'PIN', exact: true }).last(); await box.waitFor(); await box.fill('6161'); await page.waitForTimeout(2000);

  // 1. counts on the tabs + seeds list
  let t = Date.now(); await page.goto('http://localhost:3000/stock');
  const seeds = await cnt('seeds'); const blocks = await cnt('blocks');
  await page.getByText(`${seeds} found`).waitFor({ timeout: 15000 });
  check('seeds: "N found" = database', true, `${seeds} in ${Date.now() - t} ms`);
  check('tab counts show', await page.getByRole('tab', { name: `Seeds ${seeds}` }).waitFor({ timeout: 10000 }).then(() => true, () => false) && await page.getByRole('tab', { name: `Blocks ${blocks}` }).isVisible());
  const first = page.locator('ul li a[href^="/piece"]').first();
  const txt = (await first.innerText()).replace(/\s+/g, ' ');
  check('seed row: size chip "L × W × H mm", ct, band, colour, stress', /\d+(\.\d+)? × \d+(\.\d+)? × \d+(\.\d+)? mm/.test(txt) && /ct/.test(txt) && /\d+\/\d+\//.test(txt) && /WHITE|T\d/.test(txt), txt);
  check('seed row: origin and last event ("Lot …" / supplier / "Last: …")', /Last: /.test(txt) && (/Lot |bought /.test(txt)), txt);
  await page.screenshot({ path: 'scripts/.shots/stock-seeds.png' });

  // 2. blocks: fast and right (was 7.6 s and often over the 8 s limit → 0)
  t = Date.now(); await page.getByRole('tab', { name: /^Blocks/ }).click();
  await page.getByText(`${blocks} found`).waitFor({ timeout: 15000 }); const ms = Date.now() - t;
  check('blocks: total = database, under 4 s', ms < 4000, `${blocks} in ${ms} ms`);
  const btxt = (await page.locator('ul li a[href^="/piece"]').first().innerText()).replace(/\s+/g, ' ');
  check('block row: "From seed …" and size', /From seed /.test(btxt) && / mm/.test(btxt), btxt);
  await page.screenshot({ path: 'scripts/.shots/stock-blocks.png' });

  // 3. status all (was 15 s)
  t = Date.now(); await page.getByRole('button', { name: /^Filters/ }).click(); await page.getByLabel('Status', { exact: true }).selectOption('all');
  const all = await cnt('blocks', 'all'); await page.getByText(`${all} found`).first().waitFor({ timeout: 15000 });
  check('blocks, all statuses: total = database', true, `${all} in ${Date.now() - t} ms`);
  await page.getByRole('button', { name: /^Show \d+ result/ }).click();
  const statusChip = await page.locator('ul li a[href^="/piece"]').filter({ hasText: /in batch|consumed|scrapped|at laser/ }).count();
  check('non-available pieces show their status', statusChip > 0, String(statusChip));

  // 4. a failed call: message + Try again, list kept (not "0 found")
  await page.route('**/rest/v1/rpc/stock_search_f', (r) => r.abort());
  await page.getByLabel('Search').fill('B2');
  check('failed call → "Could not load the stock" + Try again', await page.getByRole('alert').filter({ hasText: 'Could not load the stock' }).waitFor({ timeout: 10000 }).then(() => true, () => false));
  check('failed call → the list stays (no "0 found")', !(await page.getByText(/^0 found/).isVisible()) && (await page.locator('ul li a[href^="/piece"]').count()) > 0);
  await page.unroute('**/rest/v1/rpc/stock_search_f');
  await page.getByRole('button', { name: 'Try again' }).click();
  check('Try again → loads, message gone', await page.getByRole('alert').filter({ hasText: 'Could not load' }).waitFor({ state: 'detached', timeout: 10000 }).then(() => true, () => false));

  // 5. slow old answer must not overwrite the newer one
  let n = 0;
  await page.route('**/rest/v1/rpc/stock_search_f', async (r) => { n += 1; if (n === 1) await new Promise((ok) => setTimeout(ok, 3000)); await r.continue(); });
  await page.getByLabel('Search').fill('ZZZNOPE'); await page.waitForTimeout(400);
  await page.getByLabel('Search').fill('');
  await page.waitForTimeout(4500);
  check('slow old search answer did not replace the newer list', await page.getByText(`${all} found`).first().isVisible() && !(await page.getByText('Nothing found.').isVisible()));
  await page.unroute('**/rest/v1/rpc/stock_search_f');
  await browser.close();
} catch (e) { console.log('ERROR', e.message); results.push(false); if (page) await page.screenshot({ path: 'scripts/.shots/stock-error.png', fullPage: true }).catch(() => {}); }
finally {
  try {
    await sql(`do $$ declare ppl uuid[] := array(select id from people where name like 'E2ES %'); begin
      delete from audit_log where at >= '${t0}'::timestamptz and (device_id in (select id from devices where label='E2ES phone') or person_id = any(ppl));
      delete from sync_inbox where device_id in (select id from devices where label = 'E2ES phone');
      delete from person_sessions where person_id = any(ppl); delete from people where id = any(ppl); delete from devices where label = 'E2ES phone';
    end $$;`);
    await sql(`delete from audit_log where at >= '${t0}'::timestamptz and person_id is null and device_id is null and table_name in ('people','devices')`);
  } catch (e) { console.log('cleanup error', e.message); }
  if (userId) await admin.auth.admin.deleteUser(userId);
}
const pass = results.filter(Boolean).length; console.log(`\n${pass} passed, ${results.length - pass} failed`); process.exit(results.every(Boolean) ? 0 : 1);
