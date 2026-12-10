// Batch name = machine + run name (owner 10-12-2026: "the batch chocolate is identified by the machine number and the run name only").
// Make a batch on PE01 → named PE01 <MON>01-26; the name shows on the machine, Batches list and search, start cycle 1 is
// prefilled with it, and the result sheet opens by the name. Then the Batches "Make a batch" form: pick a machine → run filled.
// Stages PE01 ready (completed checklist) and puts it back after.
import * as E from './engine.mjs';
import { execFileSync } from 'node:child_process';
const ADMIN = 'postgresql://supabase_admin:postgres@127.0.0.1:54322/postgres';
const q = (sql) => execFileSync('psql', [ADMIN, '-qAt', '-c', sql], { encoding: 'utf8' }).trim();
const PE01 = '2b3efbc9-6b37-4b7d-a60c-5100d849a487';
const before = q('select coalesce(max(created_at), now()) from batches');
q(`update machine_state set state='available', checklist_run_id='860db26f-0a83-4637-bc45-152124be7119', since=now() where machine_id='${PE01}'`);
const MON = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'][new Date(Date.now() + 5.5 * 3600e3).getUTCMonth()];
const YY = String(new Date(Date.now() + 5.5 * 3600e3).getUTCFullYear()).slice(2);
const P = await E.floorPhone('batchname', new Date()); const { page } = P;
let bid = '';
try {
  await E.as(P, 'Jaivik'); await E.onlineSession(P, 'Jaivik');
  const seeds = q("select barcode from seeds where status='available' and deleted_at is null and height is not null order by created_at desc limit 3").split('\n');
  await E.loadBatch(P, 'PE01', { pieces: seeds, layout: '3x3', recipe: 'Main Run', moly: '80*4(F)', where: 'batch name' });
  for (let i = 0; i < 30 && !bid; i++) { await page.waitForTimeout(1000); bid = q(`select id from batches where created_at > '${before}' order by created_at desc limit 1`); }
  const ident = q(`select batch_ident('${bid}')`);
  E.check('BATCHNAME', 'a batch made on PE01 is named PE01 + run this month', new RegExp(`^PE01 ${MON}\\d{2}-${YY}$`).test(ident), ident);
  const run = ident.split(' ')[1];
  // the redesign shows the run as "Dec 01 ’26" in the batch badge (aria-label "Batch PE01 / Dec 01 ’26")
  const label = `Batch PE01 / ${run.slice(0, 1)}${run.slice(1, 3).toLowerCase()} ${run.slice(3, 5)} ’${YY}`;
  await E.openMachine(P, 'PE01');
  const shown = await page.getByLabel(label).first().waitFor({ timeout: 15000 }).then(() => true, () => false);
  E.check('BATCHNAME', 'the machine page shows the batch name', shown, label);
  await page.screenshot({ path: 'screenshots/BATCHNAME_machine.png' });
  await page.getByRole('button', { name: /^Start cycle/ }).first().click({ timeout: 20000 });
  const pre = await page.getByRole('textbox', { name: 'Run name' }).inputValue({ timeout: 15000 }).catch(() => '');
  E.check('BATCHNAME', 'start cycle 1 is prefilled with the batch\'s run', pre === `PE01/${run}`, pre);
  await E.go(P, '/machines'); await E.startCycle(P, 'PE01', { when: new Date(Date.now() - 1800e3), where: 'batch name start' });
  let rn = ''; for (let i = 0; i < 30 && !rn; i++) { await page.waitForTimeout(1000); rn = q(`select run_no from cycles where batch_id='${bid}' and status='running'`); }
  E.check('BATCHNAME', 'the cycle is saved with that run name', rn === `PE01/${run}`, rn);
  await E.go(P, '/batches');
  await page.getByRole('searchbox', { name: 'Search batches' }).fill(`pe01 ${run.slice(0, 5)}`);
  const growing = page.getByRole('button', { name: /^Growing/ }).first(); if (await growing.isVisible().catch(() => false)) await growing.click();
  const found = await page.getByLabel(label).first().waitFor({ timeout: 10000 }).then(() => true, () => false);
  E.check('BATCHNAME', 'Batches search "pe01 <run>" finds it by its name', found, label);
  await page.screenshot({ path: 'screenshots/BATCHNAME_batches.png' });
  await E.go(P, `/result?q=${encodeURIComponent(`PE01/${run}`)}`);
  const res = await page.getByText(`PE01 ${run}`, { exact: true }).or(page.getByLabel(label)).first().waitFor({ timeout: 15000 }).then(() => true, () => false);
  if (!res) await page.screenshot({ path: 'screenshots/BATCHNAME_result_fail.png' });
  E.check('BATCHNAME', 'result sheet opens by the name PE01/<run>', res, '');
  // Make a batch (Batches): pick the machine → the run name is filled in
  await E.go(P, '/batches?make=1');
  await page.getByRole('combobox', { name: 'Machine for batch name' }).selectOption({ label: 'PE07' });
  const r7 = await page.getByRole('textbox', { name: 'Run name' }).inputValue();
  E.check('BATCHNAME', 'Make a batch: picking PE07 fills its run name', new RegExp(`^${MON}\\d{2}-${YY}$`).test(r7), r7);
  await page.screenshot({ path: 'screenshots/BATCHNAME_make.png' });
} catch (e) { await page.screenshot({ path: 'screenshots/BATCHNAME_fail.png', fullPage: true }).catch(() => {}); E.check('BATCHNAME', 'flow', false, String(e).slice(0, 200)); }
finally {
  if (bid) q(`delete from readings where cycle_id in (select id from cycles where batch_id='${bid}'); delete from cycle_cell_heights where cycle_id in (select id from cycles where batch_id='${bid}');
    delete from photos where entity_id='${bid}' or entity_id in (select id from cycles where batch_id='${bid}'); update machine_state set cycle_id=null, batch_id=null where machine_id='${PE01}';
    delete from cycles where batch_id='${bid}'; update seeds set status='available' where id in (select seed_id from batch_cells where batch_id='${bid}');
    delete from batch_molies where batch_id='${bid}'; delete from batch_cells where batch_id='${bid}'; delete from batches where id='${bid}'`);
  q(`update machine_state set state='prep_needed', cycle_id=null, batch_id=null, checklist_run_id=null, since='2026-04-30 18:30:00+00', updated_at='2026-04-30 18:30:00+00' where machine_id='${PE01}'`);
  await P.browser.close(); process.exit(0);
}
