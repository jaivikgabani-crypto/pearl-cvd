// Owner feedback check (01-12-2026): one-tap readings + readings round + End cycle on the reading screen,
// batch by height with auto layout (lowest in centre), per-person rights (laser person has no reading actions; admin rights editor).
// Temporary machines TST03-05 + test people/pieces; everything removed afterwards.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { sql } from './db_apply.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stamp = Date.now(); const email = `ux-${stamp}@test.pearl.local`; const password = `T${stamp}x!`;
const results = []; const check = (name, ok, extra = '') => { results.push(ok); console.log(ok ? 'PASS' : 'FAIL', name, extra); };
let userId, page; const t0 = new Date().toISOString();
const jpeg = 'scripts/.shots/test.jpg';
try {
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (error) throw error; userId = u.user.id;
  await sql(`do $$ declare masma uuid := (select id from sites where code='MASMA'); m3 uuid; m4 uuid; m5 uuid; b3 uuid := gen_random_uuid(); b4 uuid := gen_random_uuid(); c3 uuid := gen_random_uuid(); c4 uuid := gen_random_uuid(); rid uuid := gen_random_uuid(); begin
    insert into machines(code, site_id, capacity_kw, sort_order) values ('TST03', masma, 12, 997) returning id into m3;
    insert into machines(code, site_id, capacity_kw, sort_order) values ('TST04', masma, 12, 998) returning id into m4;
    insert into machines(code, site_id, capacity_kw, sort_order) values ('TST05', masma, 12, 999) returning id into m5;
    insert into devices(auth_user_id, site_id, label) values ('${userId}', masma, 'UX phone');
    insert into people(name, role, home_site_id, pin_hash) values ('UX Operator', 'operator', masma, extensions.crypt('1212', extensions.gen_salt('bf', 6))),
      ('UX Laser', 'laser', masma, extensions.crypt('3434', extensions.gen_salt('bf', 6))), ('UX Admin', 'admin', masma, extensions.crypt('5656', extensions.gen_salt('bf', 6)));
    insert into batches(id, batch_no, machine_id, site_id, seed_size, holder_size, loaded_at, status) values (b3, 'TST03/P99003', m3, masma, 10, 80, now() - interval '50 hours', 'growing'), (b4, 'TST04/P99004', m4, masma, 10, 80, now() - interval '30 hours', 'growing');
    insert into cycles(id, batch_id, machine_id, site_id, cycle_no, input_type, start_at, start_entered_at) values (c3, b3, m3, masma, 1, 'batch', now() - interval '48 hours', now() - interval '48 hours'), (c4, b4, m4, masma, 1, 'batch', now() - interval '28 hours', now() - interval '28 hours');
    update machine_state set state = 'operational', batch_id = b3, cycle_id = c3 where machine_id = m3;
    update machine_state set state = 'operational', batch_id = b4, cycle_id = c4 where machine_id = m4;
    insert into readings(id, machine_id, site_id, cycle_id, record_type, taken_at, power, chamber_set, chamber, plenum_set, plenum, h2) values (gen_random_uuid(), m3, masma, c3, 'hourly', now() - interval '1 hour', 5950, 95, 93, 57.96, 57.75, 500);
    insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status) values (rid, m5, masma, (select id from checklist_templates where name='Machine Cleaning' limit 1), now() - interval '2 hours', now() - interval '1 hour', 'completed');
    update machine_state set state = 'available', checklist_run_id = rid where machine_id = m5;
    insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status)
    select 'UX/SEED/' || g, '19999990' || lpad(g::text, 2, '0'), masma, 1.0 + g / 100.0, 10, 9.5, h, 'available'
    from unnest(array[7.36, 7.31, 7.35, 7.32, 7.34, 7.37, 7.33]) with ordinality as t(h, g);
    insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values ('UX/SEED/99', '1999999099', masma, 1, 10, 9.5, 7.9, 'available');
  end $$;`);

  const browser = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined });
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  page = await ctx.newPage(); page.on('pageerror', (e) => console.log('pageerror', e.message));
  // reading tiles are inputs with the device keyboard (owner 02-12-2026)
  const enterValue = async (label, value) => { await page.getByRole('textbox', { name: label, exact: true }).fill(value); };
  const closePad = async () => {};   // values use the device keyboard now
  const saveOnly = async () => { await closePad(); const only = page.getByRole('button', { name: 'Save only', exact: true });
    if (await only.isVisible()) await only.click(); else await page.getByRole('button', { name: /^Save reading/ }).click(); await pinIfAsked(); };
  let lastPin = '';
  const pinIfAsked = async () => { const box = page.getByRole('textbox', { name: 'PIN', exact: true }).last(); if (await box.waitFor({ timeout: 2500 }).then(() => true, () => false)) { await box.fill(lastPin); await page.waitForTimeout(200); } };   // every save asks for the PIN
  const pin = async (d) => { lastPin = d; await page.getByRole('textbox', { name: 'PIN', exact: true }).last().fill(d);
    await page.getByRole('link', { name: 'More' }).waitFor({ timeout: 15000 }); await page.waitForTimeout(300); };   // signed in (nav shown)
  const syncWait = async () => {
    await page.waitForTimeout(1500); await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForFunction(async () => { const db = await new Promise((ok) => { const r = indexedDB.open('pearl-cvd'); r.onsuccess = () => ok(r.result); });
      const n = await new Promise((ok) => { const g = db.transaction('outbox').objectStore('outbox').index('status').count('pending'); g.onsuccess = () => ok(g.result); });
      db.close(); if (n) window.dispatchEvent(new Event('pearl-sync')); return n === 0; }, null, { timeout: 60000, polling: 1000 });
    await page.waitForTimeout(1000);
  };

  await page.goto('http://localhost:3000/setup');
  await page.getByLabel('Device email').fill(email); await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in device' }).click();
  await page.getByRole('button', { name: /UX Operator/ }).click(); await pin('1212');

  // 1. readings round starts at the machine with no reading (TST04 is most overdue among the test machines... the real floor may have others)
  await page.getByText('Readings round').waitFor();
  await page.goto('http://localhost:3000/machine?code=TST04&do=reading');
  await page.getByRole('textbox', { name: 'Temp', exact: true }).waitFor();
  check('one tap on a running machine opens the reading screen', true);
  check('reading screen = the Running Sheet + H2 only (no other gases while running)', (await page.locator('main .grid input').count()) === 8 && !(await page.getByText(/More values/).isVisible()));
  check('reading screen has an End cycle link', await page.getByRole('button', { name: 'End this cycle →' }).isVisible());
  await enterValue('Power', '5960'); await enterValue('Chamber Act.', '94');
  check('changed tiles show the change against the last value', (await page.getByRole('textbox', { name: 'Power', exact: true }).inputValue()) === '5960' && await page.getByText('changed', { exact: true }).first().isVisible());
  await closePad(); await page.getByText(/Photo inside machine/).click();
  await page.locator('input[type=file]').setInputFiles(jpeg); await page.getByAltText('Photos inside the machine').waitFor();
  await page.screenshot({ path: 'scripts/.shots/ux-1-reading.png', fullPage: true });
  await closePad();
  const nextBtn = page.getByRole('button', { name: /^Save & next:/ });
  const nextLabel = await nextBtn.textContent();
  await nextBtn.click(); await pinIfAsked();
  await page.waitForURL(/do=reading/); await page.waitForTimeout(500);
  const url = page.url(); const nextCode = url.match(/code=([A-Z0-9]+)/)?.[1];
  check('"Save & next" opens the next running machine\'s reading', nextCode && nextCode !== 'TST04' && nextLabel.includes(nextCode), `${nextLabel} → ${nextCode}`);
  await page.goto('http://localhost:3000/machine?code=TST03&do=reading'); await page.getByRole('textbox', { name: 'Temp', exact: true }).waitFor();
  check('values carried over from the last reading (power 5950, chamber set 95)', (await page.getByRole('textbox', { name: 'Power', exact: true }).inputValue()) === '5950' && (await page.getByRole('textbox', { name: 'Chamber Set', exact: true }).inputValue()) === '95');
  await page.getByRole('button', { name: 'End this cycle →' }).click();
  await page.getByText(/^End cycle 1/).waitFor();
  check('End cycle opens from the reading screen', true);
  await page.goto('http://localhost:3000/machine?code=TST03&do=reading'); await page.getByRole('textbox', { name: 'Temp', exact: true }).waitFor();
  await saveOnly();
  check('saving with nothing changed shows a warning first', await page.getByText('Nothing changed since the last reading. Save the same values anyway?').isVisible());
  await page.getByRole('button', { name: 'Save anyway' }).click(); await pinIfAsked(); await page.getByRole('button', { name: /Add reading/ }).waitFor();
  await syncWait();
  const rd = (await sql(`select (select count(*) from readings r join machines m on m.id = r.machine_id where m.code in ('TST03','TST04') and r.taken_at > '${t0}') n,
      (select count(*) from photos where entity_type = 'reading' and entity_id in (select r.id from readings r join machines m on m.id = r.machine_id where m.code = 'TST04')) ph,
      (select power from readings r join machines m on m.id = r.machine_id where m.code = 'TST04' order by taken_at desc limit 1) p4`))[0];
  check('server: 2 new readings, TST04 power 5960 with its photo', Number(rd.n) === 2 && Number(rd.ph) === 1 && Number(rd.p4) === 5960, JSON.stringify(rd));

  // reading copied from the paper sheet later: time on sheet = 40 min ago → stored with that time, marked from_sheet
  await page.goto('http://localhost:3000/machine?code=TST03&do=reading'); await page.getByRole('textbox', { name: 'Temp', exact: true }).waitFor();
  const hm = await page.evaluate(() => { const d = new Date(Date.now() - 40 * 60_000); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; });
  await page.getByRole('button', { name: /Now · change time/ }).click(); await page.getByLabel('Reading time').fill(hm);
  await enterValue('Temp', '918'); await saveOnly(); await page.getByRole('button', { name: /Add reading/ }).waitFor(); await syncWait();
  const sh = (await sql(`select r.source, round(extract(epoch from now() - r.taken_at) / 60) mins, r.temp from readings r join machines m on m.id = r.machine_id where m.code = 'TST03' order by r.created_at desc limit 1`))[0];
  check('reading from the sheet keeps the sheet time (≈40 min ago) and is marked from_sheet', sh.source === 'from_sheet' && Number(sh.mins) >= 39 && Number(sh.mins) <= 42 && Number(sh.temp) === 918, JSON.stringify(sh));

  // growing batches list on the board + batch history inside the machine (owner 02-12-2026)
  await page.goto('http://localhost:3000/batches'); await page.getByRole('heading', { name: 'Batches', exact: true }).waitFor();
  // a stage shows 5 rows until "Show all"; search narrows to the test batches
  await page.getByRole('searchbox', { name: 'Search batches' }).fill('tst0');
  const grow = page.getByRole('region', { name: 'Growing' }); await grow.getByText('TST03/P99003').waitFor();
  const gb = await grow.textContent();
  check('Batches board → Growing lists the test batches with machine, cycle + running time', /TST03\/P99003/.test(gb) && /TST04\/P99004/.test(gb) && /cycle 1/.test(gb) && /\d+ h run/.test(gb), gb.slice(0, 160));
  await page.screenshot({ path: 'scripts/.shots/ux-growing.png', fullPage: true });
  await page.getByRole('searchbox', { name: 'Search batches' }).fill('tst03');
  const only = await page.locator('main ul').allTextContents();
  check('growing batches search: "tst03" shows only TST03', only.join(' ').includes('TST03') && !only.join(' ').includes('TST04'), only.join(' | ').slice(0, 120));
  // tapping a batch card opens the batch details (pieces, height, colour, photos), not the load / start screen
  await page.getByRole('link', { name: /TST03\/P99003/ }).first().click();
  await page.getByRole('heading', { name: 'TST03/P99003' }).waitFor();
  await page.getByText('Total pieces').waitFor();
  const bd = await page.locator('main').textContent();
  check('batch card → batch details page (pieces, height, colour), no load/start button', /Total pieces/.test(bd) && /Height/.test(bd) && /Colour/.test(bd) && !/Load batch|Start cycle/.test(bd), bd.slice(0, 200));
  await page.goto('http://localhost:3000/machine?code=TST03'); await page.getByRole('button', { name: /Batch history · TST03/ }).click();
  check('machine page → Batch history shows the batch (opens Result sheet)', await page.getByRole('link', { name: /TST03\/P99003/ }).waitFor({ timeout: 15000 }).then(() => true, () => false));

  // 2. batch by height: range 7.30–7.40 shows exactly the 7 test seeds; auto-arrange puts the lowest in cell 1 (centre)
  // movable batches (owner 03-12-2026): the batch is made in the Batches area, without a machine
  await page.goto('http://localhost:3000/batches'); await page.getByRole('button', { name: 'Make a batch' }).click();
  await page.getByRole('heading', { name: 'Make a batch' }).waitFor();
  await page.getByRole('textbox', { name: /^Height from/ }).fill('7.30'); await page.getByRole('textbox', { name: /^to/ }).fill('7.40');
  await page.getByText(/^\d+ available/).waitFor();
  const listed = await page.locator('ul li label').allTextContents();
  const ux = listed.filter((t) => /UX\/SEED\//.test(t));
  check('height filter: all 7 test seeds of 7.31–7.37 shown, the 7.9 mm one not', ux.length === 7 && !listed.some((t) => t.includes('UX/SEED/99')), `${listed.length} listed, ${ux.length} test`);
  for (const lab of await page.locator('ul li label').filter({ hasText: 'UX/SEED/' }).all()) await lab.locator('input[type=checkbox]').check();
  await page.getByRole('button', { name: /^Auto-arrange 7 pcs/ }).click();
  const c1 = await page.getByRole('gridcell', { name: /^Cell 1 / }).getAttribute('aria-label');
  check('auto-arrange: cell 1 holds the lowest seed (7.31 → UX/SEED/2)', /UX\/SEED\/2$/.test(c1 ?? ''), c1);
  await page.screenshot({ path: 'scripts/.shots/ux-2-layout.png', fullPage: true });
  await page.getByRole('button', { name: /Save batch \(7 pcs\)/ }).click(); await pinIfAsked();
  await page.getByRole('region', { name: 'Layout' }).getByText(/no\. on sync/).first().waitFor();
  check('made batch is listed under Layout (number on sync) with "Start on a machine"', await page.getByRole('region', { name: 'Layout' }).getByRole('link', { name: 'Start on a machine →' }).first().isVisible());
  await syncWait();
  const nb = (await sql(`select b.id, b.batch_no, b.machine_id from batches b where b.id in (select batch_id from batch_cells bc join seeds s on s.id = bc.seed_id where s.seed_no like 'UX/SEED/%')`))[0];
  check('server: batch made without a machine, number P + running number', nb && /^P[1-9]\d{3,}$/.test(nb.batch_no) && nb.machine_id === null, JSON.stringify(nb));
  await page.reload(); await page.getByRole('listitem', { name: `${nb.batch_no} · Layout` }).getByRole('link', { name: 'Start on a machine →' }).click();
  await page.getByRole('heading', { name: nb.batch_no }).waitFor();
  await page.getByText('Start on a machine').waitFor();
  await page.screenshot({ path: 'scripts/.shots/ux-batch-waiting.png', fullPage: true });
  await page.getByRole('link', { name: 'TST05', exact: true }).click();
  await page.getByRole('heading', { name: /Start cycle 1/ }).waitFor();
  await page.locator('input[type=file]').setInputFiles('scripts/.shots/test.jpg'); await page.getByAltText('Plotting / layout photo').waitFor();
  await page.getByRole('button', { name: 'Start cycle · sign with PIN' }).click(); await pin(lastPin);
  await page.getByRole('button', { name: /Add reading/ }).waitFor();
  await syncWait();
  const st = (await sql(`select b.batch_no, m.code, ms.state from batches b join machines m on m.id = b.machine_id join machine_state ms on ms.machine_id = m.id where b.id = '${nb.id}'`))[0];
  check('started on TST05: batch keeps its simple number (no machine code), machine running', st && st.batch_no === nb.batch_no && st.state === 'operational', JSON.stringify(st));
  const lay = await sql(`select bc.cell_no, s.height from batch_cells bc join seeds s on s.id = bc.seed_id join batches b on b.id = bc.batch_id join machines m on m.id = b.machine_id where m.code = 'TST05' order by bc.cell_no`);
  check('server: batch saved, heights rise from cell 1 outward', lay.length === 7 && lay.every((r, i) => i === 0 || Number(r.height) >= Number(lay[i - 1].height)), lay.map((r) => r.height).join(','));

  // 3. laser person: running machine opens the machine page (no reading right), no Admin tab
  await page.getByRole('button', { name: /Switch person/ }).first().click();
  await page.getByRole('button', { name: /UX Laser/ }).click(); await pin('3434');
  check('laser person: no Admin tab, has Laser tab', !(await (async () => { await page.getByRole('link', { name: 'More' }).click(); await page.getByRole('heading', { name: 'More' }).waitFor(); return page.getByRole('link', { name: /^Admin/ }).isVisible(); })()) && await page.getByRole('link', { name: 'Laser' }).isVisible());
  await page.goto('http://localhost:3000/machine?code=TST03');
  await page.getByText(/no actions here/).waitFor();
  check('laser person sees the machine but no reading / end actions', !(await page.getByRole('button', { name: /Add reading/ }).isVisible()));

  // 4. admin gives the laser person the reading right in the rights editor
  await page.getByRole('button', { name: /Switch person/ }).first().click();
  await page.getByRole('button', { name: /UX Admin/ }).click(); await pin('5656');
  await page.getByRole('link', { name: 'More' }).click(); await page.getByRole('heading', { name: 'More' }).waitFor(); await page.getByRole('link', { name: /^Admin/ }).click();
  await page.locator('li').filter({ hasText: 'UX Laser' }).getByRole('button', { name: 'Rights' }).click();
  await page.getByRole('button', { name: /^Add readings: off/ }).click();
  await page.getByRole('button', { name: /^Add readings: on/ }).waitFor();
  await page.screenshot({ path: 'scripts/.shots/ux-3-rights.png', fullPage: true });
  const pp = await sql(`select allowed from person_permissions pp join people p on p.id = pp.person_id where p.name = 'UX Laser' and pp.code = 'floor.reading'`);
  check('rights editor stores the override (laser person may now add readings)', pp.length === 1 && pp[0].allowed === true);
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: /Switch person/ }).first().click();
  await page.getByRole('button', { name: /UX Laser/ }).click(); await pin('3434');
  await page.goto('http://localhost:3000/machine?code=TST03');
  await page.getByRole('button', { name: /Add reading/ }).waitFor({ timeout: 15000 });
  check('after the change the laser person can add readings', true);

  await page.goto('http://localhost:3000/help'); await page.getByRole('heading', { name: 'Help' }).waitFor();
  check('help shows only allowed tasks (laser person sees laser steps, not purchases)', await page.getByText('Send to laser').isVisible() && !(await page.getByText('Buy seeds and print labels').isVisible()));
  await browser.close();
} catch (e) { check('run', false, e.message.split('\n')[0]); await page?.screenshot({ path: 'scripts/.shots/ux-fail.png', fullPage: true }).catch(() => {}); }
finally {
  try {
    await sql(`do $$ declare ms uuid[] := array(select id from machines where code in ('TST03','TST04','TST05')); ppl uuid[] := array(select id from people where name like 'UX %'); begin
      delete from audit_log where at >= '${t0}'::timestamptz and (device_id in (select id from devices where label='UX phone') or person_id = any(ppl));
      delete from photos where entity_type = 'reading' and entity_id in (select id from readings where machine_id = any(ms));
      delete from photos where entity_type = 'cycle' and entity_id in (select id from cycles where machine_id = any(ms));
      update batches set machine_id = ms[3] where machine_id is null and id in (select batch_id from batch_cells bc join seeds s on s.id = bc.seed_id where s.seed_no like 'UX/%');
      delete from readings where machine_id = any(ms);
      delete from piece_events where piece_id in (select id from seeds where seed_no like 'UX/%');
      delete from cycle_cell_heights where cycle_id in (select id from cycles where machine_id = any(ms));
      delete from batch_cells where batch_id in (select id from batches where machine_id = any(ms));
      delete from batch_molies where batch_id in (select id from batches where machine_id = any(ms));
      delete from cycles where machine_id = any(ms); delete from batches where machine_id = any(ms);
      delete from seeds where seed_no like 'UX/%';
      delete from checklist_run_steps where run_id in (select id from checklist_runs where machine_id = any(ms)); delete from checklist_runs where machine_id = any(ms);
      delete from machine_state_log where machine_id = any(ms); delete from machine_state where machine_id = any(ms); delete from machines where id = any(ms);
      delete from sync_inbox where device_id in (select id from devices where label = 'UX phone');
      delete from person_permissions where person_id = any(ppl);
      delete from person_sessions where person_id = any(ppl); delete from people where id = any(ppl); delete from devices where label = 'UX phone';
    end $$;`);
    await sql(`delete from audit_log where at >= '${t0}'::timestamptz and person_id is null and device_id is null and table_name in ('machines','seeds','batches','batch_cells','cycles','readings','photos','checklist_runs','people','devices','person_permissions')`);
    await sql(`update number_sequences set last_value = (select coalesce(max(substring(batch_no from 'P(\\d+)$')::int), 335) from batches where batch_no !~ '^(TST|E2E)') where kind = 'batch_no' and scope = ''`);
  } catch (e) { console.log('cleanup error', e.message); }
  if (userId) await admin.auth.admin.deleteUser(userId);
  const f = results.filter((x) => !x).length; console.log(`\n${results.length - f} passed, ${f} failed`); process.exit(f ? 1 : 0);
}
