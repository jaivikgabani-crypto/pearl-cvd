// PE08 NOV01-26 (owner 08-12-2026): buy 41 blocks (with seed) → laser slices each into two (the block keeps its number,
// the slice becomes a new seed) → batch of 69 on PE08 (41 new seeds + 28 blocks) → cycle 1 with the main sheet details and readings.
//   node test-data/replay/pe08.mjs        (local only)
import fs from 'node:fs';
import * as E from './engine.mjs';
const D = JSON.parse(fs.readFileSync(new URL('./data/pe08_nov01-26.json', import.meta.url)));
const PLOT = new URL('./data/pe08_plotting.jpg', import.meta.url).pathname;
const M = D.main, pc = Object.fromEntries(D.pieces.map((p) => [p.sr, p]));
const NOTE = 'PE08/NOV01-26';
const P = await E.floorPhone('PE08 phone', E.at('06-12-26', '10:00 AM')); const { page } = P;

// 1. purchase the 41 blocks (with a photo: needed at purchase since 08-12-2026; the real photos come later → test photo)
if (!E.sql(`select 1 from purchases where notes = '${NOTE}'`).length) {
  await E.onlineSession(P, 'Gopal');
  await page.goto(`${E.APP}/purchase`);
  await page.getByRole('button', { name: 'Blocks', exact: true }).click({ timeout: 20000 });
  await page.locator('input[type=date]').fill('2026-12-06');
  await page.getByRole('textbox', { name: 'Notes' }).fill(NOTE);
  await page.getByText(/^Paste from Excel/).click();
  await page.locator('textarea').fill(D.buy.map((r) => [r.ct, r.l, r.w, r.h].join('\t')).join('\n'));
  await page.getByRole('button', { name: 'Add pasted rows' }).click();
  await page.getByRole('button', { name: 'Save purchase' }).click();
  const refused = await page.getByText('Take a photo of the purchased pieces, or a photo on every row.').waitFor({ timeout: 3000 }).then(() => true, () => false);
  E.check('PE08', 'purchase without a photo is refused', refused);
  await page.locator('input[type=file]').last().setInputFiles(E.PHOTO);
  await page.getByAltText('Photo of the purchased blocks').waitFor();
  await E.shot(page, 'PE08_purchase', true);
  await page.getByRole('button', { name: 'Save purchase' }).click(); await E.pin(page, 'Gopal');
  await page.getByRole('heading', { name: /^Saved / }).waitFor({ timeout: 30000 });
  await E.shot(page, 'PE08_purchase_saved', true);
  await E.offlineAgain(P);
}
const pur = E.sql(`select id, weight_ct::float wt, total_pcs n, (select count(*) from photos where entity_type = 'purchase' and entity_id = purchases.id) ph from purchases where notes = '${NOTE}'`)[0];
// bought sizes: as issued to the laser once sliced (the block itself is smaller afterwards)
const bought = E.sql(`select k.id, k.block_no, coalesce(i.issue_weight, k.weight)::float ct, coalesce(i.issue_length, k.length)::float l, coalesce(i.issue_width, k.width)::float w, coalesce(i.issue_height, k.height)::float h
  from blocks k left join laser_job_inputs i on i.piece_id = k.id where k.purchase_id = '${pur.id}' order by (regexp_replace(k.block_no, '\\D', '', 'g'))::bigint`);
const sameBuy = bought.length === 41 && D.buy.every((r, i) => bought[i].ct === r.ct && bought[i].l === r.l && bought[i].w === r.w && bought[i].h === r.h);
E.check('PE08', 'purchase: 41 blocks, 126.17 ct, every ct / L / W / H as on the sheet, photo kept', sameBuy && Math.abs(pur.wt - 126.17) < 0.005 && pur.n === 41 && Number(pur.ph) === 1,
  `${bought.length} blocks ${pur.wt} ct, photos ${pur.ph} · ${bought.slice(0, 2).map((b) => `${b.block_no} ${b.ct}`).join(' | ')}`);

// 2. laser: slice every block into 2 (block keeps its number = sheet "block" row, new slice = sheet "Seed" row)
const blockOf = (j) => bought[j - 1];
const sliced = (j) => E.sql(`select 1 from seeds where origin = 'slice' and from_block_id = '${blockOf(j).id}'`).length > 0;
const issued = E.sql(`select 1 from laser_job_inputs where piece_id = '${bought[0].id}'`).length > 0;
if (!issued) {
  await E.tick(P, E.at('06-12-26', '12:00 PM')); await E.as(P, 'Gopal');
  await E.laserIssue(P, { pieces: bought.map((b) => b.block_no), processes: ['Slice'], to: 'Raj', remarks: 'Double slicing 1/2', where: 'PE08 slice' });
  await E.settle(P, 'PE08 laser issue');
}
const todo = D.pairs.filter((x) => !sliced(x.buy));   // resumable: only the blocks not cut yet
if (todo.length) {
  await E.tick(P, E.at('06-12-26', '06:00 PM')); await E.as(P, 'Gopal');
  const parts = todo.map((x) => { const k = pc[x.block], s = pc[x.seed]; return [{ ct: k.ct, l: k.l, w: k.w, h: k.h }, { ct: s.ct, l: s.l, w: s.w, h: s.h }]; });
  await E.laserSlice(P, { to: 'Raj', parts, pick: todo.map((x) => blockOf(x.buy).block_no), where: 'PE08 slice' });
  await E.settle(P, 'PE08 slice');
}
const after = D.pairs.map((x) => {
  const b = E.sql(`select weight::float ct, length::float l, width::float w, height::float h from blocks where id = '${blockOf(x.buy).id}'`)[0];
  const s = E.sql(`select barcode, seed_no, weight::float ct, length::float l, width::float w, height::float h from seeds where origin = 'slice' and from_block_id = '${blockOf(x.buy).id}' and deleted_at is null`);
  return { x, b, s };
});
const okSlice = after.every(({ x, b, s }) => b.ct === pc[x.block].ct && s.length === 1 && s[0].ct === pc[x.seed].ct && s[0].h === pc[x.seed].h && s[0].l === pc[x.seed].l);
E.check('PE08', '41 blocks sliced: each block keeps its number with the sheet block ct, each slice is a new seed with the sheet seed ct / L / W / H', okSlice,
  after.filter(({ x, b, s }) => !(b.ct === pc[x.block].ct && s.length === 1 && s[0].ct === pc[x.seed].ct)).slice(0, 3).map(({ x }) => `pair ${x.buy}`).join(', ') || `${after.length} pairs`);

// 3. batch on PE08: SR 1-69 in cell order (41 new seeds, then the blocks of SR 42-69), plotting drawing as the photo
const bySr = {};
for (const { x, s } of after) { bySr[x.seed] = { kind: 'seed', code: s[0]?.barcode }; bySr[x.block] = { kind: 'block', code: blockOf(x.buy).block_no }; }
const loadSr = D.pieces.filter((p) => p.loading.startsWith('PE-08')).map((p) => p.sr);
const blockBar = Object.fromEntries(E.sql(`select block_no, barcode from blocks where purchase_id = '${pur.id}'`).map((r) => [r.block_no, r.barcode]));
const scan = loadSr.map((sr) => (bySr[sr].kind === 'seed' ? bySr[sr].code : blockBar[bySr[sr].code]));
// 8 mm seed, 80 mm holder: rows 2-9 with 8, 8, 10, 9, 9, 9, 8, 8 pieces (69); the exact spots of the drawing are not transcribed
const n = 10, inC = (r, c) => Math.hypot((c - 0.5) * 8 - 40, (r - 0.5) * 8 - 40) <= 40;
const per = { 2: 8, 3: 8, 4: 10, 5: 9, 6: 9, 7: 9, 8: 8, 9: 8 };
const spots = Object.entries(per).flatMap(([r, k]) => Array.from({ length: n }, (_, i) => [Number(r), i + 1]).filter(([rr, c]) => inC(rr, c)).slice(0, k));
const mine = () => E.sql(`select b.id, b.batch_no from batches b join machines m on m.id = b.machine_id where m.code = 'PE08' and b.notes like 'PE08/NOV01-26%' order by b.created_at desc limit 1`)[0];
if (!mine()) {
  const ck = M.checklist;
  await E.tick(P, E.at('07-12-26', '05:30 AM')); await E.as(P, ck.window);
  if (E.sql(`select s.state from machine_state s join machines m on m.id = s.machine_id where m.code = 'PE08'`)[0].state !== 'available') await E.checklist(P, 'PE08', ck, { where: 'PE08' });
  await E.tick(P, E.at('07-12-26', '06:30 AM')); await E.as(P, ck.layout_made);
  await E.loadBatch(P, 'PE08', { pieces: scan, spots, seedSize: 8, recipe: M.recipe, seedMake: M.seed_make, photo: PLOT, moly: M.moly,
    notes: `${NOTE} · PE-08-NOV-01-26-69-PC · ${M.separation}`, where: 'PE08' });
  await E.settle(P, 'PE08 load');
}
const b = E.sql(`select b.id, b.batch_no, b.total_pieces n, b.total_weight::float tw, b.moly_stacking_text moly, b.seed_make, (select name from recipes where id = b.recipe_id) recipe,
  (select name from people where id = b.created_by) by_ from batches b where b.id = '${mine().id}'`)[0];
const cells = E.sql(`select bc.cell_no, coalesce(s.barcode, k.barcode) code from batch_cells bc left join seeds s on s.id = bc.seed_id left join blocks k on k.id = bc.block_id where bc.batch_id = '${b.id}' order by bc.cell_no`);
E.check('PE08', `batch ${b.batch_no}: 69 pcs, 106.47 ct (= R.Sw on the main sheet), P-1, MSV, moly as written, made by SD`,
  b.n === 69 && Math.abs(b.tw - 106.47) < 0.005 && b.recipe === M.recipe && b.seed_make === M.seed_make && b.moly === M.moly && b.by_ === 'SD', JSON.stringify(b));
E.check('PE08', 'cells 1-69 hold SR 1-69 (41 new seeds, then 28 blocks)', cells.length === 69 && cells.every((c, i) => c.code === scan[i]), `${cells.length} cells`);

// 4. cycle 1: start 07-12-26 07:53 AM, run no NOV-01-26, microscope SD; then the 12 readings of the main sheet
if (!E.sql(`select 1 from cycles where batch_id = '${b.id}'`).length) {
  const t0 = E.at(...M.start);
  await E.tick(P, t0); await E.as(P, M.checklist.final);
  await E.startCycle(P, 'PE08', { when: t0, runNo: M.run_no, microscope: M.microscope, remark: 'H2 500 sccm', where: 'PE08 CY-1' });
  for (let i = 0; i < M.readings.length; i++) await E.reading(P, 'PE08', M.readings[i], { first: i === 0, where: 'PE08 CY-1' });
  await E.settle(P, 'PE08 readings');
}
const c = E.sql(`select c.status, c.cycle_no, c.start_at, c.run_no, c.microscope_by_name mic, (select count(*) from readings where cycle_id = c.id) nread,
  (select count(*) from photos ph where ph.entity_type = 'cycle' and ph.entity_id = c.id and ph.storage_path = (select storage_path from photos where entity_type = 'batch' and entity_id = '${b.id}' limit 1)) plot
  from cycles c where c.batch_id = '${b.id}' order by c.cycle_no desc limit 1`)[0];
E.check('PE08', 'cycle 1 running on PE08 from 07-12-26 07:53, run NOV-01-26, microscope SD, plotting drawing as its photo, 12 readings',
  c?.status === 'running' && c.cycle_no === 1 && Number(c.nread) === 12 && Number(c.plot) === 1 && c.mic === 'SD', JSON.stringify(c));
const rest = E.sql(`select k.block_no, k.status from blocks k where k.purchase_id = '${pur.id}' and k.id not in (select block_id from batch_cells where block_id is not null)`);
E.check('PE08', '13 blocks not loaded (SR 70-78 ok, 79-82 reject) stay in stock', rest.length === 13 && rest.every((r) => r.status === 'available'), `${rest.length}: ${rest.map((r) => r.status).join(',')}`);

// 5. piece page of a new seed shows the purchase photo (walks back to the block it was sliced from)
await E.onlineSession(P, 'Gopal');
await page.goto(`${E.APP}/piece?q=${encodeURIComponent(after[0].s[0].seed_no)}`); await page.getByText('Photos').first().waitFor({ timeout: 20000 }).catch(() => {});
await page.getByAltText('purchase').first().waitFor({ timeout: 20000 }).catch(() => {});
const purPhoto = await page.getByAltText('purchase').count();
await E.shot(page, 'PE08_new_seed_page', true);
E.check('PE08', 'piece page of a sliced seed shows the photo of the purchase', purPhoto > 0, `${purPhoto} purchase photo(s)`);
await E.go(P, `/batch?id=${b.id}`); await page.waitForTimeout(1500); await E.shot(page, 'PE08_batch_page', true);
fs.writeFileSync(new URL('./out/pe08.json', import.meta.url), JSON.stringify({ results: E.results, stats: E.stats, batch: b, cycle: c }, null, 1));
await P.browser.close(); process.exit(0);
