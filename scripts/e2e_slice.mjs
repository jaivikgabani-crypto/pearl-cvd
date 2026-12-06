// Slices become new seeds (owner 06-12-2026): a block from a Seed Run batch goes to the laser with "Slice" ticked; it comes back cut
// into 3 parts → the block keeps its number, the 2 slices are NEW seeds S… that remember the block and the seed-run batch.
// They show as "Lab seed" in the layout picker (face + polish before cycle 1) and on the piece page. Removes everything afterwards.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { sql } from './db_apply.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stamp = Date.now(); const email = `e2el-${stamp}@test.pearl.local`; const password = `T${stamp}x!`;
const results = []; const check = (name, ok, extra = '') => { results.push(ok); console.log(ok ? 'PASS' : 'FAIL', name, extra); };
const BATCH = 'P99005'; const BLK = 'E2EL/BLK/1';
let page, userId, seqBefore, batchId; const t0 = new Date().toISOString();
try {
  seqBefore = await sql(`select kind, last_value from number_sequences where scope = '' and kind in ('laser_job', 'barcode_seed')`);
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (error) throw error; userId = u.user.id;
  batchId = (await sql(`select gen_random_uuid() id`))[0].id;
  await sql(`do $$ declare masma uuid := (select id from sites where code='MASMA'); b uuid := '${batchId}'; bl uuid; begin
    insert into devices(auth_user_id, site_id, label) values ('${userId}', masma, 'E2EL phone');
    insert into people(name, role, home_site_id, pin_hash) values ('E2EL Lab', 'supervisor', masma, extensions.crypt('5151', extensions.gen_salt('bf', 6)));
    insert into batches(id, batch_no, site_id, seed_size, holder_size, loaded_at, status, total_pieces, total_weight, recipe_id)
      values (b, '${BATCH}', masma, 10, 80, now() - interval '9 days', 'completed', 1, 4, (select id from recipes where name = 'Seed Run'));
    insert into blocks(block_no, barcode, site_id, weight, length, width, height, status) values ('${BLK}', '3999999951', masma, 4.0, 10, 10, 6.0, 'available') returning id into bl;
    insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_weight, start_width, start_height) values (b, 1, 4, 4, 'block', bl, 2.0, 10, 3.0);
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
    const bad = await sql(`select kind, error from sync_inbox where device_id in (select id from devices where label = 'E2EL phone') and status <> 'applied'`);
    if (bad.length) console.log('SYNC NOT APPLIED', JSON.stringify(bad));
  };
  await page.goto('http://localhost:3000/setup');
  await page.getByLabel('Device email').fill(email); await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in device' }).click();
  await page.getByRole('button', { name: /E2EL Lab/ }).click(); await pin('5151');
  await page.waitForTimeout(2500);

  // 1. issue the block with Slice ticked
  await page.goto('http://localhost:3000/laser'); await page.getByRole('button', { name: 'Issue', exact: true }).click();
  const procs = await page.getByRole('group', { name: 'Process' }).getByRole('button').allTextContents();
  check('Issue: "Slice" is one of the tag processes', procs.includes('Slice'), procs.join('|'));
  await page.getByLabel('Search pieces').fill(BLK); await page.getByRole('button', { name: new RegExp(BLK) }).click();
  await page.getByRole('group', { name: 'Process' }).getByRole('button', { name: 'Slice' }).click();
  await page.getByLabel('Issue to').selectOption({ label: 'E2EL Lab' });
  await page.getByRole('button', { name: /Issue 1 pcs/ }).click(); await pin('5151');
  await page.getByRole('alertdialog', { name: /Issued to laser/ }).click().catch(() => {}); await syncWait();

  // 2. receive: Slice ticked → the block is offered for cutting; 3 parts (block + 2 slices)
  await page.goto('http://localhost:3000/laser');
  const jobRow = page.getByText(/^E2EL Lab · 1 pc · /).first(); await jobRow.waitFor({ timeout: 20000 }); await jobRow.click();
  const cut = page.getByRole('region', { name: 'Blocks to cut' });
  check('receive: Slice ticked → block offered for cutting (slices become new seeds)', await cut.getByText('slices become new seeds').isVisible().catch(() => false), await cut.innerText().catch(() => ''));
  await cut.getByRole('button', { name: new RegExp(BLK) }).click();
  await page.getByRole('button', { name: '3 parts' }).click(); await page.getByRole('button', { name: 'Enter 3 pieces →' }).click();
  for (const [w, h] of [['2.0', '3.0'], ['0.8', '1.0'], ['0.7', '0.9']]) {
    await page.getByLabel(/^Cts/).fill(w); await page.getByLabel(/^Height mm/).fill(h);
    await page.getByRole('button', { name: /^Next: |^Review →/ }).click(); await page.waitForTimeout(150);
    if (w === '2.0') check('slice piece: "new seed S… · remembers this block"', await page.getByText(/new seed S… .* remembers this block/).isVisible());
  }
  await page.getByRole('button', { name: 'Save · sign with PIN' }).click();
  await page.getByRole('button', { name: /E2EL Lab \(me\)/ }).click(); await pin('5151');
  const cardP = page.getByRole('alertdialog', { name: /new seed number/ }).waitFor({ timeout: 60000 }).then(() => page.getByRole('alertdialog', { name: /new seed number/ }).innerText(), () => '');
  await syncWait(); const cardTxt = await cardP;

  const made = await sql(`select s.seed_no, s.barcode, s.origin, s.status, s.height, bl.block_no, bt.batch_no from seeds s left join blocks bl on bl.id = s.from_block_id left join batches bt on bt.id = s.from_batch_id
                          where s.from_block_id = (select id from blocks where block_no = '${BLK}') order by s.seed_no`);
  check('server: 2 new seeds S…, origin slice, linked to the block and the seed-run batch, available', made.length === 2 && made.every((s) => /^S\d+$/.test(s.seed_no) && s.barcode === `1${s.seed_no.slice(1).padStart(9, '0')}`
    && s.origin === 'slice' && s.block_no === BLK && s.batch_no === BATCH && s.status === 'available'), JSON.stringify(made));
  const blk = (await sql(`select weight, height, status from blocks where block_no = '${BLK}'`))[0];
  check('server: the block keeps its number with its new size', Number(blk.weight) === 2 && Number(blk.height) === 3 && blk.status === 'available', JSON.stringify(blk));
  check('big card after sync: "2 new seed numbers" with both numbers', made.length === 2 && cardTxt.includes(made[0].seed_no) && cardTxt.includes(made[1].seed_no), cardTxt.replace(/\n/g, ' '));

  // 3. piece page: where the seed came from
  await page.goto(`http://localhost:3000/piece?q=${made[0]?.seed_no}`);
  check('piece page: "Came from: Lab · Sliced from block … · seed run batch"', await page.getByText(/Came from: Lab · Sliced from block/).waitFor({ timeout: 20000 }).then(() => true, () => false)
    && await page.getByText(new RegExp(`${BATCH} \\(Seed Run\\)`)).isVisible());

  // 4. layout picker: shown as a lab seed; the layout warns to face + polish first
  await page.goto('http://localhost:3000/batches?make=1');
  const spot = page.getByRole('gridcell', { name: /^Empty r\d+ c\d+$/ }).first();
  if (!(await spot.isVisible({ timeout: 5000 }).catch(() => false))) { await page.getByLabel(/Seed size/).fill('10').catch(() => {}); await page.getByLabel(/Holder size/).fill('80').catch(() => {}); }
  await spot.click();
  await page.getByRole('textbox', { name: 'Search pieces' }).fill(made[0].seed_no);
  check('layout picker: the slice shows "Lab seed · Sliced from block …"', await page.getByText(/Lab seed · Sliced from block/).first().waitFor({ timeout: 10000 }).then(() => true, () => false));
  await page.getByRole('button', { name: new RegExp(made[0].seed_no) }).click();
  check('layout: note "1 lab seed … face at the laser and polish both sides before cycle 1"', await page.getByRole('note').filter({ hasText: /1 lab seed.*polish both sides before cycle 1/ }).isVisible().catch(() => false));
  await browser.close();
} catch (e) { check('run', false, e.message.split('\n').slice(0, 3).join(' | ')); await page?.screenshot({ path: 'scripts/.shots/slice-fail.png', fullPage: true }).catch(() => {}); }
finally {
  try {
    await sql(`do $$ declare ppl uuid[] := array(select id from people where name like 'E2EL %'); b uuid := '${batchId}'; bl uuid := (select id from blocks where block_no = '${BLK}'); begin
      delete from audit_log where at >= '${t0}'::timestamptz and (device_id in (select id from devices where label='E2EL phone') or person_id = any(ppl));
      delete from photos where entity_type = 'laser_job' and entity_id in (select id from laser_jobs where issued_by = any(ppl));
      delete from laser_jobs where issued_by = any(ppl);
      delete from piece_events where piece_id = bl or piece_id in (select id from seeds where from_block_id = bl);
      delete from seeds where from_block_id = bl;
      delete from batch_cells where batch_id = b; delete from batches where id = b; delete from blocks where id = bl;
      delete from sync_inbox where device_id in (select id from devices where label = 'E2EL phone');
      delete from person_sessions where person_id = any(ppl); delete from people where id = any(ppl); delete from devices where label = 'E2EL phone';
    end $$;`);
    await sql(`delete from audit_log where at >= '${t0}'::timestamptz and person_id is null and device_id is null and table_name in ('seeds','batches','batch_cells','laser_jobs','laser_job_inputs','laser_job_outputs','people','devices','photos','blocks')`);
    for (const s of seqBefore ?? []) await sql(`update number_sequences set last_value = ${s.last_value} where kind = '${s.kind}' and scope = ''`);
  } catch (e) { console.log('cleanup error', e.message); }
  if (userId) await admin.auth.admin.deleteUser(userId);
}
const pass = results.filter(Boolean).length; console.log(`\n${pass} passed, ${results.length - pass} failed`); process.exit(results.every(Boolean) ? 0 : 1);
