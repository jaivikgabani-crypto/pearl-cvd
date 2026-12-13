// MIX-25 (owner 08-12-2026): purchase the 50 EDP seeds of MIX-25.xlsx, load the 36 marked "PE23/DEC01-26" on PE23
// (6 rows 5-6-7-7-6-5 as on the plate photo), keep the 14 marked "Hold" in stock, start cycle 1 (uses the batch plotting photo).
//   node test-data/replay/mix25.mjs        (local only)
import fs from 'node:fs';
import * as E from './engine.mjs';
const D = JSON.parse(fs.readFileSync(new URL('./data/mix25_purchase.json', import.meta.url)));
const PLATE = new URL('./data/mix25_plate.jpg', import.meta.url).pathname;
const rows = D.rows, load = rows.filter((r) => r.loading === 'PE23/DEC01-26'), hold = rows.filter((r) => r.loading === 'Hold');
// 10 mm seed in the 80 mm holder → 8×8 grid; rows 2-7 centred: 5, 6, 7, 7, 6, 5 pieces
const SHAPE = [[2, 2, 6], [3, 2, 7], [4, 1, 7], [5, 1, 7], [6, 2, 7], [7, 2, 6]];
const spots = SHAPE.flatMap(([r, a, b]) => Array.from({ length: b - a + 1 }, (_, k) => [r, a + k]));

E.exec(`insert into parties(name, kind) select 'EDP', 'supplier' where not exists (select 1 from parties where name = 'EDP')`);   // master data
const before = Number(E.sql(`select count(*) n from seeds`)[0].n);
const P = await E.floorPhone('MIX-25 phone', E.at('05-12-26', '10:00 AM')); const { page } = P;

// 1. purchase (online, server numbers); skipped when already bought (re-run)
const bought = Number(E.sql(`select count(*) n from purchases where notes = 'MIX-25/EDP SEEDS'`)[0].n) > 0;
if (!bought) {
await E.onlineSession(P, 'Gopal');
await page.goto(`${E.APP}/purchase`);
await page.getByRole('button', { name: 'Seeds', exact: true }).click({ timeout: 20000 });
await page.locator('input[type=date]').fill('2026-12-05');
await page.getByLabel('Supplier').selectOption({ label: 'EDP' });
await page.getByRole('textbox', { name: 'Notes' }).fill('MIX-25/EDP SEEDS');
await page.getByLabel('Size family').selectOption('10/10');
await page.getByText(/^Paste from Excel/).click();
await page.locator('textarea').fill(rows.map((r) => [r.ct, r.l, r.w, r.h].join('\t')).join('\n'));
await page.getByRole('button', { name: 'Add pasted rows' }).click();
await page.locator('input[type=file]').last().setInputFiles(new URL('./data/mix25_plate.jpg', import.meta.url).pathname);   // purchase photo (needed since 08-12-2026)
await page.getByAltText('Photo of the purchased seeds').waitFor();
await E.shot(page, 'MIX25_purchase', true);
await page.getByRole('button', { name: 'Save purchase' }).click(); await E.pin(page, 'Gopal');
await page.getByRole('heading', { name: /^Saved / }).waitFor({ timeout: 30000 });
await E.shot(page, 'MIX25_purchase_saved', true);
await E.offlineAgain(P);
}
const got = E.sql(`select s.barcode, s.seed_no, s.weight::float ct, s.length::float l, s.width::float w, s.height::float h from seeds s join purchases p on p.id = s.purchase_id
  where p.notes = 'MIX-25/EDP SEEDS' order by (regexp_replace(s.seed_no, '^.*_', ''))::int`);
const same = got.length === 50 && rows.every((r, i) => got[i] && got[i].ct === r.ct && got[i].l === r.l && got[i].w === r.w && got[i].h === r.h);
E.check('MIX25', 'purchase: 50 seeds, every ct / L / W / H as on the sheet', same, `${got.length} seeds · ${got.slice(0, 2).map((g) => `${g.seed_no} ${g.ct}ct ${g.l}×${g.w}×${g.h}`).join(' | ')}`);
const total = E.sql(`select weight_ct::float wt, total_pcs n, (select name from parties where id = party_id) sup from purchases where notes = 'MIX-25/EDP SEEDS'`)[0];
E.check('MIX25', 'purchase total 59.13 ct, 50 pcs, supplier EDP', Math.abs(total.wt - 59.13) < 0.005 && total.n === 50 && total.sup === 'EDP', JSON.stringify(total));

// 2. make the batch on PE23: Sr.No 1-36 in cell order (row by row), plate photo, moly stacking (none on the sheet)
await E.tick(P, E.at('05-12-26', '04:00 PM')); await E.as(P, 'Gopal');
if (E.sql(`select s.state from machine_state s join machines m on m.id = s.machine_id where m.code = 'PE23'`)[0].state !== 'available') await E.checklist(P, 'PE23', null, { where: 'MIX25' });
const bar = got.map((g) => g.barcode);
await E.loadBatch(P, 'PE23', { pieces: bar.slice(0, load.length), spots, seedSize: 10, recipe: 'M-1', seedMake: 'EDP', photo: PLATE,
  moly: 'TEST: not on the MIX-25 sheet', notes: 'MIX-25/EDP SEEDS · PE23/DEC01-26', where: 'MIX25' });
await E.settle(P, 'MIX25 load');
const b = E.sql(`select b.id, b.batch_no, b.total_pieces n, b.total_weight::float tw, (select name from people where id = b.created_by) by_,
  (select count(*) from photos where entity_type = 'batch' and entity_id = b.id) ph from batches b join machines m on m.id = b.machine_id where m.code = 'PE23' order by b.created_at desc limit 1`)[0];
const cells = E.sql(`select bc.cell_no, bc.row, bc.col, s.seed_no from batch_cells bc join seeds s on s.id = bc.seed_id where bc.batch_id = '${b.id}' order by bc.cell_no`);
const rowWise = cells.every((c, i) => i === 0 || c.row > cells[i - 1].row || (c.row === cells[i - 1].row && c.col > cells[i - 1].col));
const order = cells.every((c, i) => c.seed_no === got[i].seed_no);
const sumLoad = Math.round(load.reduce((s, r) => s + r.ct, 0) * 100) / 100;
E.check('MIX25', `batch ${b.batch_no}: 36 seeds, ${sumLoad} ct, made by Gopal, plotting photo kept`, b.n === 36 && Math.abs(b.tw - sumLoad) < 0.005 && b.by_ === 'Gopal' && Number(b.ph) === 1, JSON.stringify(b));
E.check('MIX25', 'cells numbered row by row, Sr.No 1-36 in cell 1-36', rowWise && order, cells.slice(0, 8).map((c) => `${c.cell_no}:r${c.row}c${c.col}`).join(' '));
const left = E.sql(`select s.seed_no, s.status from seeds s join purchases p on p.id = s.purchase_id where p.notes = 'MIX-25/EDP SEEDS' and s.id not in (select seed_id from batch_cells where seed_id is not null)`);
E.check('MIX25', '14 "Hold" seeds stay in stock (available)', left.length === hold.length && left.every((x) => x.status === 'available'), `${left.length}: ${left.slice(0, 3).map((x) => x.seed_no).join(', ')}…`);

// 3. start cycle 1 (no new photo: the batch photo is used)
await E.tick(P, E.at('05-12-26', '06:00 PM')); await E.as(P, 'Gopal');
await E.startCycle(P, 'PE23', { when: E.at('05-12-26', '06:00 PM'), runNo: 'PE23/DEC01-26', where: 'MIX25 CY-1' });
await E.settle(P, 'MIX25 start');
const c1 = E.sql(`select c.status, (select count(*) from photos ph where ph.entity_type = 'cycle' and ph.entity_id = c.id and ph.kind = 'plotting') ph,
  (select count(*) from photos ph where ph.entity_type = 'cycle' and ph.entity_id = c.id and ph.storage_path = (select storage_path from photos where entity_type = 'batch' and entity_id = '${b.id}' limit 1)) same
  from cycles c where c.batch_id = '${b.id}' and c.cycle_no = 1`)[0];
E.check('MIX25', 'cycle 1 running on PE23 with the plate photo as its plotting photo', c1?.status === 'running' && Number(c1.same) === 1, JSON.stringify(c1));
await E.go(P, `/batch?id=${b.id}`); await page.waitForTimeout(1500); await E.shot(page, 'MIX25_batch_page', true);
fs.writeFileSync(new URL('./out/mix25.json', import.meta.url), JSON.stringify({ results: E.results ?? null, stats: E.stats, batch: b, cells }, null, 1));
console.log('seeds before', before, 'after', Number(E.sql(`select count(*) n from seeds`)[0].n));
await P.browser.close(); process.exit(0);
