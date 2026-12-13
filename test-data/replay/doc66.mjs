// Document 66 (owner 08-12-2026): the PE13/JUN-01-26 lot from purchase to the owner — test run to find bugs, not data entry.
// Buy 37 MSV seeds → batch on PE05 → C1 → laser (Separate + Side DLC, 5 pcs held) → polish → held pieces back to stock →
// C2 on PE19 → laser + polish → C3 → laser + polish → C4 (final) → laser (separate into pieces) → final details → issue to owner.
//   node test-data/replay/doc66.mjs      (local only; FROM=<step> to resume)
import fs from 'node:fs';
import * as E from './engine.mjs';
const D = JSON.parse(fs.readFileSync(new URL('./data/doc66_pe13_jun01-26.json', import.meta.url)));
const [C1, C2, C3, C4] = D.cycles; const day = 86_400_000;
const grid = (arr) => Object.fromEntries(arr.map((h, i) => [i + 1, h]));
// 37 seeds of 10 mm in the 80 mm holder (8×8 grid): rows 2-7 = 5, 6, 7, 7, 6, 6 pieces
const SHAPE = [[2, 2, 6], [3, 2, 7], [4, 1, 7], [5, 1, 7], [6, 2, 7], [7, 2, 7]];
const spots = SHAPE.flatMap(([r, a, b]) => Array.from({ length: b - a + 1 }, (_, k) => [r, a + k]));

E.exec(`insert into parties(name, kind) select 'MSV', 'supplier' where not exists (select 1 from parties where name = 'MSV')`);   // master data
const P = await E.floorPhone('DOC66 phone', E.at(D.purchase.date, '10:00 AM')); const { page } = P;
const batchId = () => E.sql(`select id from batches where notes like 'DOC66%' order by created_at desc limit 1`)[0]?.id;
const batchNo = () => E.sql(`select batch_no from batches where id = '${batchId()}'`)[0]?.batch_no;
// this batch's chocolate (the newest chocolate in the DB can belong to another batch)
const choc = () => E.sql(`select h.chocolate_no from cycles y join chocolates h on h.id = y.output_chocolate_id where y.batch_id = '${batchId()}' order by y.cycle_no desc limit 1`)[0].chocolate_no;
const cyclesDone = () => Number(E.sql(`select count(*) n from cycles where batch_id = '${batchId()}' and status = 'completed'`)[0].n);
const seedsBought = () => E.sql(`select s.barcode, s.seed_no from seeds s join purchases p on p.id = s.purchase_id where p.notes = '${D.purchase.notes}' order by (regexp_replace(s.seed_no, '^.*_', ''))::int`);

async function between(prev, next, b, { holdCells = [] } = {}) {
  const t1 = new Date(E.at(...prev.close).getTime() + day / 4), t2 = new Date(E.at(...next.start).getTime() - 2 * day);
  const rcvOnly = !!process.env.RECEIVE_ONLY; delete process.env.RECEIVE_ONLY;
  if (process.env.SKIP_LASER || rcvOnly) { delete process.env.SKIP_LASER; await E.tick(P, t2); await E.as(P, 'Gopal'); }   // resume: laser already done
  else {
  await E.tick(P, t1); await E.as(P, 'Gopal');
  await E.laserIssue(P, { pieces: [choc()], processes: ['Separate', 'Side DLC'], to: 'Lalit', where: `DOC66 ${prev.cycle}-${next.cycle}` });
  await E.tick(P, t2); await E.as(P, 'Gopal');
  // laser heights per cell; held cells: "hold:<reason>"
  let k = 0; const n = prev.final_grid.length;
  const hs = Array.from({ length: n }, (_, i) => (holdCells.includes(i + 1) ? 'hold:Small piece, keep for later' : b.laser[k++]));
  await E.laserReceiveSeparate(P, { to: 'Lalit', heights: hs, total: b.total, where: `DOC66 ${prev.cycle}-${next.cycle}` });
  await E.settle(P, `DOC66 ${prev.cycle}-${next.cycle} laser`);
  }
  await E.polish(P, { batchId: batchId(), to: 'Pinal', heights: b.polish, where: `DOC66 ${prev.cycle}-${next.cycle}`, receiveOnly: rcvOnly,
    sendAt: new Date(t2.getTime() + 3600e3), backAt: new Date(E.at(...next.start).getTime() - day / 2) });
}

const steps = {
  async purchase() {
    if (seedsBought().length) return;
    await E.purchaseSeeds(P, { ...D.purchase, size: D.size, supplier: 'MSV', where: 'DOC66' });
    const got = E.sql(`select s.weight::float ct, s.length::float l, s.width::float w, s.height::float h from seeds s join purchases p on p.id = s.purchase_id
      where p.notes = '${D.purchase.notes}' order by (regexp_replace(s.seed_no, '^.*_', ''))::int`);
    E.check('DOC66', 'purchase: 37 MSV seeds 10/10, every ct / L / W / H as on the sheet', got.length === 37 && D.purchase.rows.every((r, i) => got[i].ct === r.ct && got[i].l === r.l && got[i].w === r.w && got[i].h === r.h), `${got.length} seeds`);
  },
  async C1() {
    const bar = seedsBought().map((s) => s.barcode);
    await E.runCycle(P, 'PE05', C1, { lot: D.lot, heights: grid(C1.start_grid), where: 'DOC66 C1',
      load: { pieces: bar, spots, seedSize: 10, recipe: D.recipe, seedMake: D.seed_make, moly: D.moly, notes: 'DOC66 PE13/JUN-01-26' } });
    const b = E.sql(`select total_pieces n, total_weight::float tw from batches where id = '${batchId()}'`)[0];
    E.check('DOC66', 'C1 batch on PE05: 37 pcs, weight = purchase total', b.n === 37 && Math.abs(b.tw - 49.2) < 0.01, JSON.stringify(b));
  },
  async 'C1-C2'() {
    await between(C1, C2, D.between[0], { holdCells: D.hold });
    const held = E.sql(`select count(*) n from batch_cells where batch_id = '${batchId()}' and held_at_cycle is not null`)[0].n;
    E.check('DOC66', 'C1→C2: 5 pcs held at the laser receive (sheet "5 PC Hold"), 32 go on', Number(held) === 5, `held ${held}`);
  },
  async hold() {   // the hold box: admin and owner only (owner 09-12-2026) → Amit (admin)   // the 5 held pieces: back to stock with their height now (the day before C2)
    await E.tick(P, new Date(E.at(...C2.start).getTime() - day / 4));
    await E.onlineSession(P, 'Amit'); await page.goto(`${E.APP}/hold`);
    await page.getByText(/pieces? on hold/).waitFor({ timeout: 20000 });
    // the hold box is read online; the releases are signed at the sheet time (an online PIN accepts work up to 90 days back only)
    await E.offlineAgain(P); await E.as(P, 'Amit');
    for (let i = 0; i < D.hold.length; i++) {
      const btn = page.getByRole('button', { name: 'Back to stock' }).first(); if (!(await btn.isVisible().catch(() => false))) break;
      await btn.click(); await page.getByLabel('Height now').fill(''); await page.getByRole('button', { name: 'To stock', exact: true }).click();
      await E.pin(page, 'Amit'); await page.waitForTimeout(1500);
    }
    await E.shot(page, 'DOC66_hold_back_to_stock', true);
    await E.settle(P, 'DOC66 hold');
    for (let i = 0; i < 15 && Number(E.sql(`select count(*) n from sync_inbox where kind = 'hold.release' and status = 'applied'`)[0].n) < D.hold.length; i++) await page.waitForTimeout(2000);   // the releases reach the server
    const back = E.sql(`select count(*) n from seeds s join purchases p on p.id = s.purchase_id where p.notes = '${D.purchase.notes}' and s.status = 'available'`)[0].n;
    E.check('DOC66', 'the 5 held pieces are back in stock (available for another batch)', Number(back) === 5, `available ${back}`);
  },
  async C2() { await E.runCycle(P, 'PE19', C2, { lot: D.lot, where: 'DOC66 C2', batchNo: batchNo() }); E.check('DOC66', `C2 on PE19 is cycle 2 of ${batchNo()}`, cyclesDone() === 2, `${cyclesDone()} done`); },
  async 'C2-C3'() { await between(C2, C3, D.between[1]); },
  async C3() { await E.runCycle(P, 'PE19', C3, { lot: D.lot, where: 'DOC66 C3', batchNo: batchNo() }); E.check('DOC66', `C3 on PE19 is cycle 3 of ${batchNo()}`, cyclesDone() === 3, `${cyclesDone()} done`); },
  async 'C3-C4'() { await between(C3, C4, D.between[2]); },
  async C4() { await E.runCycle(P, 'PE19', C4, { lot: D.lot, where: 'DOC66 C4', batchNo: batchNo() }); E.check('DOC66', `C4 on PE19 is cycle 4 of ${batchNo()}`, cyclesDone() === 4, `${cyclesDone()} done`); },
  async laserFinal() {   // the final chocolate → laser → separated into 32 pieces
    const t1 = new Date(E.at(...C4.close).getTime() + day / 4); await E.tick(P, t1); await E.as(P, 'Gopal');
    await E.laserIssue(P, { pieces: [choc()], processes: ['Separate'], to: 'Lalit', where: 'DOC66 final' });
    await E.tick(P, new Date(t1.getTime() + day)); await E.as(P, 'Gopal');
    await E.laserReceiveSeparate(P, { to: 'Lalit', heights: D.final.pieces.map((p) => p.h), total: D.final.laser_total, where: 'DOC66 final' });
    await E.settle(P, 'DOC66 final laser');
  },
  async finalDetails() {
    await E.onlineSession(P, 'Gopal'); await page.goto(`${E.APP}/final`);
    await page.getByRole('button', { name: /^Record final details/ }).first().click({ timeout: 30000 });
    for (const pc of D.final.pieces) {
      await page.getByLabel('Weight (ct)').fill(String(pc.ct)); await page.getByLabel('Height (mm)').fill(String(pc.h));
      await page.getByRole('button', { name: /^Save piece \d+ · next$/ }).click(); await page.waitForTimeout(60);
    }
    await E.shot(page, 'DOC66_final_details', true);
    await page.getByRole('button', { name: /^Save final details · \d+ pcs · PIN/ }).click(); await E.pin(page, 'Gopal');
    await page.waitForTimeout(3000);
  },
  async issue() {   // hand-over to the owner, signed by the owner (Jaivik)
    await E.onlineSession(P, 'Jaivik'); await page.goto(`${E.APP}/final`);
    await page.getByRole('button', { name: 'Issue pieces to owner' }).click({ timeout: 30000 });
    if (await page.getByRole('button', { name: '+ New owner' }).getAttribute('aria-pressed') !== 'true') await page.getByRole('button', { name: '+ New owner' }).click();
    await page.getByLabel('Owner name').fill(D.final.owner);
    await page.getByPlaceholder('who takes the pieces').fill(D.final.received_by);
    await E.shot(page, 'DOC66_issue_to_owner', true);
    await page.getByRole('button', { name: /^Issue \d+ pcs to .* · PIN$/ }).click(); await E.pin(page, 'Jaivik');
    await page.waitForURL(/\/issue\?id=/, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(3000); await E.shot(page, 'DOC66_issue_slip', true);
    const iss = E.sql(`select oi.issue_no, (select count(*) from owner_issue_pieces it where it.issue_id = oi.id) n, oi.total_weight::float wt from owner_issues oi order by oi.created_at desc limit 1`)[0];
    E.check('DOC66', `issued to the owner: 32 pcs, ${D.final.laser_total} ct, issue slip`, iss && Number(iss.n) === 32, JSON.stringify(iss));
    await page.goto(`${E.APP}/`); await page.waitForTimeout(2500); await E.shot(page, 'DOC66_owner_desk_after', true);
  },
};
const order = Object.keys(steps); const from = process.env.FROM; const k = from ? order.indexOf(from) : 0;
const until = process.env.UNTIL ? order.indexOf(process.env.UNTIL) + 1 : order.length;   // UNTIL=<step>: stop after it
for (const n of process.env.ONLY ? [process.env.ONLY] : order.slice(k < 0 ? 0 : k, until)) {   // ONLY=<step>: that step alone
  console.log('  step', n);
  try { await steps[n](); } catch (e) { await E.shot(page, `DOC66_FAIL_${n}`.replace(/\W+/g, '_'), true); console.log('ERROR', n, e.message.split('\n').slice(0, 4).join(' | ')); break; }
}
fs.writeFileSync(new URL('./out/doc66.json', import.meta.url), JSON.stringify({ results: E.results, stats: E.stats }, null, 1));
console.log('notes', JSON.stringify(E.stats.notes.slice(-15)));
await P.browser.close(); process.exit(0);
