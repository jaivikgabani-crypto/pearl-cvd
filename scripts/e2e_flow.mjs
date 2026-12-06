// Flow board (owner 05-12-2026): Batches shows every batch in its stage (layout → ready → growing → ended → laser → polish →
// next cycle, final) with its wait time and one next-step button. Read-only on real data; uses a temporary device / person
// E2ES …; removes them.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { sql } from './db_apply.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stamp = Date.now(); const email = `e2es-${stamp}@test.pearl.local`; const password = `T${stamp}x!`;
const STAGE_ORDER = ['Growing', 'Cycle ended', 'At laser', 'Lasered', 'At polish', 'Polished', 'Layout', 'Ready to start', 'Final'];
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

  // 1. phone: stage chips, sections, cards with a next step
  await page.goto('http://localhost:3000/batches'); await page.getByRole('heading', { name: 'Batches', exact: true }).waitFor();
  const nav = page.getByRole('navigation', { name: 'Stages' }); await nav.waitFor();
  const chips = await nav.getByRole('button').allTextContents();
  check('stage chips only for stages with batches, each with its count', chips.length >= 2 && chips.length <= 10 && /^All/.test(chips[0]) && chips.every((c) => /[1-9]\d*$/.test(c)), chips.join(' | '));
  const db = (await sql(`select count(*)::int n from machine_state ms join machines m on m.id = ms.machine_id join sites s on s.id = m.site_id where s.code = 'MASMA' and ms.state = 'operational' and ms.cycle_id is not null`))[0].n;
  const growN = Number((chips.find((c) => c.startsWith('Growing')) ?? '').replace(/\D/g, ''));
  check('Growing count = running cycles in the database', growN === db, `${growN} vs ${db}`);
  const items = page.locator('main section li, main details li');
  const n = await items.count(); let withAction = 0;
  for (let i = 0; i < n; i++) if (await items.nth(i).locator('a').count() >= 2) withAction++;
  check('every card has its next-step button', n > 0 && withAction === n, `${withAction}/${n}`);
  const ages = await items.allTextContents();
  const oldN = await page.locator('main details li').count();
  const oldTxt = oldN ? await page.locator('main details li').allTextContents() : [];
  check('batches idle over 30 days fold into "Old, not closed"', oldTxt.every((t) => /waiting (\d+) days/.test(t) && Number(t.match(/waiting (\d+) days/)[1]) >= 30), `${oldN} old`);
  check('cards show wait time or run hours', ages.every((t) => /waiting \d+ (min|h|days)|\d+ h run/.test(t) || !/waiting|run/.test(t)) && ages.some((t) => /h run|waiting/.test(t)), ages.slice(0, 2).join(' | ').slice(0, 160));
  await page.screenshot({ path: 'scripts/.shots/flow-phone.png', fullPage: true });
  // top bar hides while scrolling down, comes back on scroll up (owner 06-12-2026)
  const barTop = async () => (await page.locator('header').first().boundingBox())?.y ?? 0;
  await page.mouse.wheel(0, 900); await page.waitForTimeout(700); const down = await barTop();
  await page.mouse.wheel(0, -200); await page.waitForTimeout(700); const up = await barTop();
  check('top bar hides on scroll down and comes back on scroll up', down < -40 && up > -2, `${Math.round(down)} → ${Math.round(up)}`);
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(400);
  // 2. chip tap scrolls to its stage; search filters
  const firstFull = STAGE_ORDER.find((k) => chips.some((c) => c.startsWith(k) && !/ 0$/.test(c) && !c.endsWith('0')));
  if (firstFull) {
    await page.mouse.wheel(0, 1500); await page.waitForTimeout(700);
    const nb = await nav.boundingBox();
    check('stage buttons stay at the top while scrolling (under the hidden top bar)', nb && nb.y >= -1 && nb.y < 10, JSON.stringify(nb && Math.round(nb.y)));
    await nav.getByRole('button', { name: new RegExp(`^${firstFull}`) }).click(); await page.waitForTimeout(1200);
    const regs = await page.locator('main section[aria-label]').evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => e.getAttribute('aria-label')));
    const top = (await page.getByRole('region', { name: firstFull }).boundingBox())?.y ?? 9999; const nb2 = await nav.boundingBox();
    check(`tap "${firstFull}" shows only that stage, right under the stage buttons`, regs.length === 1 && regs[0] === firstFull && nb2 && top - (nb2.y + nb2.height) < 30 && top < 400, `${regs.join(',')} at ${Math.round(top)}, buttons end ${nb2 && Math.round(nb2.y + nb2.height)}`);
    await page.screenshot({ path: 'scripts/.shots/flow-one-stage.png' });
    await nav.getByRole('button', { name: /^All/ }).click(); await page.waitForTimeout(800);
    const regs2 = await page.locator('main section[aria-label]').evaluateAll((els) => els.filter((e) => e.offsetParent !== null).length);
    check('"All" shows every stage again', regs2 > 1, String(regs2));
  }
  const one = (await page.locator('main section li b').first().textContent()).trim();
  await page.getByRole('searchbox', { name: 'Search batches' }).fill(one);
  const left = await page.locator('main section li b').allTextContents();
  check(`search "${one}" keeps only matching cards`, left.length >= 1 && left.every((t) => t.includes(one)), left.join(', '));
  await page.getByRole('searchbox', { name: 'Search batches' }).fill('zzz-none');
  check('no match → message', await page.getByText(/No batch matches/).isVisible());
  // 3. laptop: stages as columns
  const p2 = page; await p2.setViewportSize({ width: 1440, height: 900 }); await p2.goto('http://localhost:3000/batches'); await p2.getByRole('navigation', { name: 'Stages' }).waitFor();
  await p2.waitForTimeout(1500);
  const boxes = await Promise.all(['Ready to start', 'Growing'].map(async (k) => p2.getByRole('region', { name: k }).boundingBox()));
  check('laptop: stages side by side as columns', boxes[0] && boxes[1] && Math.abs(boxes[0].y - boxes[1].y) < 5 && boxes[1].x > boxes[0].x, JSON.stringify(boxes.map((b) => b && [Math.round(b.x), Math.round(b.y)])));
  await p2.screenshot({ path: 'scripts/.shots/flow-laptop.png' });
  await browser.close();
} catch (e) { console.log('ERROR', e.message); results.push(false); if (page) await page.screenshot({ path: 'scripts/.shots/flow-error.png', fullPage: true }).catch(() => {}); }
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
