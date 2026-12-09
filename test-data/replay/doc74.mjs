// Document 74 (owner 08-12-2026): PE05/MAY-01-26, 9 blocks 20x20 — test run to find bugs, not data entry.
// Buy 9 blocks → batch on PE05 → sheet cycle 6 → laser (Separate + Side DLC) + polish → cycle 7 → laser (separate pieces) →
// cut the 9 blocks: 9 new seeds + 19 sub-blocks (each block keeps its number and gives 1 sub-block; one block gives 2) → check stock.
//   node test-data/replay/doc74.mjs      (local only; FROM=<step> to resume)
import fs from 'node:fs';
import * as E from './engine.mjs';
const D = JSON.parse(fs.readFileSync(new URL('./data/doc74_pe05_may01-26.json', import.meta.url)));
const [C6, C7] = D.cycles; const day = 86_400_000;
const grid = (arr) => Object.fromEntries(arr.map((h, i) => [i + 1, h]));
const spots = [[1, 2], [1, 3], [2, 1], [2, 2], [2, 3], [2, 4], [3, 1], [3, 2], [3, 3]];   // 20 mm in the 80 mm holder: round 12-spot layout (4×4 without corners), 9 used

E.exec(`insert into parties(name, kind) select 'MSV', 'supplier' where not exists (select 1 from parties where name = 'MSV')`);
const P = await E.floorPhone('DOC74 phone', E.at(D.purchase.date, '10:00 AM')); const { page } = P;
const pur = () => E.sql(`select id, purchase_no from purchases where notes = '${D.purchase.notes}'`)[0];
const blocks = () => E.sql(`select id, block_no, barcode from blocks where purchase_id = '${pur().id}' order by (regexp_replace(block_no, '\\D', '', 'g'))::bigint`);
const batchId = () => E.sql(`select id from batches where notes like 'DOC74%' order by created_at desc limit 1`)[0]?.id;
const batchNo = () => E.sql(`select batch_no from batches where id = '${batchId()}'`)[0]?.batch_no;
// this batch's chocolate (the newest chocolate in the DB can belong to another batch)
const choc = () => E.sql(`select h.chocolate_no from cycles y join chocolates h on h.id = y.output_chocolate_id where y.batch_id = '${batchId()}' order by y.cycle_no desc limit 1`)[0].chocolate_no;
const cyclesDone = () => Number(E.sql(`select count(*) n from cycles where batch_id = '${batchId()}' and status = 'completed'`)[0].n);

// owner 09-12-2026 "not able to issue to laser": separated pieces in the lab can go to the laser again (batch page + Laser issue list)
async function laserAgainCheck(when) {
  await E.go(P, `/batch?id=${batchId()}`); await page.waitForTimeout(2500);
  const again = page.getByRole('link', { name: /^Send pieces to laser/ }); const ok1 = await again.first().isVisible().catch(() => false);
  E.check('DOC74', `${when}: batch page offers "Send pieces to laser again"`, ok1, ok1 ? await again.first().innerText() : 'no link');
  await E.go(P, '/laser?new=1'); const sec = page.getByRole('region', { name: 'Pieces of a batch' });
  const ok2 = await sec.waitFor({ timeout: 8000 }).then(() => true, () => false);
  E.check('DOC74', `${when}: Laser → Issue lists the batch's pieces ("Pieces of a batch")`, ok2 && (await sec.innerText()).includes(batchNo()), ok2 ? (await sec.innerText()).replace(/\n/g, ' · ') : 'no section');
  await E.shot(page, 'DOC74_laser_again_issue', true);
  if (ok2) { await sec.getByRole('link').filter({ hasText: batchNo() }).first().click(); await page.waitForTimeout(2000);
    const t = (await page.locator('main').innerText()).match(/(\d+) pcs · [\d.]+ ct/); E.check('DOC74', `${when}: "Pick all" puts the 9 pieces in the laser issue`, t?.[1] === '9', t?.[0] ?? 'none');
    await E.shot(page, 'DOC74_laser_again_picked', true); }
  await E.go(P, '/');
}
const steps = {
  async purchase() {
    if (pur()) return;
    await E.onlineSession(P, 'Gopal'); await page.goto(`${E.APP}/purchase`);
    await page.getByRole('button', { name: 'Blocks', exact: true }).click({ timeout: 20000 });
    const [dd, mm, yy] = D.purchase.date.split('-'); await page.locator('input[type=date]').fill(`20${yy}-${mm}-${dd}`);
    await page.getByLabel('Supplier').selectOption({ label: 'MSV' }).catch(() => {});
    await page.getByRole('textbox', { name: 'Notes' }).fill(D.purchase.notes);
    await page.getByText(/^Paste from Excel/).click();
    await page.locator('textarea').fill(D.purchase.rows.map((r) => [r.ct, r.l, r.w, r.h].join('\t')).join('\n'));
    await page.getByRole('button', { name: 'Add pasted rows' }).click();
    await page.locator('input[type=file]').last().setInputFiles(E.PHOTO); await page.getByAltText('Photo of the purchased blocks').waitFor();
    await E.shot(page, 'DOC74_purchase', true);
    await page.getByRole('button', { name: 'Save purchase' }).click(); await E.pin(page, 'Gopal');
    await page.getByRole('heading', { name: /^Saved / }).waitFor({ timeout: 30000 });
    await E.offlineAgain(P);
    const t = E.sql(`select weight_ct::float wt, total_pcs n from purchases where id = '${pur().id}'`)[0];
    E.check('DOC74', 'purchase: 9 blocks 154.25 ct', t.n === 9 && Math.abs(t.wt - 154.25) < 0.001, JSON.stringify(t));
  },
  async C6() {
    await E.runCycle(P, 'PE05', C6, { lot: D.lot, heights: grid(C6.start_grid), where: 'DOC74 C6',
      load: { pieces: blocks().map((b) => b.barcode), spots, seedSize: 20, recipe: D.recipe, seedMake: 'MSV', moly: D.moly, notes: 'DOC74 PE05/MAY-01-26' } });
  },
  async 'C6-C7'() {
    const t1 = new Date(E.at(...C6.close).getTime() + day / 4), t2 = new Date(E.at(...C7.start).getTime() - 3 * day);
    await E.tick(P, t1); await E.as(P, 'Gopal');
    await E.laserIssue(P, { pieces: [choc()], processes: ['Separate', 'Side DLC'], to: 'Lalit', where: 'DOC74 C6-C7' });
    await E.tick(P, t2); await E.as(P, 'Gopal');
    await E.laserReceiveSeparate(P, { to: 'Lalit', heights: D.between.laser, total: D.between.total, where: 'DOC74 C6-C7' });
    await E.settle(P, 'DOC74 C6-C7 laser');
    await laserAgainCheck('after the C6 laser separation');
    await E.polish(P, { batchId: batchId(), to: 'Pinal', heights: D.between.polish, where: 'DOC74 C6-C7', sendAt: new Date(t2.getTime() + 3600e3), backAt: new Date(E.at(...C7.start).getTime() - day) });
  },
  async C7() { await E.runCycle(P, 'PE05', C7, { lot: D.lot, where: 'DOC74 C7', batchNo: batchNo() }); E.check('DOC74', `C7 on PE05 is cycle 2 of ${batchNo()}`, cyclesDone() === 2, `${cyclesDone()} done`); },
  async laserAfter() {   // the chocolate after the end → laser → the 9 blocks back, separated
    const t1 = new Date(E.at(...C7.close).getTime() + day / 4); await E.tick(P, t1); await E.as(P, 'Gopal');
    await E.laserIssue(P, { pieces: [choc()], processes: ['Separate'], to: 'Lalit', where: 'DOC74 after' });
    await E.tick(P, new Date(t1.getTime() + day / 2)); await E.as(P, 'Gopal');
    await E.laserReceiveSeparate(P, { to: 'Lalit', heights: C7.final_grid.map((h) => Math.round((h - 0.01) * 100) / 100), total: D.after.laser_total, where: 'DOC74 after' });
    await E.settle(P, 'DOC74 after laser');
  },
  async cut() {   // 9 blocks → 9 new seeds + 19 sub-blocks
    const bs = blocks().map((b) => b.block_no);
    const t = new Date(E.at(...C7.close).getTime() + 2 * day); await E.tick(P, t); await E.as(P, 'Gopal');
    const done = Number(E.sql(`select count(*) n from blocks k join blocks par on par.id = k.parent_block_id where par.block_no in (${bs.map((b) => `'${b}'`).join(',')})`)[0].n) > 0;
    if (!done) {   // resume: already cut → only the checks below
    const open = Number(E.sql(`select count(*) n from laser_job_inputs i join blocks k on k.id = i.piece_id where i.status = 'pending' and k.block_no in (${bs.map((b) => `'${b}'`).join(',')})`)[0].n);
    if (!open) {   // resume: already issued
      await E.laserIssue(P, { pieces: bs, processes: ['Slice'], to: 'Lalit', remarks: 'Cut: 1 seed + sub-blocks each', where: 'DOC74 cut' });
      await E.settle(P, 'DOC74 cut issue');
    }
    await E.tick(P, new Date(t.getTime() + day / 2)); await E.as(P, 'Gopal');
    await E.laserSlice(P, { to: 'Lalit', parts: D.after.cuts, pick: bs, where: 'DOC74 cut' });
    await E.settle(P, 'DOC74 cut');
    }
    const ids = blocks().map((b) => `'${b.id}'`).join(',');
    const seeds = E.sql(`select count(*) n from seeds where origin = 'slice' and from_block_id in (${ids})`)[0].n;
    const subs = E.sql(`select count(*) n from blocks where parent_block_id in (${ids})`)[0].n;
    const total = 9 + Number(subs);
    E.check('DOC74', 'cut after the end: 9 new seeds (one from each block)', Number(seeds) === 9, `${seeds} seeds`);
    E.check('DOC74', 'cut after the end: 19 sub-blocks (9 blocks keep their number + 10 new; block 5 gave 3)', total === 19, `9 + ${subs} new = ${total}`);
    const five = E.sql(`select count(*) n from blocks where parent_block_id = (select id from blocks where block_no = '${bs[4]}')`)[0].n;
    E.check('DOC74', `block 5 (${bs[4]}) → 3 sub-blocks (itself + 2 new) + 1 seed`, Number(five) === 2, `${five} new`);
    await E.onlineSession(P, 'Gopal');   // the piece history is read online (a PIN checked by the server)
    const b0 = bs[0]; await E.go(P, `/piece?q=${b0}`); await page.waitForTimeout(2000); await E.shot(page, 'DOC74_block_after_cut', true);
    const kid = E.sql(`select block_no from blocks where parent_block_id = (select id from blocks where block_no = '${b0}') limit 1`)[0]?.block_no;
    if (kid) { await E.go(P, `/piece?q=${kid}`); await page.waitForTimeout(2000); await E.shot(page, 'DOC74_sub_block_page', true);
      const txt = await page.locator('main').innerText(); E.check('DOC74', `sub-block page ${kid} shows where it was cut from (${b0})`, txt.includes(b0), txt.slice(0, 200).replace(/\n/g, ' · ')); }
  },
};
const order = Object.keys(steps); const from = process.env.FROM; const k = from ? order.indexOf(from) : 0;
for (const n of process.env.ONLY ? [process.env.ONLY] : order.slice(k < 0 ? 0 : k)) {   // ONLY=<step>: that step alone
  console.log('  step', n);
  try { await steps[n](); } catch (e) { await E.shot(page, `DOC74_FAIL_${n}`.replace(/\W+/g, '_'), true); console.log('ERROR', n, e.message.split('\n').slice(0, 4).join(' | ')); break; }
}
fs.writeFileSync(new URL('./out/doc74.json', import.meta.url), JSON.stringify({ results: E.results, stats: E.stats }, null, 1));
console.log('notes', JSON.stringify(E.stats.notes.slice(-15)));
await P.browser.close(); process.exit(0);
