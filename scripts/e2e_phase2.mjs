// Phase 2 "done" check: a full machine cycle on a phone viewport in airplane mode, then back online → everything syncs.
// Uses a temporary machine TST01 + TEST device/people; restores everything afterwards (rows, piece statuses, number sequences, photos).
// Needs: production server on :3000, .env.local, SUPABASE_PROJECT_REF (Management API token via proxy).
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { sql } from './db_apply.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stamp = Date.now(); const email = `e2e2-${stamp}@test.pearl.local`; const password = `T${stamp}x!`;
const results = []; const check = (name, ok, extra = '') => { results.push(ok); console.log(ok ? 'PASS' : 'FAIL', name, extra); };
const shot = (page, n) => page.screenshot({ path: `scripts/.shots/p2-${n}.png` });
let page, extraSeed, userId, seqBefore, seeds, devId;
const t0 = new Date().toISOString();

// a small valid JPEG for the camera input
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
fs.writeFileSync('scripts/.shots/test.jpg', jpeg);

try {
  seqBefore = await sql(`select kind, last_value from number_sequences where kind in ('batch_no','chocolate_no','barcode_chocolate')`);
  seeds = await sql(`select id, seed_no, weight, width from seeds where status='available' and site_id=(select id from sites where code='MASMA') and width is not null and weight is not null order by seed_no desc limit 4`);
  extraSeed = seeds.pop();   // added at the re-growth (Add pcs)
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (error) throw error; userId = u.user.id;
  const r = await sql(`insert into machines(code, site_id, area_id, capacity_kw, sort_order) select 'TST01', id, (select id from areas where name='1st Floor'), 12, 999 from sites where code='MASMA';
    insert into devices(auth_user_id, site_id, label) select '${userId}', id, 'E2E2 phone' from sites where code='MASMA' returning id`);
  devId = r[0].id;
  await sql(`insert into people(name, role, home_site_id, pin_hash) select 'E2E2 Operator', 'operator', id, extensions.crypt('2468', extensions.gen_salt('bf', 6)) from sites where code='MASMA'`);

  const browser = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined });
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  // reading tiles are inputs with the device keyboard (owner 02-12-2026)
  const enterValue = async (label, value) => { await page.getByRole('textbox', { name: label, exact: true }).fill(value); };
  const closePad = async () => {};   // values use the device keyboard now
  const saveOnly = async () => { await closePad(); const only = page.getByRole('button', { name: 'Save only', exact: true });
    if (await only.isVisible()) await only.click(); else await page.getByRole('button', { name: /^Save reading/ }).click(); await pinIfAsked(); };
  let lastPin = '';
  const pinIfAsked = async () => { const box = page.getByRole('textbox', { name: 'PIN', exact: true }).last(); if (await box.waitFor({ timeout: 2500 }).then(() => true, () => false)) { await box.fill(lastPin); await page.waitForTimeout(200); } };   // every save asks for the PIN
  const pin = async (d) => { lastPin = d; const box = page.getByRole('textbox', { name: 'PIN', exact: true }).last(); await box.waitFor(); await box.fill(d); await page.waitForTimeout(150); };   // device keyboard (no on-screen keypad)

  // ── online: sign in, cache the floor + piece list ──
  await page.goto('http://localhost:3000/setup');
  await page.getByLabel('Device email').fill(email); await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in device' }).click();
  await page.getByRole('button', { name: /E2E2 Operator/ }).click(); await pin('2468');
  await page.getByText('TST01', { exact: true }).waitFor();
  await page.goto('http://localhost:3000/machine?code=TST01'); await page.getByRole('button', { name: /Cleaning checklist/ }).waitFor();
  await page.waitForFunction(async () => { const r = indexedDB.open('pearl-cvd'); return await new Promise((ok) => { r.onsuccess = () => { const tx = r.result.transaction('kv'); const g = tx.objectStore('kv').get('pieces'); g.onsuccess = () => ok(!!g.result); }; }); }, null, { timeout: 30000 });
  await page.waitForTimeout(1500);

  // ── airplane mode from here ──
  await ctx.setOffline(true);
  await page.reload(); await page.getByRole('button', { name: /Cleaning checklist/ }).waitFor();
  check('machine page opens offline', true);

  // 1. Cleaning checklist: 8 steps, each signed with PIN
  await page.getByRole('button', { name: /Cleaning checklist/ }).click();
  for (let i = 1; i <= 8; i++) {
    await page.locator('ol li button').filter({ hasText: /./ }).nth(i - 1).click();
    if (i === 7) await page.getByRole('textbox', { name: /^Leak rate/ }).fill('2.5');   // Pre leak rate value (Main sheet)
    await page.getByRole('button', { name: 'Done · sign with PIN' }).click();
    await page.getByRole('button', { name: /\(me\)/ }).click(); await pin('2468');
    await page.locator('ol li').nth(i - 1).getByText('✓').waitFor();
    if (i === 1) check('small toast: "Step 1 signed"', await page.getByRole('status').filter({ hasText: 'Step 1 signed' }).isVisible());
  }
  await page.getByText('All steps done').waitFor();
  check('8-step checklist signed offline → available', true);
  await page.getByRole('button', { name: 'Continue' }).click();

  // 2. Load batch: 3 seeds in the round grid
  await page.getByRole('button', { name: /Make a new batch here/ }).click();
  const spots = [['4', '4'], ['4', '5'], ['5', '4']];
  for (let i = 0; i < 3; i++) {
    await page.getByRole('gridcell', { name: `Empty r${spots[i][0]} c${spots[i][1]}` }).click();
    await page.getByRole('textbox', { name: 'Search pieces' }).fill(seeds[i].seed_no);
    await page.getByRole('button', { name: new RegExp(seeds[i].seed_no.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')) }).click();
  }
  await page.getByText('More details (optional)').click();
  await page.getByRole('textbox', { name: /^Seed make/ }).fill('MSV'); await page.getByRole('textbox', { name: /^Treatment time/ }).fill('11:04');
  await shot(page, '1-grid');
  await page.getByRole('button', { name: /Save batch \(3 pcs\)/ }).click(); await pinIfAsked();
  await page.getByText(/number on sync/).first().waitFor();
  check('batch loaded offline (number pending sync)', true);

  // 3. Start cycle 1 (back-dated 209.55 h → late reason), plotting photo, PIN
  await page.getByRole('button', { name: /Start cycle 1/ }).click();
  const startLocal = new Date(Date.now() - 209.55 * 3600e3);
  const pad = (n) => String(n).padStart(2, '0');
  const local = `${startLocal.getFullYear()}-${pad(startLocal.getMonth() + 1)}-${pad(startLocal.getDate())}T${pad(startLocal.getHours())}:${pad(startLocal.getMinutes())}`;
  await page.locator('input[type=datetime-local]').fill(local);
  await page.getByText(/min after start: reason/).waitFor();
  await page.locator('input[type=file]').setInputFiles('scripts/.shots/test.jpg');
  await page.getByAltText('Plotting / layout photo').waitFor();
  check('start: pcs, average height and weight worked out from the cells', /3 pcs · avg height [\d.]+ mm · [\d.]+ ct/.test(await page.getByLabel('Pieces summary').textContent()));
  await page.getByText(/^More details \(run no/).click();
  await page.getByLabel('Microscope checked by').selectOption({ label: 'E2E2 Operator' });
  await page.getByRole('button', { name: 'Start cycle · sign with PIN' }).click(); await pin('2468');
  const renCard = page.getByRole('alertdialog', { name: /New batch number/ }).waitFor({ timeout: 60000 }).then(async () => page.getByRole('alertdialog', { name: /New batch number/ }).innerText().catch(() => 'seen'), () => '');
  await page.getByRole('button', { name: /Add reading/ }).waitFor();
  check('cycle started offline with photo + late reason', true);

  // 4. Reading
  await page.getByRole('button', { name: /Add reading/ }).click();
  await enterValue('Power', '5200'); await enterValue('Chamber Act.', '93');
  await saveOnly();
  await page.getByText(/last reading \d+ min ago/).first().waitFor();

  // board tile shows Running offline
  await page.goto('http://localhost:3000/machines').catch(() => {});
  await page.getByText('TST01', { exact: true }).waitFor();
  const tile = await page.getByRole('link', { name: /TST01/ }).textContent();
  check('board shows TST01 running offline', /Running/.test(tile ?? ''), tile);
  await shot(page, '2-board-offline');
  await page.getByRole('link', { name: /TST01/ }).click();

  // 5. End cycle: heights 2.5/2.7/2.6 → 7.64 µm/h live, chocolate, result photo, PIN
  await page.getByRole('button', { name: 'End this cycle →' }).click();   // a running machine opens on the reading screen
  await page.getByLabel('End reason').selectOption({ label: 'Duration Completed' });
  await page.getByRole('button', { name: /^Chocolate/ }).click();   // how it came out: joined into one chocolate
  // one piece at a time (owner 05-12-2026): type the height, Enter moves to the next cell; final = start + growth
  const typed = [];
  for (let i = 0; i < 3; i++) {
    const box = page.getByLabel(new RegExp(`^Final height cell ${i + 1}$`)); await box.waitFor();
    const st = Number((await page.getByLabel('Final heights').getByText(/^start /).first().textContent()).match(/start ([\d.]+)/)[1]);
    typed.push(Number((st + [1.5, 1.7, 1.6][i]).toFixed(2))); await box.fill(typed[i].toFixed(2)); await box.press('Enter');
  }
  check('height entry: 3 of 3 done, map shows the values', await page.getByText('3 of 3 done').isVisible());
  await page.getByRole('textbox', { name: /^Weight/ }).fill('31.25');
  const avgH = (Math.round((typed.reduce((a, v) => a + v, 0) / 3) * 100) / 100).toFixed(2);
  const chH = await page.getByLabel('Chocolate height').textContent();
  check(`chocolate height = average of the 3 cell heights (${avgH} mm), not typed`, chH.includes(avgH) && chH.includes('average of 3 of 3 cells')
    && !(await page.getByRole('textbox', { name: /^Height/ }).count()), chH);
  globalThis.avgH = avgH;
  await page.getByText('More details (post leak rate)').click();
  await page.getByRole('textbox', { name: /^Post leak rate/ }).fill('3.1');
  await page.locator('input[type=file]').setInputFiles('scripts/.shots/test.jpg');
  await page.getByAltText('Result photo').waitFor();
  const live = await page.getByLabel('Live results').textContent();
  check('live growth rate shows 7.6x µm/h before saving', /7\.6[0-5] µm\/h/.test(live ?? ''), live);   // run hours follow the clock: 7.63–7.64
  await shot(page, '3-end-live');
  await page.getByRole('button', { name: 'End cycle · sign with PIN' }).click(); await pin('2468');
  const card = page.getByRole('alertdialog', { name: /Cycle ended/ });
  check('big save card (offline, survives the reload): "Cycle ended · 3 heights saved"', await card.waitFor({ timeout: 4000 }).then(() => card.getByText(/3 heights saved/).isVisible(), () => false));
  check('hand-off: the card asks "Send the chocolate to laser now?" and stays until answered', await card.getByRole('link', { name: 'Send to laser now' }).isVisible()
    && await card.getByText('Send the chocolate to laser now?').isVisible() && (await page.waitForTimeout(3200), await card.isVisible()));
  await card.getByRole('button', { name: 'Later' }).click();
  await page.getByRole('button', { name: /Cleaning checklist/ }).waitFor();
  check('cycle ended offline → prep needed', true);

  const badge = await page.getByLabel('Sync status').textContent();
  const waiting = Number(badge.match(/(\d+) waiting/)?.[1]);
  check('13 entries waiting while offline', waiting === 13, badge);
  await shot(page, '4-offline-waiting');

  // ── back online ──
  await ctx.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.getByLabel('Sync status').getByText('Synced').waitFor({ timeout: 60000 });
  check('back online → Synced', true);

  const ms = (await sql(`select b.seed_make, b.separation, b.treatment_time, c.microscope_by_name, c.post_leak_rate,
      (select rs.value from checklist_run_steps rs join checklist_runs r on r.id = rs.run_id where r.machine_id = m.id and rs.step_no = 7) leak
    from machines m join batches b on b.machine_id = m.id join cycles c on c.batch_id = b.id where m.code = 'TST01'`))[0];
  const chs = (await sql(`select ch.height from chocolates ch join cycles c on c.output_chocolate_id = ch.id join machines m on m.id = c.machine_id where m.code = 'TST01' order by c.end_at desc limit 1`))[0];
  check('server: chocolate height saved as the average', Number(chs?.height).toFixed(2) === globalThis.avgH, JSON.stringify(chs));
  check('server: Main sheet fields saved (seed make, treatment, microscope by, pre/post leak rate)', ms.seed_make === 'MSV' && ms.treatment_time === '11:04'
    && ms.microscope_by_name === 'E2E2 Operator' && Number(ms.post_leak_rate) === 3.1 && Number(ms.leak) === 2.5, JSON.stringify(ms));
  const db = (await sql(`select ms.state, b.batch_no, b.total_pieces, c.status cstatus, c.run_hours, c.net_height, c.avg_growth_rate, c.mkb_pct, c.late_start_reason,
      ch.chocolate_no, (select count(*) from readings where machine_id = m.id) readings,
      (select count(*) from checklist_run_steps rs join checklist_runs r on r.id = rs.run_id where r.machine_id = m.id) steps,
      (select count(*) from photos where entity_id = c.id) photos,
      (select count(*) from sync_inbox where device_id = '${devId}' and status <> 'applied') conflicts,
      (select string_agg(status, ',') from seeds where id in (${seeds.map((s) => `'${s.id}'`).join(',')})) seed_status
    from machines m join machine_state ms on ms.machine_id = m.id join batches b on b.machine_id = m.id join cycles c on c.batch_id = b.id
    left join chocolates ch on ch.id = c.output_chocolate_id where m.code = 'TST01'`))[0];
  console.log(db);
  const expMkb = Math.round(1.6 * 100 / Math.max(...seeds.map((s) => Number(s.width))) * 100) / 100;
  check('server: batch numbered after Kodllin + 3 pieces', /^P[1-9]\d{3,}$/.test(db.batch_no) && db.total_pieces === 3);
  check('server: 8 checklist steps, 1 reading, 2 photos, 0 conflicts', db.steps == 8 && db.readings == 1 && db.photos == 2 && db.conflicts == 0, `${db.steps}/${db.readings}/${db.photos}/${db.conflicts}`);
  check('server: metrics 209.55 h, 1.60 mm, 7.64 µm/h, MKB as formula', Number(db.run_hours) >= 209.5 && Number(db.net_height) === 1.6 && Number(db.avg_growth_rate) >= 7.6 && Number(db.avg_growth_rate) <= 7.65 && Number(db.mkb_pct) === expMkb,
        `${db.run_hours} ${db.net_height} ${db.avg_growth_rate} ${db.mkb_pct} (exp ${expMkb})`);
  check('server: late reason + chocolate + state prep_needed + seeds in batch', db.late_start_reason === 'Entered late' && /^CH_\d+$/.test(db.chocolate_no) && db.state === 'prep_needed' && db.seed_status === 'in_batch,in_batch,in_batch');
  const { data: files } = await admin.storage.from('photos').list(`MASMA/${new Date().getFullYear()}/${String(new Date().getMonth() + 1).padStart(2, '0')}`, { limit: 1000 });
  const photoPaths = (await sql(`select storage_path from photos p join cycles c on c.id = p.entity_id join machines m on m.id = c.machine_id where m.code='TST01'`)).map((r) => r.storage_path);
  check('photos are in storage', photoPaths.every((p) => files?.some((f) => p.endsWith(f.name))), photoPaths.join(','));

  // hand-off link "Send to laser now" (/laser?batch=…&end=…) opens Issue with this cycle's chocolate already picked
  { const back = page.url(); const e = (await sql(`select c.end_at from cycles c join machines m on m.id = c.machine_id where m.code = 'TST01' order by c.end_at desc limit 1`))[0];
    await page.goto(`http://localhost:3000/laser?batch=${encodeURIComponent(db.batch_no)}&end=${encodeURIComponent(new Date(e.end_at).toISOString())}`);
    check('hand-off: "Send to laser now" opens Issue with the new chocolate picked', await page.getByRole('button', { name: /Issue 1 pcs/ }).waitFor({ timeout: 20000 }).then(() => true, () => false));
    await page.goto(back); }

  // 6. re-growth (cycle 2): checklist again, then hold cell 2 (Defect) and add a seed in a free spot → Run pcs 3
  await page.getByRole('button', { name: /Cleaning checklist/ }).click();
  for (let i = 1; i <= 8; i++) {
    await page.locator('ol li button').filter({ hasText: /./ }).nth(i - 1).click();
    await page.getByRole('button', { name: 'Done · sign with PIN' }).click();
    await page.getByRole('button', { name: /\(me\)/ }).click(); await pin('2468');
    await page.locator('ol li').nth(i - 1).getByText('✓').waitFor();
  }
  // online the screen may already be back on the machine page once the last step syncs
  await page.getByRole('button', { name: /^Continue$|Start cycle/ }).first().waitFor();
  if (await page.getByRole('button', { name: 'Continue', exact: true }).isVisible()) await page.getByRole('button', { name: 'Continue', exact: true }).click();
  // the machine was freed at the end; its batch waits and is picked again (the one last run here is picked by default)
  await page.getByRole('button', { name: /Start cycle 2|Start cycle · pick a batch/ }).click();
  await page.getByRole('heading', { name: /Start cycle 2/ }).waitFor();
  await page.getByRole('button', { name: 'Cell 2', exact: true }).click(); await page.getByRole('dialog', { name: 'Hold piece' }).getByRole('button', { name: 'Defect' }).click();
  await page.getByRole('button', { name: /^Free r/ }).first().click();
  await page.getByRole('textbox', { name: 'Search pieces' }).fill(extraSeed.seed_no);
  await page.getByRole('button', { name: new RegExp(extraSeed.seed_no.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')) }).click();
  check('re-growth screen: Hold 1 · Add 1 · Run pcs 3', /Hold 1 · Add 1 · Run pcs 3/.test(await page.locator('section').filter({ hasText: 'Pieces this run' }).textContent()));
  check('re-growth screen: note that the batch gets a new batch number', await page.getByRole('note').filter({ hasText: 'new batch number' }).isVisible());
  await shot(page, '5-regrowth-hold-add');
  await page.locator('input[type=file]').setInputFiles('scripts/.shots/test.jpg'); await page.getByAltText('Plotting / layout photo').waitFor();
  await page.getByRole('button', { name: 'Start cycle · sign with PIN' }).click(); await pin('2468');
  await page.getByRole('button', { name: /Add reading/ }).waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.getByLabel('Sync status').getByText('Synced').waitFor({ timeout: 60000 }); await page.waitForTimeout(1500);
  const ha = (await sql(`select (select hold_reason from batch_cells bc where bc.batch_id = b.id and bc.cell_no = 2 and bc.held_at_cycle = 2) held,
      (select count(*) from batch_cells bc where bc.batch_id = b.id and bc.added_at_cycle = 2 and bc.seed_id = '${extraSeed.id}') added,
      (select count(*) from cycle_cell_heights h join cycles c on c.id = h.cycle_id where c.batch_id = b.id and c.cycle_no = 2) run_pcs,
      (select count(*) from sync_inbox where device_id = '${devId}' and status <> 'applied') conflicts
    from batches b join machines m on m.id = b.machine_id where m.code = 'TST01'`))[0];
  const rn = (await sql(`select b.batch_no, b.former_nos from batches b join machines m on m.id = b.machine_id where m.code = 'TST01'`))[0];
  const cardTxt = await renCard;
  check('pieces changed → new batch number; old one kept with cycle 1', rn.batch_no !== db.batch_no && /^P\d+$/.test(rn.batch_no) && rn.former_nos?.[0]?.no === db.batch_no
    && rn.former_nos[0].from_cycle === 1 && rn.former_nos[0].to_cycle === 1, JSON.stringify(rn));
  check('big card after sync: "New batch number" old → new', cardTxt.includes(rn.batch_no) && cardTxt.includes(db.batch_no), cardTxt.replace(/\n/g, ' '));
  check('server: cell 2 held (Defect), new seed added at cycle 2, run pcs 3, no conflicts', ha.held === 'Defect' && Number(ha.added) === 1 && Number(ha.run_pcs) === 3 && Number(ha.conflicts) === 0, JSON.stringify(ha));
  await page.goto('http://localhost:3000/machine?code=TST01');
  check('machine page shows the plotting photo of the running cycle (tap to open)', await page.getByRole('button', { name: 'Open Plotting photo TST01' }).waitFor({ timeout: 20000 }).then(() => true, () => false));
  await browser.close();
} catch (e) { check('run', false, e.message.split('\n').slice(0, 3).join(' | ')); await page?.screenshot({ path: 'scripts/.shots/p2-fail.png', fullPage: true }).catch(() => {}); }
finally {
  try {
    const paths = (await sql(`select storage_path from photos where entity_id in (select id from cycles where machine_id = (select id from machines where code='TST01'))`)).map((r) => r.storage_path);
    if (paths.length) await admin.storage.from('photos').remove(paths);
    await sql(`do $$ declare mid uuid := (select id from machines where code='TST01'); begin
      if mid is null then return; end if;
      -- only audit rows from the test device/people, or written by this cleanup (no device, no person) on test tables
      delete from audit_log where at >= '${t0}'::timestamptz and (device_id in (select id from devices where label = 'E2E2 phone')
        or person_id in (select id from people where name like 'E2E2 %')
        or (person_id is null and device_id is null and table_name in ('machines','seeds','molies','chocolates','cycles','batches','batch_cells',
            'checklist_runs','checklist_run_steps','readings','photos','people','devices')));
      delete from photos where entity_id in (select id from cycles where machine_id = mid) or entity_id = mid;
      delete from readings where machine_id = mid;
      update cycles set output_chocolate_id = null, input_chocolate_id = null where machine_id = mid;
      delete from cycle_cell_heights where cycle_id in (select id from cycles where machine_id = mid);
      update seeds set status = 'available', grow_count = greatest(grow_count - 0, 0) where id in (select seed_id from batch_cells where batch_id in (select id from batches where machine_id = mid));
      update molies set status = 'available' where id in (select moly_id from batch_molies where batch_id in (select id from batches where machine_id = mid));
      delete from chocolates where batch_id in (select id from batches where machine_id = mid);
      delete from cycles where machine_id = mid;
      delete from batch_cells where batch_id in (select id from batches where machine_id = mid);
      delete from batch_molies where batch_id in (select id from batches where machine_id = mid);
      delete from batches where machine_id = mid;
      delete from checklist_run_steps where run_id in (select id from checklist_runs where machine_id = mid);
      delete from checklist_runs where machine_id = mid;
      delete from machine_state_log where machine_id = mid; delete from machine_state where machine_id = mid; delete from machines where id = mid;
      delete from sync_inbox where device_id in (select id from devices where label = 'E2E2 phone');
      delete from person_sessions where person_id in (select id from people where name like 'E2E2 %');
      delete from people where name like 'E2E2 %'; delete from devices where label = 'E2E2 phone';
    end $$;`);
    await sql(`delete from audit_log where at >= '${t0}'::timestamptz and person_id is null and device_id is null and table_name in ('machines','seeds','molies','chocolates','cycles','batches','batch_cells','checklist_runs','checklist_run_steps','readings','photos','people','devices')`);
    for (const s of seqBefore ?? []) await sql(`update number_sequences set last_value = ${s.last_value} where kind = '${s.kind}' and scope = ''`);
  } catch (e) { console.log('cleanup error', e.message); }
  if (userId) await admin.auth.admin.deleteUser(userId);
  const f = results.filter((x) => !x).length; console.log(`\n${results.length - f} passed, ${f} failed`); process.exit(f ? 1 : 0);
}
