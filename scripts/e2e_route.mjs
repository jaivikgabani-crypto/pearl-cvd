// After a cycle (owner 03/05-12-2026) on a phone: chocolate → laser (Separate) → receive as separate pieces (each seed becomes a new block B…,
// one held) → send to polish → receive heights after polish → batch is in the lab, ready, with the polished heights as start heights.
// Uses a temporary batch (3 seeds) whose cycle 1 ended as a chocolate. Removes everything afterwards.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { sql } from './db_apply.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stamp = Date.now(); const email = `e2er-${stamp}@test.pearl.local`; const password = `T${stamp}x!`;
const results = []; const check = (name, ok, extra = '') => { results.push(ok); console.log(ok ? 'PASS' : 'FAIL', name, extra); };
const BATCH = 'TST03/P99002'; const CH = 'CH_99002';
let page, userId, seqBefore, batchId; const t0 = new Date().toISOString();
try {
  seqBefore = await sql(`select kind, last_value from number_sequences where scope = '' and kind in ('laser_job', 'barcode_block', 'batch_no', 'polish_job')`);
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (error) throw error; userId = u.user.id;
  batchId = (await sql(`select gen_random_uuid() id`))[0].id;
  await sql(`do $$ declare masma uuid := (select id from sites where code='MASMA'); m uuid; b uuid := '${batchId}'; c uuid := gen_random_uuid(); s uuid; ch uuid; k int; begin
    insert into machines(code, site_id, capacity_kw, sort_order) values ('TST03', masma, 12, 999) returning id into m;
    insert into devices(auth_user_id, site_id, label) values ('${userId}', masma, 'E2ER phone');
    insert into people(name, role, home_site_id, pin_hash) values ('E2ER Lab', 'supervisor', masma, extensions.crypt('4444', extensions.gen_salt('bf', 6)));
    insert into batches(id, batch_no, machine_id, site_id, seed_size, holder_size, loaded_at, status, total_pieces, total_weight) values (b, '${BATCH}', m, masma, 10, 80, now() - interval '60 hours', 'growing', 3, 3.6);
    insert into cycles(id, batch_id, machine_id, site_id, cycle_no, input_type, start_at, start_entered_at, end_at, status, is_final, output_type)
      values (c, b, m, masma, 1, 'batch', now() - interval '50 hours', now() - interval '50 hours', now() - interval '5 hours', 'completed', false, 'chocolate');
    for k in 1..3 loop
      insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values ('E2ER/SEED/' || k, '199999997' || k, masma, 1.2, 10, 9.5, 0.8, 'in_batch') returning id into s;
      insert into batch_cells(batch_id, cell_no, row, col, piece_type, seed_id, start_weight, start_width, start_height) values (b, k, 4, 3 + k, 'seed', s, 1.2, 9.5, 0.8);
      insert into cycle_cell_heights(cycle_id, cell_id, start_height, final_height) select c, id, 0.8, 2.0 + k / 10.0 from batch_cells where batch_id = b and cell_no = k;
    end loop;
    insert into chocolates(chocolate_no, barcode, site_id, batch_id, origin_cycle_id, weight, current_weight, length, width, height, status) values ('${CH}', '5999999972', masma, b, c, 3.0, 3.0, 30, 10, 2.3, 'available') returning id into ch;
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
    const bad = await sql(`select kind, error from sync_inbox where device_id in (select id from devices where label = 'E2ER phone') and status <> 'applied'`);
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
  await page.getByRole('button', { name: /E2ER Lab/ }).click(); await pin('4444');
  await page.waitForTimeout(2500);

  // 1. the waiting batch: chocolate free in the lab → "send chocolate to laser"
  await page.goto(`http://localhost:3000/batch?id=${batchId}`);
  await page.getByText('After cycle 1').waitFor({ timeout: 15000 });
  check('batch page: "After cycle 1" with "Send CH… to laser" (chocolate number shown)', await page.getByRole('link', { name: new RegExp(`Send ${CH} to laser`) }).isVisible());

  // 2. the ended cycle's chocolate waits in the laser section; "Send chocolate to laser" opens Issue with it already picked
  await page.goto('http://localhost:3000/laser');
  const wait = page.getByRole('region', { name: 'Waiting for laser' });
  check('laser page: the chocolate is "Waiting for laser"', await wait.getByText(BATCH).first().waitFor({ timeout: 15000 }).then(() => true, () => false));
  await page.goto(`http://localhost:3000/batch?id=${batchId}`); await page.getByRole('link', { name: new RegExp(`Send ${CH} to laser`) }).click();
  await page.getByRole('group', { name: 'Process' }).waitFor({ timeout: 15000 });
  const procs = await page.getByRole('group', { name: 'Process' }).getByRole('button').allTextContents();
  check('Issue: only the tag processes, no Facing / PKT choice', procs.join('|') === 'Separate|Side DLC|Same Ht Facing|Seed Remove|Slice' && !(await page.getByText('Laser cutting / PKT').count()), procs.join('|'));
  check('Issue: the chocolate is already picked', await page.getByText(/Issue 1 pcs/).isVisible());
  await page.getByRole('group', { name: 'Process' }).getByRole('button', { name: 'Separate' }).click();
  await page.getByRole('group', { name: 'Process' }).getByRole('button', { name: 'Side DLC' }).click();
  await page.getByLabel('Issue to').selectOption({ label: 'E2ER Lab' });
  await page.getByRole('button', { name: /Issue 1 pcs/ }).click(); await page.getByText(/Taken by .* · handed over by /).waitFor(); await page.screenshot({ path: 'scripts/.shots/route-one-pin.png' }); await pin('4444');   // one PIN
  await card('Issued to laser'); await syncWait();
  await page.goto(`http://localhost:3000/batch?id=${batchId}`); await page.getByText('After cycle 1').waitFor();
  await page.getByText('At laser').first().waitFor({ timeout: 10000 }).catch(() => {});
  check('batch shows "At laser" with the laser step not back yet', await page.getByText('At laser').first().isVisible() && await page.getByText(/Separate, Side DLC · not back yet/).isVisible());

  // 3. receive: separated into pieces — piece 2 cracked (held), total 2.8 ct
  await page.goto('http://localhost:3000/laser');
  await page.getByRole('button').filter({ hasText: /^LJ\/\d{4} · Facing/ }).filter({ hasText: 'E2ER Lab' }).click();
  // issued with Separate ticked → the per-piece (block) entry opens straight away, no "same chocolate back" form first
  check('laser receive opens the blocks entry directly (Separate was ticked)', await page.getByText('Height after laser').first().waitFor({ timeout: 15000 }).then(() => true, () => false) && !(await page.getByText(/came back separated into pieces/).count()));
  await heights('Height after laser', ['2.00', 'hold:crack', '2.05']);
  check('laser receive: 3 of 3 done (one on hold)', await page.getByText('3 of 3 done').isVisible());
  await page.screenshot({ path: 'scripts/.shots/route-height-saved.png' });
  check('heights: "Piece 3 saved · 2.05 mm" note stays after Next', await page.getByRole('status').filter({ hasText: 'Piece 3 saved · 2.05 mm' }).isVisible());
  await page.getByLabel('Total weight of all pieces').fill('2.8'); await page.getByLabel('Total weight of all pieces').blur(); await page.waitForTimeout(300);
  check('ordinary field: no tick badge after typing', (await page.locator('.field-tick').count()) === 0);
  await page.getByRole('button', { name: /Receive 2 pcs · 1 on hold/ }).click(); await page.getByText('Tap the name. Only you enter your PIN next.').waitFor(); await page.screenshot({ path: 'scripts/.shots/route-returned-by.png' });
  await page.getByRole('button', { name: /E2ER Lab \(me\)/ }).click(); await page.getByText(/Returned by .* · received by /).waitFor(); await pin('4444');   // returned by: a name, one PIN
  const nbCard = page.getByRole('alertdialog', { name: /3 new block numbers/ }).waitFor({ timeout: 45000 }).then(async () => { await page.screenshot({ path: 'scripts/.shots/route-new-blocks-card.png' }).catch(() => {}); return [true, await page.getByRole('alertdialog').innerText().catch(() => '')]; }, () => [false, '']);
  check('big card: "Received · separate pieces · seeds become new blocks"', await page.getByRole('alertdialog').getByText(/seeds become new blocks/).isVisible().catch(() => false) || await card('separate pieces'));
  await page.getByRole('alertdialog').click().catch(() => {}); await syncWait();
  const [nbOk, nbText] = await nbCard;
  check('big card after sync: "3 new block numbers · 1 → B… · 2 → B… · 3 → B…"', nbOk && /1 → B\d+ · 2 → B\d+ · 3 → B\d+/.test(nbText), nbText);
  const r1 = (await sql(`select (select status from chocolates where chocolate_no = '${CH}') ch, (select output_type || ' ' || output_weight from cycles where batch_id = '${batchId}') out,
    (select held_at_cycle || ' ' || hold_reason from batch_cells where batch_id = '${batchId}' and cell_no = 2) held`))[0];
  check('server: chocolate used up, cycle output = pieces 2.8 ct, piece 2 held from cycle 2', r1.ch === 'consumed' && r1.out === 'pieces 2.800' && r1.held === '2 crack', JSON.stringify(r1));
  // each seed grew into a new block (B + number, barcode starting with 3); the seed is used up; Seed Remove was not ticked, so seed stays on the block
  const nb = await sql(`select bc.cell_no, bc.piece_type, bl.block_no, bl.barcode, bl.height::text h, bl.seed_separated sep, s.status seed from batch_cells bc join blocks bl on bl.id = bc.block_id join seeds s on s.id = bl.seed_id where bc.batch_id = '${batchId}' order by 1`);
  check('server: 3 seeds became new blocks B…, barcode 3…, seeds consumed', nb.length === 3 && nb.every((x) => /^B[1-9]\d*$/.test(x.block_no) && x.barcode === '3' + x.block_no.slice(1).padStart(9, '0') && x.seed === 'consumed' && x.piece_type === 'block' && !x.sep), JSON.stringify(nb));
  check('server: block heights from the laser (2.00 / 2.05); the held one keeps its grown height 2.20', Number(nb[0]?.h) === 2 && Number(nb[1]?.h) === 2.2 && Number(nb[2]?.h) === 2.05, JSON.stringify(nb.map((x) => x.h)));
  const B2 = nb[1]?.block_no ?? 'B?';

  // 4. batch: in lab · separated → Send to polish opens the Polish page with its pieces picked; growth side, piece 3 both sides
  await page.goto(`http://localhost:3000/batch?id=${batchId}`); await page.getByText('After cycle 1').waitFor();
  await page.getByText(/^Pieces \(\d+\)$/).click();   // pieces are folded on the batch page
  check('batch page pieces list: new block numbers with "from seed"', await page.getByText(nb[0]?.block_no ?? 'B?', { exact: true }).first().waitFor({ timeout: 10000 }).then(() => true, () => false) && await page.getByText(/block · from seed/).first().waitFor({ timeout: 15000 }).then(() => true, () => false));
  await page.screenshot({ path: 'scripts/.shots/route-batch-blocks.png', fullPage: true });
  check('batch shows "In lab · separated"', await page.getByText(/In lab · separated/).first().isVisible());
  check('batch page has "Send to polish"', await page.getByRole('link', { name: 'Send to polish' }).isVisible());
  // Batches board: back from the laser → the card's next step is "Send to polish" (start cycle stays as a small link)
  const bno = (await sql(`select batch_no from batches where id = '${batchId}'`))[0].batch_no;
  await page.goto('http://localhost:3000/batches');
  const bcard = page.getByRole('region', { name: 'Lasered' }).getByRole('listitem', { name: `${bno} · Lasered` });
  check('Batches board: batch under Lasered, "✓ Lasered", "Send to polish →" and "or start cycle 2"', await bcard.getByRole('link', { name: 'Send to polish →' }).waitFor({ timeout: 15000 }).then(() => true, () => false) && await bcard.getByText('✓ Lasered').isVisible() && await bcard.getByRole('link', { name: 'or start cycle 2' }).isVisible());
  await bcard.screenshot({ path: 'scripts/.shots/route-board-lasered.png' });
  await bcard.getByRole('link', { name: 'Send to polish →' }).click();
  await page.getByRole('group', { name: 'Side for the whole job' }).waitFor({ timeout: 15000 });
  check('polish issue: the batch\'s 2 pieces are picked, growth side for the job', await page.getByText(/^2 pcs · Growth side/).isVisible()
    && (await page.getByRole('group', { name: 'Side for the whole job' }).getByRole('button', { name: /Growth side/ }).getAttribute('aria-pressed')) === 'true');
  await page.getByRole('group', { name: `Side for ${nb[2].block_no}` }).getByRole('button', { name: 'Both' }).click();
  check('polish issue: piece 3 set to both sides → "1 × growth side, 1 × both sides"', await page.getByText('2 pcs · 1 × growth side, 1 × both sides').isVisible());
  await page.getByLabel('Given to').selectOption({ label: 'E2ER Lab' });
  await page.screenshot({ path: 'scripts/.shots/route-polish-issue.png', fullPage: true });
  await page.getByRole('button', { name: /Send 2 pcs to polish · PIN/ }).click(); await page.getByText(/Taken by E2ER Lab · handed over by/).waitFor(); await pin('4444');
  check('big card: "Sent to polish · 2 pcs · 1 × growth side, 1 × both sides"', await page.getByRole('alertdialog').getByText(/1 × growth side, 1 × both sides/).isVisible().catch(() => false) || await card('Sent to polish'));
  await page.getByRole('alertdialog').click().catch(() => {});
  await page.goto(`http://localhost:3000/batch?id=${batchId}`);
  await syncWait();
  await page.getByText('At polish').first().waitFor({ timeout: 10000 });
  check('batch shows "At polish"; Start on a machine is hidden', await page.getByText('At polish').first().isVisible() && !(await page.getByText('Start on a machine').isVisible()));

  // 5. receive from polish: heights after
  await page.getByRole('link', { name: 'Receive from polish' }).click();
  await page.getByText('Entering piece 1').waitFor({ timeout: 15000 });
  check('polish receive: piece 1 shows "Growth side"', await page.getByText(/^Growth side · /).isVisible());
  await heights('Height after polish', ['1.95']);
  check('polish receive: piece 3 shows "Both sides"', await page.getByText(/^Both sides · /).isVisible());
  await heights('Height after polish', ['1.98']);
  await page.getByRole('button', { name: /Receive 2 pcs from polish · PIN/ }).click(); await pin('4444');
  { const c = page.getByRole('alertdialog', { name: /Received from polish/ });
    check('big card: "Received from polish · 2 heights saved"', await c.waitFor({ timeout: 5000 }).then(() => c.getByText(/2 heights saved/).isVisible(), () => false));
    check('hand-off: the card offers "Start the next cycle"', await c.getByRole('link', { name: 'Start the next cycle' }).isVisible());
    await c.getByRole('link', { name: 'Start the next cycle' }).click(); await page.waitForURL(/\/batch\?id=/); }
  await syncWait();
  await page.goto(`http://localhost:3000/batch?id=${batchId}`);
  await page.getByText(/In lab · polished · Cycle 2 next/).first().waitFor({ timeout: 10000 });
  const r2 = (await sql(`select batch_now_heights('${batchId}') h, (select status from polish_jobs where batch_id = '${batchId}') st`))[0];
  check('server: polish received; next start heights = after polish (1.95 / 1.98), held piece out', r2.st === 'received' && Number(r2.h['1']) === 1.95 && Number(r2.h['3']) === 1.98 && !r2.h['2'], JSON.stringify(r2));
  check('batch page: "In lab · polished · Cycle 2 next" and steps ✓ laser ✓ polish', await page.getByText(/✓ Laser · Separate, Side DLC · seeds became new blocks/).isVisible() && await page.getByText(/✓ Polish · 1 × growth side, 1 × both sides/).isVisible());
  await page.screenshot({ path: 'scripts/.shots/route-batch.png', fullPage: true });
  await page.goto('http://localhost:3000/batches');
  const pcard = page.getByRole('region', { name: 'Polished' }).getByRole('listitem', { name: `${bno} · Polished` });
  check('Batches board: batch under Polished with "✓ Lasered ✓ Polished" and "Start cycle 2 →"', await pcard.getByRole('link', { name: 'Start cycle 2 →' }).waitFor({ timeout: 15000 }).then(() => true, () => false) && await pcard.getByText('✓ Lasered').isVisible() && await pcard.getByText('✓ Polished').isVisible());
  await pcard.screenshot({ path: 'scripts/.shots/route-board-polished.png' });

  // 6. hold box: piece 2 (crack) is there; the batch waits, so "Back into" is offered; send it back to stock with its height now
  await page.goto('http://localhost:3000/hold');
  const held = page.locator('section, div').filter({ hasText: B2 }).filter({ hasText: 'crack' }).last();
  await held.waitFor({ timeout: 15000 });
  check('hold box lists piece 2 (crack) with "Back into" its batch', await page.getByRole('button', { name: `Back into ${BATCH}` }).first().isVisible());
  await page.screenshot({ path: 'scripts/.shots/route-hold.png', fullPage: true });
  await page.getByRole('button', { name: 'Back to stock' }).first().click();
  await page.getByLabel('Height now').fill('1.90'); await page.getByRole('button', { name: 'To stock' }).click(); await pin('4444');
  check('big card: "Back to stock"', await card('Back to stock'));
  await syncWait();
  const r3 = (await sql(`select (select status || ' ' || height from blocks where block_no = '${B2}') s, (select released_to from batch_cells where batch_id = '${batchId}' and cell_no = 2) rel`))[0];
  check('server: block of piece 2 available at 1.90 mm, released to stock', r3.s === 'available 1.90' && r3.rel === 'stock', JSON.stringify(r3));

  // 7. piece page: growth per cycle + the hold/release history
  await page.goto('http://localhost:3000/piece?q=' + encodeURIComponent('E2ER/SEED/1'));
  await page.getByText('Growth per cycle').waitFor({ timeout: 15000 });
  check('piece page: growth per cycle shows C1 0.80 → 2.10 mm', await page.getByText(/0\.80 → 2\.10 mm/).isVisible());
  await page.goto('http://localhost:3000/piece?q=' + encodeURIComponent(B2));
  await page.getByText('Back to stock from hold').waitFor({ timeout: 15000 }).catch(() => {});
  check('piece page: history shows "Put on hold" and "Back to stock from hold"', await page.getByText('Put on hold').first().isVisible() && await page.getByText('Back to stock from hold').first().isVisible());
  await page.screenshot({ path: 'scripts/.shots/route-piece.png', fullPage: true });
  await browser.close();
} catch (e) { console.log('ERROR', e.message); results.push(false); if (page) await page.screenshot({ path: 'scripts/.shots/route-error.png', fullPage: true }).catch(() => {}); }
finally {
  try {
    await sql(`do $$ declare ppl uuid[] := array(select id from people where name like 'E2ER %'); b uuid := '${batchId}'; begin
      delete from audit_log where at >= '${t0}'::timestamptz and (device_id in (select id from devices where label='E2ER phone') or person_id = any(ppl));
      delete from photos where entity_type in ('laser_job', 'polish_job') and entity_id in (select id from laser_jobs where issued_by = any(ppl) union select id from polish_jobs where batch_id = b);
      delete from laser_jobs where issued_by = any(ppl);
      delete from polish_job_pieces where job_id in (select id from polish_jobs where batch_id = b); delete from polish_jobs where batch_id = b;
      delete from piece_events where batch_id = b or piece_id in (select id from seeds where seed_no like 'E2ER/%') or piece_id in (select id from chocolates where chocolate_no = '${CH}');
      update cycles set output_chocolate_id = null where batch_id = b;
      delete from chocolates where chocolate_no = '${CH}';
      delete from cycle_cell_heights where cycle_id in (select id from cycles where batch_id = b);
      delete from piece_events where piece_id in (select id from blocks where seed_id in (select id from seeds where seed_no like 'E2ER/%'));
      delete from batch_cells where batch_id = b; delete from cycles where batch_id = b; delete from batches where id = b;
      delete from blocks where seed_id in (select id from seeds where seed_no like 'E2ER/%');
      delete from seeds where seed_no like 'E2ER/%';
      delete from machine_state_log where machine_id in (select id from machines where code = 'TST03');
      delete from machine_state where machine_id in (select id from machines where code = 'TST03'); delete from machines where code = 'TST03';
      delete from sync_inbox where device_id in (select id from devices where label = 'E2ER phone');
      delete from person_sessions where person_id = any(ppl); delete from people where id = any(ppl); delete from devices where label = 'E2ER phone';
    end $$;`);
    await sql(`delete from audit_log where at >= '${t0}'::timestamptz and person_id is null and device_id is null and table_name in ('machines','seeds','chocolates','cycles','batches','batch_cells','laser_jobs','laser_job_inputs','laser_job_outputs','people','devices','photos','blocks','polish_jobs','polish_job_pieces','cycle_cell_heights')`);
    for (const s of seqBefore ?? []) await sql(`update number_sequences set last_value = ${s.last_value} where kind = '${s.kind}' and scope = ''`);
    if (seqBefore && !seqBefore.some((s) => s.kind === 'polish_job')) await sql(`delete from number_sequences where kind = 'polish_job' and scope = ''`);   // made by this run
  } catch (e) { console.log('cleanup error', e.message); }
  if (userId) await admin.auth.admin.deleteUser(userId);
}
const pass = results.filter(Boolean).length; console.log(`\n${pass} passed, ${results.length - pass} failed`); process.exit(results.every(Boolean) ? 0 : 1);
