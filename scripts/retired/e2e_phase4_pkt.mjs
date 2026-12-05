// RETIRED 05-12-2026: the owner removed "Laser cutting / PKT" from the Issue screen (only the tag processes remain).
// Kept for reference; old PKT jobs can still be received on the server.
// Phase 4 check on a phone viewport: laser PKT (chocolate → blocks) issued and received with the network off,
// then seed removal and plate slicing on the new blocks, facing weight check, supervisor cancel, loss report.
// Uses a temporary final chocolate (batch with 2 seed cells + 1 block cell). Removes everything and restores sequences.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { sql } from './db_apply.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stamp = Date.now(); const email = `e2e4-${stamp}@test.pearl.local`; const password = `T${stamp}x!`;
const results = []; const check = (name, ok, extra = '') => { results.push(ok); console.log(ok ? 'PASS' : 'FAIL', name, extra); };
const BATCH = 'TST02/P99001';
let page, userId, seqBefore; const t0 = new Date().toISOString();
try {
  seqBefore = await sql(`select kind, last_value from number_sequences where scope = '' and kind in ('laser_job','barcode_block','dept_transfer')`);
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (error) throw error; userId = u.user.id;
  await sql(`do $$ declare masma uuid := (select id from sites where code='MASMA'); m uuid; b uuid := gen_random_uuid(); c uuid := gen_random_uuid(); s1 uuid; s2 uuid; bk uuid; ch uuid; begin
    insert into machines(code, site_id, capacity_kw, sort_order) values ('TST02', masma, 12, 999) returning id into m;
    insert into devices(auth_user_id, site_id, label) values ('${userId}', masma, 'E2E4 phone');
    insert into people(name, role, home_site_id, pin_hash) values ('E2E4 Laser', 'laser', masma, extensions.crypt('4444', extensions.gen_salt('bf', 6))),
      ('E2E4 Supervisor', 'supervisor', masma, extensions.crypt('5555', extensions.gen_salt('bf', 6)));
    insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values ('E2E4/SEED/1', '1999999981', masma, 1.33, 11.05, 9.53, 0.82, 'consumed') returning id into s1;
    insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values ('E2E4/SEED/2', '1999999982', masma, 1.20, 10.9, 9.4, 0.80, 'consumed') returning id into s2;
    insert into blocks(block_no, barcode, site_id, weight, length, width, height, status) values ('E2E4/P00001/B9', '3999999981', masma, 5.77, 9.8, 9.6, 4.43, 'consumed') returning id into bk;
    insert into batches(id, batch_no, machine_id, site_id, seed_size, holder_size, loaded_at, status, total_pieces, total_weight) values (b, '${BATCH}', m, masma, 10, 80, now() - interval '300 hours', 'completed', 3, 8.3);
    insert into batch_cells(batch_id, cell_no, row, col, piece_type, seed_id, start_weight, start_width, start_height) values (b, 1, 4, 4, 'seed', s1, 1.33, 9.53, 0.82), (b, 2, 4, 5, 'seed', s2, 1.2, 9.4, 0.8);
    insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_weight, start_width, start_height) values (b, 3, 5, 4, 'block', bk, 5.77, 9.6, 4.43);
    insert into cycles(id, batch_id, machine_id, site_id, cycle_no, input_type, start_at, start_entered_at, end_at, status, is_final) values (c, b, m, masma, 1, 'batch', now() - interval '300 hours', now() - interval '300 hours', now() - interval '10 hours', 'completed', true);
    insert into chocolates(chocolate_no, barcode, site_id, batch_id, origin_cycle_id, weight, current_weight, length, width, height, status) values ('CH_99001', '5999999981', masma, b, c, 159.71, 159.71, 72, 72, 4.6, 'available') returning id into ch;
    update cycles set output_chocolate_id = ch where id = c;
    insert into blocks(block_no, barcode, site_id, weight, length, width, height, status) values ('E2E4/P00002/B1', '3999999982', masma, 6.948, 9.76, 9.32, 4.58, 'available');
  end $$;`);

  const browser = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined });
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  page = await ctx.newPage(); page.on('pageerror', (e) => console.log('pageerror', e.message));
  let lastPin = '';
  const pinIfAsked = async () => { const box = page.getByRole('textbox', { name: 'PIN', exact: true }).last(); if (await box.waitFor({ timeout: 2500 }).then(() => true, () => false)) { await box.fill(lastPin); await page.waitForTimeout(200); } };   // every save asks for the PIN
  const pin = async (d) => { lastPin = d; const box = page.getByRole('textbox', { name: 'PIN', exact: true }).last(); await box.waitFor(); await box.fill(d); await page.waitForTimeout(150); };   // device keyboard (no on-screen keypad)
  // register book: issue = laser takes + lab hands over; receive = laser returns + lab receives (two PINs each)
  const issueSign = async () => { await pin('4444'); await page.getByText(/Handed over by \(lab\)/).waitFor(); await pin('4444'); };
  const receiveSign = async () => { await page.getByRole('button', { name: /E2E4 Laser \(me\)/ }).click(); await pin('4444'); await page.getByText(/Received by \(lab\)/).waitFor(); await pin('4444'); };
  // wait until this phone's outbox is really empty (not just a green badge from before the entry was queued)
  const syncWait = async () => {
    await page.waitForTimeout(300);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForFunction(async () => {
      const db = await new Promise((ok) => { const r = indexedDB.open('pearl-cvd'); r.onsuccess = () => ok(r.result); });
      const n = await new Promise((ok) => { const g = db.transaction('outbox').objectStore('outbox').index('status').count('pending'); g.onsuccess = () => ok(g.result); });
      db.close(); if (n) window.dispatchEvent(new Event('pearl-sync')); return n === 0;
    }, null, { timeout: 60000, polling: 1000 });
    await page.getByLabel('Sync status').getByText('Synced').waitFor({ timeout: 30000 });
  };

  await page.goto('http://localhost:3000/setup');
  await page.getByLabel('Device email').fill(email); await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in device' }).click();
  await page.getByRole('button', { name: /E2E4 Laser/ }).click(); await pin('4444');
  await page.getByRole('link', { name: 'Laser' }).click(); await page.getByText(/^Pending \(/).waitFor();
  await page.waitForTimeout(2500);   // snapshot + piece list cached

  // 1. offline: issue the final chocolate to PKT by its short code
  await ctx.setOffline(true);
  await page.getByRole('button', { name: 'Issue' }).click();
  await page.getByRole('button', { name: /Laser cutting \/ PKT/ }).click();
  await page.getByRole('textbox', { name: 'Search pieces' }).fill('c99001');
  await page.getByRole('button', { name: /CH_99001/ }).click();
  await page.getByLabel('Issue to').selectOption({ label: 'E2E4 Laser' });
  await page.getByRole('button', { name: /Issue 1 pcs/ }).click(); await issueSign();
  await page.getByText('New job (no. on sync)').waitFor();
  check('PKT issued offline → pending list shows the job (number on sync)', true);

  // 2. online: synced, job gets LJ number, chocolate locked
  await ctx.setOffline(false); await syncWait();
  await page.getByRole('button').filter({ hasText: /^LJ\/\d{4} · Cutting/ }).filter({ hasText: 'E2E4 Laser' }).waitFor({ timeout: 20000 });
  const st = (await sql(`select status from chocolates where chocolate_no = 'CH_99001'`))[0].status;
  check('online: job numbered LJ/nnnn, chocolate locked at laser', st === 'at_laser', st);

  // 3. offline again: receive chocolate → blocks via Excel paste (cell 2 marked broken)
  await ctx.setOffline(true);
  await page.getByRole('button').filter({ hasText: /^LJ\/\d{4} · Cutting/ }).filter({ hasText: 'E2E4 Laser' }).click();
  await page.getByRole('button', { name: /CH_99001/ }).click();
  await page.getByRole('button', { name: 'Enter cell by cell (3) →' }).click();
  check('chocolate: one cell per screen', await page.getByText('Piece 1 of 3').isVisible() && (await page.locator('input[inputmode=decimal]').count()) === 4);
  await page.getByRole('button', { name: 'CH_99001', exact: true }).click();
  await page.getByText('Fast entry: paste from Excel').click();
  await page.locator('textarea').fill('5.77\t9.9\t9.7\t4.43\n6.10\t9.8\t9.6\t4.50\n7.20\t9.9\t9.7\t6.90');
  await page.getByRole('button', { name: 'Fill rows' }).click();
  await page.getByRole('button', { name: /^Cell 2 / }).click();
  await page.getByRole('button', { name: 'Broken?' }).click();
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  const live = await page.getByText(/laser loss/).textContent();
  check('live loss shown: chocolate 159.71 vs blocks', /Blocks 19\.070 ct \/ chocolate 159\.71 ct/.test(live ?? ''), live);
  await page.screenshot({ path: 'scripts/.shots/p4-1-pkt-receive.png', fullPage: true });
  await page.getByRole('button', { name: 'Save blocks · sign with PIN' }).click(); await receiveSign();
  await page.getByRole('button', { name: /CH_99001/ }).waitFor({ state: 'detached' });
  await ctx.setOffline(false); await syncWait();
  const blk = await sql(`select block_no, seed_id is not null has_seed, grow_count, status from blocks where block_no like '${BATCH}/B%' or block_no = 'E2E4/P00001/B9' order by block_no`);
  const scrap = await sql(`select count(*)::int n from laser_job_outputs o join laser_jobs j on j.id = o.job_id where o.role = 'scrap' and j.issued_by in (select id from people where name like 'E2E4 %')`);
  check('synced: seed cell → new block /B1 with seed attached, broken cell → scrap row, block cell → same number back available',
    blk.length === 2 && blk.some((b) => b.block_no === `${BATCH}/B1` && b.has_seed) && blk.some((b) => b.block_no === 'E2E4/P00001/B9' && b.status === 'available') && scrap[0].n === 1, JSON.stringify(blk));

  // 4. PKT on B1 → seed removal: seed back to available seeds
  await page.getByRole('button', { name: 'Issue' }).click();
  await page.getByRole('button', { name: /Laser cutting \/ PKT/ }).click();
  await page.getByRole('textbox', { name: 'Search pieces' }).fill(`${BATCH}/B1`);
  await page.getByRole('button', { name: new RegExp(`${BATCH.replace('/', '\\/')}\\/B1`) }).click();
  await page.getByLabel('Issue to').selectOption({ label: 'E2E4 Laser' });
  await page.getByRole('button', { name: /Issue 1 pcs/ }).click(); await issueSign();
  await syncWait();
  await page.getByRole('button').filter({ hasText: /^LJ\/\d{4} · Cutting/ }).filter({ hasText: 'E2E4 Laser' }).click();
  await page.getByRole('button', { name: /Block with seed → remove seed or cut/ }).click();
  const nums = page.locator('input[inputmode=decimal]');
  // one piece at a time: Cts, L, W, H, then Next / Review
  const piece = async (ct, h, l, w) => { await nums.nth(0).fill(ct); if (l) await nums.nth(1).fill(l); if (w) await nums.nth(2).fill(w); if (h) await nums.nth(3).fill(h);
    await page.getByRole('button', { name: /^(Next: .* →|Review →)$/ }).click(); };
  await page.getByRole('button', { name: /Remove seed/ }).click();
  check('one piece at a time: piece 1 of 2 shown alone', (await nums.count()) === 4 && await page.getByText('Piece 1 of 2').isVisible());
  // Enter moves to the next box (Cts → Length → Width → Height), like the machine reading (owner 03-12-2026)
  const order = [];
  await nums.nth(0).fill('4.40'); for (let i = 0; i < 3; i++) { await page.keyboard.press('Enter'); order.push(await page.evaluate(() => document.activeElement?.closest('label')?.textContent?.trim().split(/\s/)[0])); }
  check('Enter moves Cts → Length → Width → Height', order.join(',') === 'Length,Width,Height', order.join(','));
  await piece('4.40', '3.60'); await piece('1.28', '0.83', '9.30', '8.85');
  await page.getByRole('button', { name: 'Save · sign with PIN' }).click(); await receiveSign();
  await syncWait();
  const seed = (await sql(`select status, weight from seeds where seed_no = 'E2E4/SEED/1'`))[0];
  check('seed removal: seed E2E4/SEED/1 back to available at 1.28 ct', seed.status === 'available' && Number(seed.weight) === 1.28, JSON.stringify(seed));

  // 5. PKT on B1 again → only plate possible → B1/1
  await page.getByRole('button', { name: 'Issue' }).click();
  await page.getByRole('button', { name: /Laser cutting \/ PKT/ }).click();
  await page.getByRole('textbox', { name: 'Search pieces' }).fill(`${BATCH}/B1`);
  await page.getByRole('button', { name: new RegExp(`${BATCH.replace('/', '\\/')}\\/B1`) }).click();
  await page.getByLabel('Issue to').selectOption({ label: 'E2E4 Laser' });
  await page.getByRole('button', { name: /Issue 1 pcs/ }).click(); await issueSign();
  await syncWait();
  await page.getByRole('button').filter({ hasText: /^LJ\/\d{4} · Cutting/ }).filter({ hasText: 'E2E4 Laser' }).click();
  await page.getByRole('button', { name: /Block → cut in 2 or slices/ }).click();
  check('seed removal disabled when no seed attached', await page.getByRole('button', { name: /Remove seed/ }).isDisabled());
  await page.getByRole('button', { name: '2 parts' }).click(); await page.getByRole('button', { name: 'Enter 2 pieces →' }).click();
  await piece('3.50', '3.00'); await piece('0.84', '0.57');
  await page.getByRole('button', { name: 'Save · sign with PIN' }).click(); await receiveSign();
  await syncWait();
  const child = await sql(`select b.block_no, p.block_no parent from blocks b join blocks p on p.id = b.parent_block_id where b.block_no = '${BATCH}/B1/1'`);
  check('plate: new child block /B1/1 linked to parent /B1', child.length === 1 && child[0].parent === `${BATCH}/B1`);

  // 5b. PKT on B1 again → Many slices (3) → B1/2, B1/3, B1/4
  await page.getByRole('button', { name: 'Issue' }).click();
  await page.getByRole('button', { name: /Laser cutting \/ PKT/ }).click();
  await page.getByRole('textbox', { name: 'Search pieces' }).fill(`${BATCH}/B1`);
  await page.getByRole('button', { name: new RegExp(`${BATCH.replace('/', '\\/')}\\/B1(?!\\/)`) }).click();
  await page.getByLabel('Issue to').selectOption({ label: 'E2E4 Laser' });
  await page.getByRole('button', { name: /Issue 1 pcs/ }).click(); await issueSign();
  await syncWait();
  await page.getByRole('button').filter({ hasText: /^LJ\/\d{4} · Cutting/ }).filter({ hasText: 'E2E4 Laser' }).click();
  await page.getByRole('button', { name: /Block → cut in 2 or slices/ }).click();
  await page.getByRole('button', { name: '4 parts' }).click(); await page.getByRole('button', { name: 'Enter 4 pieces →' }).click();
  await piece('2.00');
  await page.locator('input[type=file]').setInputFiles({ name: 'B (2).png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') });
  await page.getByAltText('Photo of New slice 1').waitFor();
  await piece('0.40'); await piece('0.40'); await piece('0.30');
  check('many slices: review shows 4 pcs, photo on slice 1', await page.getByText(/^4 pcs · out 3\.100/).isVisible() && await page.getByRole('button', { name: /New slice 1.*📷 1/ }).isVisible());
  await page.screenshot({ path: 'scripts/.shots/p4-slices-review.png', fullPage: true });
  await page.getByRole('button', { name: 'Save · sign with PIN' }).click(); await receiveSign();
  await syncWait();
  const kids = await sql(`select b.block_no from blocks b join blocks p on p.id = b.parent_block_id where p.block_no = '${BATCH}/B1' order by b.block_no`);
  check('many slices: B1/2, B1/3, B1/4 created', kids.map((k) => k.block_no).join() === [1, 2, 3, 4].map((x) => `${BATCH}/B1/${x}`).join(), JSON.stringify(kids));

  // 6. facing: weight growth refused on screen
  await page.getByRole('button', { name: 'Issue' }).click();
  await page.getByRole('textbox', { name: 'Search pieces' }).fill('E2E4/P00002/B1');
  await page.getByRole('button', { name: /E2E4\/P00002\/B1/ }).click();
  await page.getByLabel('Issue to').selectOption({ label: 'E2E4 Laser' });
  await page.getByRole('button', { name: /Issue 1 pcs/ }).click(); await issueSign();
  await syncWait();
  await page.getByRole('button').filter({ hasText: /^LJ\/\d{4} · Facing/ }).filter({ hasText: 'E2E4 Laser' }).click();
  await page.getByRole('textbox', { name: /^Ct/ }).fill('7.5');
  await page.getByRole('button', { name: /Receive 1 pcs/ }).click();
  check('facing: weight more than issued is refused', await page.getByText(/weight cannot be more than issued/).isVisible());

  // 7. supervisor cancels the facing job → block unlocked
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: /Switch person/ }).first().click();
  await page.getByRole('button', { name: /E2E4 Supervisor/ }).click(); await pin('5555');
  await page.getByRole('link', { name: 'Laser' }).click();
  await page.getByRole('button').filter({ hasText: /^LJ\/\d{4} · Facing/ }).filter({ hasText: 'E2E4 Laser' }).click();
  await page.getByRole('button', { name: /Cancel pending pieces/ }).click();
  await page.getByPlaceholder('Why cancel?').fill('wrong piece'); await page.getByRole('button', { name: 'Cancel job' }).click(); await pinIfAsked();
  await syncWait();
  const bst = (await sql(`select status from blocks where block_no = 'E2E4/P00002/B1'`))[0].status;
  check('supervisor cancel → block available again', bst === 'available', bst);

  // 8. loss report shows the PKT job loss
  await page.getByRole('tab', { name: 'Loss report' }).click();
  await page.getByText(/Cutting|pkt/).first().waitFor({ timeout: 15000 });
  const rep = await page.locator('table').textContent();
  check('loss report lists pkt chocolate loss', /pkt.*chocolate/i.test(rep ?? ''), (rep ?? '').slice(0, 160));
  await page.screenshot({ path: 'scripts/.shots/p4-2-loss.png', fullPage: true });
  await page.getByRole('tab', { name: 'Register' }).click();
  await page.getByText(/→ Laser:/).first().waitFor({ timeout: 15000 });
  const reg = await page.locator('main ul').last().textContent();
  check('register: lot, process and the signatures both ways', /TST02\/P99001|CH_99001/.test(reg) && /Separate/.test(reg) && /E2E4 Laser/.test(reg), reg.slice(0, 200));
  await page.screenshot({ path: 'scripts/.shots/p4-3-register.png', fullPage: true });
  const sig = (await sql(`select count(*) filter (where i.returned_by is not null and i.received_by is not null) n, count(*) filter (where i.status = 'received') r,
      (select count(*) from laser_jobs j2 where j2.issued_by in (select id from people where name like 'E2E4 %') and j2.issued_to_person is not null and j2.taken_by is null) untaken
    from laser_job_inputs i join laser_jobs j on j.id = i.job_id where j.issued_by in (select id from people where name like 'E2E4 %')`))[0];
  check('server: every received piece has returned-by + received-by; every in-house issue has taken-by', Number(sig.n) === Number(sig.r) && Number(sig.r) > 0 && Number(sig.untaken) === 0, JSON.stringify(sig));
  await browser.close();
} catch (e) { check('run', false, e.message.split('\n').slice(0, 3).join(' | ')); await page.screenshot({ path: 'scripts/.shots/p4-fail.png', fullPage: true }).catch(() => {}); }
finally {
  try {
    await sql(`do $$ declare ppl uuid[] := array(select id from people where name like 'E2E4 %'); begin
      delete from audit_log where at >= '${t0}'::timestamptz and (device_id in (select id from devices where label='E2E4 phone') or person_id = any(ppl));
      delete from photos where entity_type = 'laser_job' and entity_id in (select id from laser_jobs where issued_by = any(ppl));
      delete from laser_jobs where issued_by = any(ppl);
      delete from piece_events where piece_id in (select id from blocks where block_no like '${BATCH}/%' or block_no like 'E2E4/%')
         or piece_id in (select id from seeds where seed_no like 'E2E4/%') or piece_id in (select id from chocolates where chocolate_no = 'CH_99001');
      update blocks set parent_block_id = null, chocolate_id = null where block_no like '${BATCH}/%' or block_no like 'E2E4/%';
      delete from blocks where block_no like '${BATCH}/%';
      update cycles set output_chocolate_id = null where batch_id in (select id from batches where batch_no = '${BATCH}');
      delete from chocolates where chocolate_no = 'CH_99001';
      delete from batch_cells where batch_id in (select id from batches where batch_no = '${BATCH}');
      delete from cycles where batch_id in (select id from batches where batch_no = '${BATCH}');
      delete from batches where batch_no = '${BATCH}';
      delete from blocks where block_no like 'E2E4/%'; delete from seeds where seed_no like 'E2E4/%';
      delete from machine_state_log where machine_id in (select id from machines where code = 'TST02');
      delete from machine_state where machine_id in (select id from machines where code = 'TST02'); delete from machines where code = 'TST02';
      delete from sync_inbox where device_id in (select id from devices where label = 'E2E4 phone');
      delete from person_sessions where person_id = any(ppl); delete from people where id = any(ppl); delete from devices where label = 'E2E4 phone';
    end $$;`);
    await sql(`delete from audit_log where at >= '${t0}'::timestamptz and person_id is null and device_id is null and table_name in ('machines','seeds','blocks','chocolates','cycles','batches','batch_cells','laser_jobs','laser_job_inputs','laser_job_outputs','people','devices','photos')`);
    for (const s of seqBefore ?? []) await sql(`update number_sequences set last_value = ${s.last_value} where kind = '${s.kind}' and scope = ''`);
    const had = (seqBefore ?? []).map((s) => `'${s.kind}'`).join(',') || "''";
    await sql(`delete from number_sequences where scope = '' and kind in ('laser_job','dept_transfer') and kind not in (${had})`);
  } catch (e) { console.log('cleanup error', e.message); }
  if (userId) await admin.auth.admin.deleteUser(userId);
  const f = results.filter((x) => !x).length; console.log(`\n${results.length - f} passed, ${f} failed`); process.exit(f ? 1 : 0);
}
