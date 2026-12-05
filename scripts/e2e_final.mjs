// Final route (owner 05-12-2026) on a phone: final chocolate → laser (Separate, Side DLC) → receive as separate pieces (each keeps its
// number) → pieces are finished → final details one at a time → issue to a new owner → printable slip.
// Uses a temporary batch (3 seeds) whose cycle 1 was the final cycle. Removes everything afterwards.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { sql } from './db_apply.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stamp = Date.now(); const email = `e2ef-${stamp}@test.pearl.local`; const password = `T${stamp}x!`;
const results = []; const check = (name, ok, extra = '') => { results.push(ok); console.log(ok ? 'PASS' : 'FAIL', name, extra); };
const BATCH = 'TST04/P99003'; const CH = 'CH_99003';
let page, userId, seqBefore, batchId; const t0 = new Date().toISOString();
try {
  seqBefore = await sql(`select kind, last_value from number_sequences where scope = '' and kind in ('laser_job','owner_issue','barcode_block','batch_no')`);
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (error) throw error; userId = u.user.id;
  batchId = (await sql(`select gen_random_uuid() id`))[0].id;
  await sql(`do $$ declare masma uuid := (select id from sites where code='MASMA'); m uuid; b uuid := '${batchId}'; c uuid := gen_random_uuid(); s uuid; ch uuid; k int; begin
    insert into machines(code, site_id, capacity_kw, sort_order) values ('TST04', masma, 12, 999) returning id into m;
    insert into devices(auth_user_id, site_id, label) values ('${userId}', masma, 'E2EF phone');
    insert into people(name, role, home_site_id, pin_hash) values ('E2EF Lab', 'admin', masma, extensions.crypt('4444', extensions.gen_salt('bf', 6)));
    insert into batches(id, batch_no, machine_id, site_id, seed_size, holder_size, loaded_at, status, total_pieces, total_weight) values (b, '${BATCH}', m, masma, 10, 80, now() - interval '60 hours', 'completed', 3, 3.6);
    insert into cycles(id, batch_id, machine_id, site_id, cycle_no, input_type, start_at, start_entered_at, end_at, status, is_final, output_type)
      values (c, b, m, masma, 1, 'batch', now() - interval '50 hours', now() - interval '50 hours', now() - interval '5 hours', 'completed', true, 'chocolate');
    for k in 1..3 loop
      insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values ('E2EF/SEED/' || k, '199999996' || k, masma, 1.2, 10, 9.5, 0.8, 'in_batch') returning id into s;
      insert into batch_cells(batch_id, cell_no, row, col, piece_type, seed_id, start_weight, start_width, start_height) values (b, k, 4, 3 + k, 'seed', s, 1.2, 9.5, 0.8);
      insert into cycle_cell_heights(cycle_id, cell_id, start_height, final_height) select c, id, 0.8, 2.0 + k / 10.0 from batch_cells where batch_id = b and cell_no = k;
    end loop;
    insert into chocolates(chocolate_no, barcode, site_id, batch_id, origin_cycle_id, weight, current_weight, length, width, height, status) values ('${CH}', '5999999962', masma, b, c, 3.0, 3.0, 30, 10, 2.3, 'available') returning id into ch;
    update cycles set output_chocolate_id = ch, output_weight = 3.0 where id = c;
  end $$;`);

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  page = await ctx.newPage(); page.on('pageerror', (e) => console.log('pageerror', e.message));
  const pin = async (d) => { const box = page.getByRole('textbox', { name: 'PIN', exact: true }).last(); await box.waitFor(); await box.fill(d); await page.waitForTimeout(150); };
  const card = async (title) => { const c = page.getByRole('alertdialog', { name: new RegExp(title) }); const ok = await c.waitFor({ timeout: 5000 }).then(() => true, () => false); if (ok) await c.click().catch(() => {}); return ok; };
  const syncWait = async () => {
    await page.waitForTimeout(300);
    await page.waitForFunction(async () => {
      const db = await new Promise((ok) => { const r = indexedDB.open('pearl-cvd'); r.onsuccess = () => ok(r.result); });
      const n = await new Promise((ok) => { const g = db.transaction('outbox').objectStore('outbox').index('status').count('pending'); g.onsuccess = () => ok(g.result); });
      db.close(); if (n) window.dispatchEvent(new Event('pearl-sync')); return n === 0;
    }, null, { timeout: 60000, polling: 1000 });
    const bad = await sql(`select kind, error from sync_inbox where device_id in (select id from devices where label = 'E2EF phone') and status <> 'applied'`);
    if (bad.length) console.log('SYNC NOT APPLIED', JSON.stringify(bad));
  };
  const heights = async (what, vals) => {   // one piece at a time; 'hold:<reason>' holds that piece
    for (const v of vals) {
      if (String(v).startsWith('hold:')) { await page.getByRole('button', { name: /^Hold this piece/ }).click(); await page.getByLabel('Hold reason').fill(v.slice(5)); await page.getByRole('button', { name: 'Hold', exact: true }).click(); }
      else { const box = page.getByLabel(new RegExp(`^${what} piece \\d+$`)); await box.fill(String(v)); await box.press('Enter'); }
      await page.waitForTimeout(150);
    }
  };

  await page.goto('http://localhost:3000/setup');
  await page.getByLabel('Device email').fill(email); await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in device' }).click();
  await page.getByRole('button', { name: /E2EF Lab/ }).click(); await pin('4444');
  await page.waitForTimeout(2500);

  // 1. the Final page: the batch after its final cycle, chocolate in the lab
  await page.goto('http://localhost:3000/final');
  await page.getByText(BATCH).first().waitFor({ timeout: 15000 });
  check('Final page lists the batch with "Chocolate in lab" and "Send to laser"', await page.getByText('Chocolate in lab').first().isVisible() && await page.getByRole('link', { name: 'Send to laser' }).first().isVisible());

  // 2. laser: "Send to laser" opens Issue with the final chocolate picked → Separate + Side DLC
  await page.getByRole('link', { name: 'Send to laser' }).first().click();
  await page.getByRole('group', { name: 'Process' }).waitFor({ timeout: 15000 });
  check('Issue opened with the final chocolate picked', await page.getByText(/Issue 1 pcs/).isVisible());
  await page.getByRole('group', { name: 'Process' }).getByRole('button', { name: 'Separate' }).click();
  await page.getByRole('group', { name: 'Process' }).getByRole('button', { name: 'Side DLC' }).click();
  await page.getByLabel('Issue to').selectOption({ label: 'E2EF Lab' });
  await page.getByRole('button', { name: /Issue 1 pcs/ }).click(); await page.getByText(/Taken by .* · handed over by /).waitFor(); await pin('4444');   // one PIN
  await card('Issued to laser'); await syncWait();

  // 3. receive: separated into 3 pieces with their heights, total 2.9 ct
  await page.goto('http://localhost:3000/laser');
  await page.getByRole('button').filter({ hasText: /^LJ\/\d{4} · Facing/ }).filter({ hasText: 'E2EF Lab' }).click();
  // issued with Separate ticked → the per-piece (block) entry opens straight away, no "same chocolate back" form first
  check('laser receive opens the blocks entry directly (Separate was ticked)', await page.getByText('Height after laser').first().waitFor({ timeout: 15000 }).then(() => true, () => false) && !(await page.getByText(/came back separated into pieces/).count()));
  await heights('Height after laser', ['6.10', '6.20', '6.30']);
  await page.getByLabel('Total weight of all pieces').fill('2.9');
  await page.getByRole('button', { name: /Receive 3 pcs/ }).click();
  await page.getByRole('button', { name: /E2EF Lab \(me\)/ }).click(); await page.getByText(/Returned by .* · received by /).waitFor(); await pin('4444');   // returned by: a name, one PIN
  await page.getByRole('alertdialog').click({ timeout: 5000 }).catch(() => {}); await syncWait();
  const r1 = (await sql(`select string_agg(status || ' ' || height, ',' order by bc.cell_no) s from batch_cells bc join blocks b on b.id = bc.block_id where bc.batch_id = '${batchId}'`))[0];
  check('server: the 3 pieces are finished with their laser heights', r1.s === 'finished 6.10,finished 6.20,finished 6.30', JSON.stringify(r1));
  const nb = await sql(`select b.block_no, s.status seed from batch_cells bc join blocks b on b.id = bc.block_id join seeds s on s.id = b.seed_id where bc.batch_id = '${batchId}' order by bc.cell_no`);
  check('server: each seed grew into a new block B…, seed consumed', nb.length === 3 && nb.every((x) => /^B[1-9]\d*$/.test(x.block_no) && x.seed === 'consumed'), JSON.stringify(nb));

  // 4. Final page: details 0 of 3 → record final details one piece at a time
  await page.goto('http://localhost:3000/final');
  await page.getByText('Details 0 of 3').waitFor({ timeout: 15000 });
  check('Final page: "Details 0 of 3"', true);
  await page.getByRole('button', { name: /Record final details/ }).click();
  await page.getByText('Entering piece 1').waitFor();
  check('details: height filled in from the laser (6.10)', (await page.getByLabel('Height (mm)').inputValue()) === '6.10');
  const piece = async (w, l, wd, colour, grade) => {
    await page.getByLabel('Weight (ct)').fill(w); await page.getByLabel('Length (mm)').fill(l); await page.getByLabel('Width (mm)').fill(wd);
    if (colour) await page.getByRole('group', { name: 'Colour' }).getByRole('button', { name: colour }).click();
    if (grade) await page.getByLabel('Grade').fill(grade);
    await page.getByRole('button', { name: /^(Save|Update) piece \d+ · next$/ }).click(); await page.waitForTimeout(150);
  };
  await page.getByRole('button', { name: /^Save piece 1 · next$/ }).click();
  check('details: weight is required', await page.getByRole('alert').filter({ hasText: 'weight' }).isVisible());
  await piece('1.05', '10.2', '9.8', 'WHITE', 'A');
  check('details: "Piece 1 saved" note and on to piece 2', await page.getByRole('status').filter({ hasText: 'Piece 1 saved' }).isVisible() && await page.getByText('Entering piece 2').isVisible());
  await page.screenshot({ path: 'scripts/.shots/final-details.png', fullPage: true });
  await piece('0.95', '10.1', '9.7', 'WHITE', 'B'); await piece('0.90', '10.0', '9.6', 'BROWN', '');
  check('details: 3 of 3 done', await page.getByText('3 of 3 done').isVisible());
  await page.getByRole('button', { name: /Save final details · 3 pcs · PIN/ }).click(); await pin('4444');
  check('big card: "Final details saved · 3 pieces"', await card('Final details saved'));
  await syncWait();
  const r2 = (await sql(`select string_agg(weight || ' ' || length || 'x' || width || 'x' || height || ' ' || coalesce(grade, '-'), ',' order by bc.cell_no) s from batch_cells bc join blocks b on b.id = bc.block_id where bc.batch_id = '${batchId}'`))[0];
  check('server: final details saved', r2.s === '1.0500 10.20x9.80x6.10 A,0.9500 10.10x9.70x6.20 B,0.9000 10.00x9.60x6.30 -', JSON.stringify(r2));

  // 5. issue to a new owner: all 3 pieces, received by name → slip
  await page.goto('http://localhost:3000/final'); await page.getByText('3 ready to issue').waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Issue to owner' }).first().click();
  await page.getByRole('button', { name: '+ New owner' }).click(); await page.getByLabel('Owner name').fill('E2EF Owner');
  await page.getByLabel('Received by (name)').fill('Ramesh');
  check('issue form: 3 pcs · 2.90 ct picked', await page.getByText('3 pcs · 2.90 ct').isVisible());
  await page.getByRole('button', { name: /Issue 3 pcs to E2EF Owner · PIN/ }).click(); await pin('4444');
  check('big card: "Issued to owner · 3 pcs · 2.90 ct"', await card('Issued to owner'));
  await page.getByText('Issue to owner', { exact: true }).waitFor({ timeout: 60000 });
  check('slip: owner, received by, 3 pieces and the total', await page.getByText('E2EF Owner').first().isVisible() && await page.getByText('Received by').first().isVisible()
    && await page.getByText('Total 3 pcs').isVisible() && await page.getByText('Ramesh').first().isVisible());
  check('slip: pieces listed by their new block numbers', await page.getByText(nb[0].block_no, { exact: true }).first().isVisible() && await page.getByText(nb[2].block_no, { exact: true }).first().isVisible());
  check('slip: Print / PDF button', await page.getByRole('button', { name: 'Print / PDF' }).isVisible());
  await page.screenshot({ path: 'scripts/.shots/final-slip.png', fullPage: true });
  await page.emulateMedia({ media: 'print' });
  check('print: the app frame (nav) is hidden', !(await page.getByRole('navigation', { name: 'Main' }).isVisible()));
  await page.emulateMedia({ media: 'screen' });
  const r3 = (await sql(`select (select string_agg(b.status, ',') from batch_cells bc join blocks b on b.id = bc.block_id where bc.batch_id = '${batchId}') s, (select total_pieces || ' ' || total_weight || ' ' || received_by from owner_issues oi join parties p on p.id = oi.party_id where p.name = 'E2EF Owner') i`))[0];
  check('server: pieces issued, slip 3 pcs 2.90 ct received by Ramesh', r3.s === 'issued,issued,issued' && r3.i === '3 2.9000 Ramesh', JSON.stringify(r3));

  // 5b. Admin → Parties: the new owner is there; add a mobile and address → printed on the slip
  const slipUrl = page.url();
  await page.goto('http://localhost:3000/admin'); await page.getByRole('tab', { name: 'Parties' }).click();
  check('admin: "Company on issue slips" form', await page.getByText('Company on issue slips').isVisible({ timeout: 10000 }).catch(() => false) || await page.getByText('Company on issue slips').waitFor({ timeout: 10000 }).then(() => true, () => false));
  await page.getByRole('button', { name: /E2EF Owner/ }).click();
  await page.getByLabel('E2EF Owner mobile').fill('98250 00000'); await page.getByLabel('E2EF Owner address').fill('Varachha, Surat');
  await page.getByRole('button', { name: 'Save' }).last().click(); await page.waitForTimeout(1500);
  await page.goto(slipUrl); await page.getByText('Total 3 pcs').waitFor({ timeout: 15000 });
  check('slip: owner mobile and address printed', await page.getByText('98250 00000').isVisible() && await page.getByText('Varachha, Surat').isVisible());

  // 5c. cancel the issue: reason required → CANCELLED, pieces ready to issue again
  await page.getByRole('button', { name: 'Cancel this issue…' }).click();
  check('cancel: needs a reason', await page.getByRole('button', { name: 'Cancel issue · PIN' }).isDisabled());
  await page.getByLabel('Cancel reason').fill('wrong owner'); await page.getByRole('button', { name: 'Cancel issue · PIN' }).click(); await pin('4444');
  check('big card: "Issue cancelled"', await card('Issue cancelled'));
  await syncWait();
  await page.getByText(/Cancelled .*wrong owner/).waitFor({ timeout: 15000 }).catch(() => {});
  check('slip: marked CANCELLED with the reason', await page.getByText('CANCELLED', { exact: true }).isVisible() && await page.getByText(/wrong owner\. The pieces are ready to issue again/).isVisible());
  const r4 = (await sql(`select string_agg(b.status, ',') s from batch_cells bc join blocks b on b.id = bc.block_id where bc.batch_id = '${batchId}'`))[0];
  check('server: pieces back to finished', r4.s === 'finished,finished,finished', JSON.stringify(r4));
  await page.screenshot({ path: 'scripts/.shots/final-cancelled.png', fullPage: true });

  // 6. piece page shows the issue
  await page.goto('http://localhost:3000/piece?q=' + encodeURIComponent(nb[0].block_no));
  await page.getByText('Issued to owner').first().waitFor({ timeout: 15000 }).catch(() => {});
  check('piece page: "Final details recorded" and "Issued to owner"', await page.getByText('Final details recorded').first().isVisible() && await page.getByText('Issued to owner').first().isVisible());
  await browser.close();
} catch (e) { console.log('ERROR', e.message); results.push(false); if (page) await page.screenshot({ path: 'scripts/.shots/final-error.png', fullPage: true }).catch(() => {}); }
finally {
  try {
    await sql(`do $$ declare ppl uuid[] := array(select id from people where name like 'E2EF %'); b uuid := '${batchId}'; begin
      delete from audit_log where at >= '${t0}'::timestamptz and (device_id in (select id from devices where label='E2EF phone') or person_id = any(ppl));
      delete from photos where entity_type in ('laser_job', 'polish_job') and entity_id in (select id from laser_jobs where issued_by = any(ppl) union select id from polish_jobs where batch_id = b);
      delete from owner_issue_pieces where issue_id in (select id from owner_issues where issued_by = any(ppl));
      delete from owner_issues where issued_by = any(ppl);
      delete from parties where name = 'E2EF Owner';
      delete from laser_jobs where issued_by = any(ppl);
      delete from polish_jobs where batch_id = b;
      delete from piece_events where batch_id = b or piece_id in (select id from seeds where seed_no like 'E2EF/%') or piece_id in (select id from chocolates where chocolate_no = '${CH}');
      update cycles set output_chocolate_id = null where batch_id = b;
      delete from chocolates where chocolate_no = '${CH}';
      delete from cycle_cell_heights where cycle_id in (select id from cycles where batch_id = b);
      delete from piece_events where piece_id in (select id from blocks where seed_id in (select id from seeds where seed_no like 'E2EF/%'));
      delete from batch_cells where batch_id = b; delete from cycles where batch_id = b; delete from batches where id = b;
      delete from blocks where seed_id in (select id from seeds where seed_no like 'E2EF/%');
      delete from seeds where seed_no like 'E2EF/%';
      delete from machine_state_log where machine_id in (select id from machines where code = 'TST04');
      delete from machine_state where machine_id in (select id from machines where code = 'TST04'); delete from machines where code = 'TST04';
      delete from sync_inbox where device_id in (select id from devices where label = 'E2EF phone');
      delete from person_sessions where person_id = any(ppl); delete from people where id = any(ppl); delete from devices where label = 'E2EF phone';
    end $$;`);
    await sql(`delete from audit_log where at >= '${t0}'::timestamptz and person_id is null and device_id is null and table_name in ('machines','seeds','chocolates','cycles','batches','batch_cells','laser_jobs','laser_job_inputs','laser_job_outputs','people','devices','photos','polish_jobs','polish_job_pieces','cycle_cell_heights','owner_issues','owner_issue_pieces','parties','blocks')`);
    for (const s of seqBefore ?? []) await sql(`update number_sequences set last_value = ${s.last_value} where kind = '${s.kind}' and scope = ''`);
  } catch (e) { console.log('cleanup error', e.message); }
  if (userId) await admin.auth.admin.deleteUser(userId);
}
const pass = results.filter(Boolean).length; console.log(`\n${pass} passed, ${results.length - pass} failed`); process.exit(results.every(Boolean) ? 0 : 1);
