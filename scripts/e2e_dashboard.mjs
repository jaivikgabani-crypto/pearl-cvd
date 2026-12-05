// Owner dashboard (05-12-2026) on a phone and a laptop: reached from Today and More for reports.view only; right-now tiles,
// output tabs 7 / 30 / 90 days matching the database, net weight per day (tap a bar, table view), machine table,
// why cycles ended, downtime, issued, stock. An operator does not see it. Uses temporary people E2ED …; removes them.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { sql } from './db_apply.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stamp = Date.now(); const email = `e2ed-${stamp}@test.pearl.local`; const password = `T${stamp}x!`;
const results = []; const check = (name, ok, extra = '') => { results.push(ok); console.log(ok ? 'PASS' : 'FAIL', name, extra); };
let page, userId; const t0 = new Date().toISOString();
try {
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (error) throw error; userId = u.user.id;
  await sql(`do $$ declare masma uuid := (select id from sites where code='MASMA'); begin
    insert into devices(auth_user_id, site_id, label) values ('${userId}', masma, 'E2ED phone');
    insert into people(name, role, home_site_id, pin_hash) values ('E2ED Owner', 'admin', masma, extensions.crypt('5151', extensions.gen_salt('bf', 6))),
      ('E2ED Operator', 'operator', masma, extensions.crypt('5252', extensions.gen_salt('bf', 6)));
  end $$;`);
  const db = (d) => sql(`select count(*)::int n, round(coalesce(sum(net_weight) filter (where net_weight > 0), 0), 2)::float w from cycles c join sites s on s.id = c.site_id
    where c.status = 'completed' and c.deleted_at is null and c.end_at >= now() - interval '${d} days'`).then((r) => r[0]);

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  page = await ctx.newPage(); page.on('pageerror', (e) => console.log('pageerror', e.message));
  const pin = async (d) => { const box = page.getByRole('textbox', { name: 'PIN', exact: true }).last(); await box.waitFor(); await box.fill(d); await page.waitForTimeout(150); };
  const signIn = async (name, p) => { await page.getByRole('button', { name: new RegExp(name) }).click(); await pin(p); await page.waitForTimeout(2000); };

  await page.goto('http://localhost:3000/setup');
  await page.getByLabel('Device email').fill(email); await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in device' }).click();

  // 1. operator: no dashboard
  await signIn('E2ED Operator', '5252');
  check('operator: no "Dashboard" on Today', !(await page.getByRole('link', { name: 'Dashboard' }).isVisible().catch(() => false)));
  await page.goto('http://localhost:3000/more'); await page.getByRole('heading', { name: 'More' }).waitFor();
  check('operator: no "Dashboard" in More', !(await page.getByRole('link', { name: /Dashboard/ }).isVisible().catch(() => false)));
  await page.goto('http://localhost:3000/dashboard');
  check('operator: /dashboard says no right', await page.getByText('You do not have the right to see reports.').waitFor({ timeout: 10000 }).then(() => true, () => false));
  await page.goto('http://localhost:3000/more'); await page.getByRole('button', { name: 'Switch person', exact: true }).click();
  await page.waitForTimeout(800);

  // 2. owner: Today → Dashboard
  await signIn('E2ED Owner', '5151');
  await page.goto('http://localhost:3000/');
  const btn = page.getByRole('link', { name: 'Dashboard', exact: true });
  check('owner: "Dashboard" on Today', await btn.waitFor({ timeout: 10000 }).then(() => true, () => false));
  await btn.click();
  await page.getByText('Right now').waitFor({ timeout: 15000 });
  check('dashboard: "As of …" and machines card', await page.getByText(/^As of /).isVisible() && await page.getByRole('link', { name: 'Open →' }).isVisible());
  for (const t of ['Batches waiting', 'At the laser', 'At polish', 'Hold pieces', 'Finished, to issue']) check(`tile "${t}"`, await page.getByText(t, { exact: true }).isVisible());

  // 3. output 30 days = database
  const d30 = await db(30); await page.getByText('Net weight', { exact: true }).waitFor();
  const tileText = async () => (await page.getByText('Net weight', { exact: true }).locator('..').innerText()).replace(/\s+/g, ' ');
  const t30 = await tileText();
  check('30 days: cycles ended match the database', t30.includes(`${d30.n} cycle${d30.n === 1 ? '' : 's'} ended`), `${t30} | db ${d30.n} ${d30.w}`);
  check('30 days: net weight matches the database', t30.includes(`${d30.w.toLocaleString('en-IN', { maximumFractionDigits: 2 })} ct`), t30);
  check('per day chart has 30 days', (await page.locator('svg[aria-label="Per day chart"] g[data-day]').count()) === 30);
  await page.screenshot({ path: 'scripts/.shots/dashboard-phone.png', fullPage: true });

  // 4. tap a bar → that day; table view
  const withBar = page.locator('svg[aria-label="Per day chart"] g[data-day]:has(rect + rect)');
  if (await withBar.count()) { await withBar.last().click(); check('tap a bar → the day with ct and cycles', await page.getByText(/ ct · \d+ cycles?/).first().isVisible()); }
  await page.getByRole('tab', { name: 'Cycles' }).click();
  check('chart switch to "Cycles ended per day"', await page.getByText('Cycles ended per day').isVisible());
  await page.getByRole('tab', { name: 'Net ct' }).click();
  if (!(await withBar.count())) check('no bars → empty note', await page.getByText('No cycle ended in this period.').first().isVisible());
  await page.getByText('Show as a table').click();
  { const rows = await page.locator('details table tbody tr').count(); check('table view lists the days with cycles (at least every day with a bar)', rows >= (await withBar.count()) && rows > 0, String(rows)); }

  // 5. 7 days tab
  await page.getByRole('tab', { name: 'Last 7 days' }).click();
  await page.locator('svg[aria-label="Per day chart"] g[data-day]').nth(7).waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  const d7 = await db(7); const t7 = await tileText();
  check('7 days: 7 bars and cycles match the database', (await page.locator('svg[aria-label="Per day chart"] g[data-day]').count()) === 7 && t7.includes(`${d7.n} cycle${d7.n === 1 ? '' : 's'} ended`), `${t7} | db ${d7.n}`);

  // 6. machine table, reasons, downtime, issued, stock
  const mrows = await page.getByRole('table', { name: 'Machines' }).locator('tbody tr').count();
  const mdb = (await sql(`select count(*)::int n from machines where deleted_at is null and status = 'active' and code !~ '^TST'`))[0].n;
  check('machine table: one row per active machine', mrows === mdb, `${mrows} vs ${mdb}`);
  check('why cycles ended + downtime sections', await page.getByText('Why cycles ended').isVisible() && await page.getByText('Downtime', { exact: true }).isVisible());
  check('issued + stock', await page.getByText('Issued to owners').isVisible() && await page.getByText('Stock in hand').isVisible() && await page.getByText('chocolates').isVisible());

  // 7. laptop width
  await page.setViewportSize({ width: 1280, height: 900 }); await page.getByRole('tab', { name: 'Last 30 days' }).click(); await page.waitForTimeout(1500);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  check('laptop: no sideways scroll', wide);
  await page.screenshot({ path: 'scripts/.shots/dashboard-laptop.png', fullPage: true });
  await page.setViewportSize({ width: 412, height: 915 });
  check('phone: no sideways page scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

  // 8. offline copy
  await ctx.setOffline(true); await page.reload().catch(() => {});
  check('offline: last copy still shows', await page.getByText('Right now').waitFor({ timeout: 15000 }).then(() => true, () => false));
  await ctx.setOffline(false);
  await browser.close();
} catch (e) { console.log('ERROR', e.message); results.push(false); if (page) await page.screenshot({ path: 'scripts/.shots/dashboard-error.png', fullPage: true }).catch(() => {}); }
finally {
  try {
    await sql(`do $$ declare ppl uuid[] := array(select id from people where name like 'E2ED %'); begin
      delete from audit_log where at >= '${t0}'::timestamptz and (device_id in (select id from devices where label='E2ED phone') or person_id = any(ppl));
      delete from sync_inbox where device_id in (select id from devices where label = 'E2ED phone');
      delete from person_sessions where person_id = any(ppl); delete from people where id = any(ppl); delete from devices where label = 'E2ED phone';
    end $$;`);
    await sql(`delete from audit_log where at >= '${t0}'::timestamptz and person_id is null and device_id is null and table_name in ('people','devices')`);
  } catch (e) { console.log('cleanup error', e.message); }
  if (userId) await admin.auth.admin.deleteUser(userId);
}
const pass = results.filter(Boolean).length; console.log(`\n${pass} passed, ${results.length - pass} failed`); process.exit(results.every(Boolean) ? 0 : 1);
