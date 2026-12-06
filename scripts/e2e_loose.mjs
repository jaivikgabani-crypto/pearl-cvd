// Loose blocks after a short cycle (owner 06-12-2026): the batch ended as separate pieces; "Send pieces to laser (optional)" issues its
// 2 blocks together; the batch shows At laser and cannot start; on receive they come back to the batch and the heights after the laser
// are the next start heights. Removes everything afterwards.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { sql } from './db_apply.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stamp = Date.now(); const email = `e2eo-${stamp}@test.pearl.local`; const password = `T${stamp}x!`;
const results = []; const check = (name, ok, extra = '') => { results.push(ok); console.log(ok ? 'PASS' : 'FAIL', name, extra); };
const BATCH = 'P99006';
let page, userId, seqBefore, batchId; const t0 = new Date().toISOString();
try {
  seqBefore = await sql(`select kind, last_value from number_sequences where scope = '' and kind in ('laser_job')`);
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (error) throw error; userId = u.user.id;
  batchId = (await sql(`select gen_random_uuid() id`))[0].id;
  await sql(`do $$ declare masma uuid := (select id from sites where code='MASMA'); b uuid := '${batchId}'; c uuid := gen_random_uuid(); bl uuid; k int; m uuid; begin
    insert into machines(code, site_id, capacity_kw, sort_order) values ('TST05', masma, 12, 999) returning id into m;
    insert into devices(auth_user_id, site_id, label) values ('${userId}', masma, 'E2EO phone');
    insert into people(name, role, home_site_id, pin_hash) values ('E2EO Lab', 'supervisor', masma, extensions.crypt('5252', extensions.gen_salt('bf', 6)));
    insert into batches(id, batch_no, site_id, seed_size, holder_size, loaded_at, status, total_pieces, total_weight)
      values (b, '${BATCH}', masma, 10, 80, now() - interval '3 days', 'growing', 2, 4);
    insert into cycles(id, batch_id, site_id, machine_id, cycle_no, input_type, start_at, start_entered_at, end_at, status, is_final, output_type)
      values (c, b, masma, m, 1, 'batch', now() - interval '40 hours', now() - interval '40 hours', now() - interval '6 hours', 'completed', false, 'pieces');
    for k in 1..2 loop
      insert into blocks(block_no, barcode, site_id, weight, length, width, height, status) values ('E2EO/BLK/' || k, '399999996' || k, masma, 2.0, 10, 10, 2.5, 'in_batch') returning id into bl;
      insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_weight, start_width, start_height) values (b, k, 4, 3 + k, 'block', bl, 2.0, 10, 1.0);
      insert into cycle_cell_heights(cycle_id, cell_id, start_height, final_height) select c, id, 1.0, 2.5 from batch_cells where batch_id = b and cell_no = k;
    end loop;
  end $$;`);

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  page = await ctx.newPage(); page.on('pageerror', (e) => console.log('pageerror', e.message));
  const pin = async (d) => { const box = page.getByRole('textbox', { name: 'PIN', exact: true }).last(); await box.waitFor(); await box.fill(d); await page.waitForTimeout(150); };
  const syncWait = async () => {
    await page.waitForTimeout(300);
    await page.waitForFunction(async () => {
      const db = await new Promise((ok) => { const r = indexedDB.open('pearl-cvd'); r.onsuccess = () => ok(r.result); });
      const n = await new Promise((ok) => { const g = db.transaction('outbox').objectStore('outbox').index('status').count('pending'); g.onsuccess = () => ok(g.result); });
      db.close(); if (n) window.dispatchEvent(new Event('pearl-sync')); return n === 0;
    }, null, { timeout: 60000, polling: 1000 });
    const bad = await sql(`select kind, error from sync_inbox where device_id in (select id from devices where label = 'E2EO phone') and status <> 'applied'`);
    if (bad.length) console.log('SYNC NOT APPLIED', JSON.stringify(bad));
  };
  await page.goto('http://localhost:3000/setup');
  await page.getByLabel('Device email').fill(email); await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in device' }).click();
  await page.getByRole('button', { name: /E2EO Lab/ }).click(); await pin('5252');
  await page.waitForTimeout(2500);

  // 1. batch page: short cycle → "Send pieces to laser (optional)"
  await page.goto(`http://localhost:3000/batch?id=${batchId}`);
  const send = page.getByRole('link', { name: 'Send pieces to laser (optional)' });
  check('batch page: short cycle offers "Send pieces to laser (optional)"', await send.waitFor({ timeout: 20000 }).then(() => true, () => false));
  await send.click();
  await page.getByRole('group', { name: 'Process' }).waitFor({ timeout: 15000 });
  check('Issue: both blocks of the batch already picked, with the "come back to this batch" note', await page.getByRole('button', { name: /Issue 2 pcs/ }).isVisible()
    && await page.getByRole('note').filter({ hasText: `Loose pieces of ${BATCH}` }).isVisible());
  await page.getByRole('group', { name: 'Process' }).getByRole('button', { name: 'Same Ht Facing' }).click();
  await page.getByLabel('Issue to').selectOption({ label: 'E2EO Lab' });
  await page.getByRole('button', { name: /Issue 2 pcs/ }).click(); await pin('5252');
  await page.getByRole('alertdialog', { name: /Issued to laser/ }).click().catch(() => {}); await syncWait();
  const j = (await sql(`select j.batch_id, (select string_agg(status, ',' order by block_no) from blocks where block_no like 'E2EO/BLK/%') st,
      batch_route('${batchId}')->>'at' at_now from laser_jobs j where j.batch_id = '${batchId}'`))[0];
  check('server: the job belongs to the batch; blocks at laser; batch route "laser"', j?.batch_id === batchId && j.st === 'at_laser,at_laser' && j.at_now === 'laser', JSON.stringify(j));
  await page.goto('http://localhost:3000/batches');
  check('Batches board: the batch is under "At laser"', await page.getByRole('region', { name: /laser/i }).first().getByText(BATCH).first().waitFor({ timeout: 15000 }).then(() => true, () => false));

  // 2. receive both back (same pieces, new size)
  await page.goto('http://localhost:3000/laser');
  const row = page.getByText(/^E2EO Lab · 2 pcs · /).first(); await row.waitFor({ timeout: 20000 }); await row.click();
  const ct = page.getByRole('textbox', { name: /^Ct/ }); const hh = page.getByRole('textbox', { name: /^H/ });
  await ct.nth(0).fill('1.9'); await hh.nth(0).fill('2.30'); await ct.nth(1).fill('1.85'); await hh.nth(1).fill('2.25');
  await page.getByRole('button', { name: /Receive 2 pcs · sign with PIN/ }).click();
  await page.getByRole('button', { name: /E2EO Lab \(me\)/ }).click(); await pin('5252');
  await page.getByRole('alertdialog').first().click().catch(() => {}); await syncWait();
  const r = (await sql(`select (select string_agg(status, ',' order by block_no) from blocks where block_no like 'E2EO/BLK/%') st, batch_now_heights('${batchId}') h,
      batch_route('${batchId}') rt`))[0];
  check('server: blocks back in the batch (in_batch), heights after the laser are the next start heights', r.st === 'in_batch,in_batch' && Number(r.h['1']) === 2.3 && Number(r.h['2']) === 2.25, JSON.stringify(r.h));
  check('server: route back in the lab with a finished laser step "Same Ht Facing · 2 pcs"', r.rt.at === 'lab' && r.rt.steps.some((x) => x.dept === 'laser' && x.back_at && /Same Ht Facing · 2 pcs/.test(x.what)), JSON.stringify(r.rt.steps));
  await page.goto(`http://localhost:3000/batch?id=${batchId}`);
  check('batch page: laser step shown as done', await page.getByText(/✓ Laser · Same Ht Facing · 2 pcs/).first().waitFor({ timeout: 20000 }).then(() => true, () => false));
  await browser.close();
} catch (e) { check('run', false, e.message.split('\n').slice(0, 3).join(' | ')); await page?.screenshot({ path: 'scripts/.shots/loose-fail.png', fullPage: true }).catch(() => {}); }
finally {
  try {
    await sql(`do $$ declare ppl uuid[] := array(select id from people where name like 'E2EO %'); b uuid := '${batchId}'; begin
      delete from audit_log where at >= '${t0}'::timestamptz and (device_id in (select id from devices where label='E2EO phone') or person_id = any(ppl));
      delete from photos where entity_type = 'laser_job' and entity_id in (select id from laser_jobs where issued_by = any(ppl));
      delete from laser_jobs where issued_by = any(ppl) or batch_id = b;
      delete from piece_events where batch_id = b or piece_id in (select id from blocks where block_no like 'E2EO/BLK/%');
      delete from cycle_cell_heights where cycle_id in (select id from cycles where batch_id = b);
      delete from batch_cells where batch_id = b; delete from cycles where batch_id = b; delete from batches where id = b;
      delete from blocks where block_no like 'E2EO/BLK/%';
      delete from machine_state_log where machine_id in (select id from machines where code = 'TST05');
      delete from machine_state where machine_id in (select id from machines where code = 'TST05'); delete from machines where code = 'TST05';
      delete from sync_inbox where device_id in (select id from devices where label = 'E2EO phone');
      delete from person_sessions where person_id = any(ppl); delete from people where id = any(ppl); delete from devices where label = 'E2EO phone';
    end $$;`);
    await sql(`delete from audit_log where at >= '${t0}'::timestamptz and person_id is null and device_id is null and table_name in ('machines','cycles','cycle_cell_heights','batches','batch_cells','laser_jobs','laser_job_inputs','laser_job_outputs','people','devices','photos','blocks')`);
    for (const s of seqBefore ?? []) await sql(`update number_sequences set last_value = ${s.last_value} where kind = '${s.kind}' and scope = ''`);
  } catch (e) { console.log('cleanup error', e.message); }
  if (userId) await admin.auth.admin.deleteUser(userId);
}
const pass = results.filter(Boolean).length; console.log(`\n${pass} passed, ${results.length - pass} failed`); process.exit(results.every(Boolean) ? 0 : 1);
