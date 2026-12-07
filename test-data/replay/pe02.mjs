// PE02 JUN-04-26 (C1…C6), then the slice of 9 top pieces → lot SEP01-26 (PE28), then C7.
import fs from 'node:fs';
import * as E from './engine.mjs';
const D = JSON.parse(fs.readFileSync(new URL('./data/pe02_jun-04-26.json', import.meta.url)));
const cyc = Object.fromEntries(D.cycles.map((c) => [c.cycle, c]));
const day = 24 * 3600e3;
const grid = (arr) => (arr ? Object.fromEntries(arr.map((h, i) => [i + 1, h])) : undefined);
export const ctx = {};

/** facing of the chocolate between two cycles (sheet: IW/IH of the next cycle) */
async function facing(P, prev, next, w, h, where) {
  await E.tick(P, new Date(E.at(...prev.close).getTime() + 3 * 3600e3)); await E.as(P, 'Gopal');
  await E.laserIssue(P, { pieces: [E.chocNo()], processes: ['Same Ht Facing'], to: 'Raj', where });
  await E.tick(P, new Date(E.at(...next.start).getTime() - 6 * 3600e3));
  await E.laserReceiveFacing(P, { to: 'Raj', rows: [{ ct: w, h }], where });
  await E.settle(P, where);
}

export async function part1(junBarcodes, from) {   // from = 'C4' … resumes on a DB that already holds the earlier cycles
  const P = await E.floorPhone('PE02 phone', E.at('16-06-26', '06:00 PM')); ctx.P = P;
  const r = {}; const B = D.between;
  const c1 = cyc.C1;
  const steps = [
    ['C1', async () => { r.C1 = await E.runCycle(P, 'PE02', { ...c1, pre_leak: D.pre_leak?.pre_leak }, { lot: 'JUN-04-26', heights: grid(D.c1_start_grid),
      load: { pieces: junBarcodes, layout: '3-4-3', recipe: 'M-1', seedMake: 'MSV', treatment: c1.treatment_time, moly: c1.moly_written, notes: 'JUN-04-26 · PE-17-MAY-01-26-10PC' } }); }],
    ['C1-C2', () => facing(P, c1, cyc.C2, B[0].w[1], B[0].h[1], 'PE02 C1-C2')],
    ['C2', async () => { r.C2 = await E.runCycle(P, 'PE02', cyc.C2, { lot: 'JUN-04-26' }); }],
    ['C2-C3', () => facing(P, cyc.C2, cyc.C3, B[1].w[1], B[1].h[1], 'PE02 C2-C3')],
    ['C3', async () => { r.C3 = await E.runCycle(P, 'PE02', cyc.C3, { lot: 'JUN-04-26', heights: grid(cyc.C3.start_grid) }); }],
    ['C4', async () => { r.C4 = await E.runCycle(P, 'PE02', cyc.C4, { lot: 'JUN-04-26' }); }],      // no laser between C3 and C4
    ['C4-C5', () => facing(P, cyc.C4, cyc.C5, B[3].w[1], B[3].h[1], 'PE02 C4-C5')],
    ['C5', async () => { r.C5 = await E.runCycle(P, 'PE02', cyc.C5, { lot: 'JUN-04-26' }); }],
    ['C5-C6', () => facing(P, cyc.C5, cyc.C6, B[4].w[1], B[4].h[1], 'PE02 C5-C6')],
    ['C6', async () => { r.C6 = await E.runCycle(P, 'PE02', cyc.C6, { lot: 'JUN-04-26', heights: grid(cyc.C6.start_grid) }); }],
  ];
  const k = from ? steps.findIndex(([n]) => n === from) : 0;
  for (const [n, f] of steps.slice(k < 0 ? steps.length : k)) { console.log('  step', n); await f(); }
  ctx.batchId = E.sql(`select b.id from batches b join machines m on m.id = b.machine_id where m.code = 'PE02' order by b.created_at desc limit 1`)[0]?.id;
  // slice ~01-09-26 → seeds SEP01-26 with Separate + Slice ticked together (one receive). Per piece from the owner's PE02 xlsx:
  // block k after the slice (ct/L/W/H) + the seed(s) cut off it; blocks 1–9 → one seed each (PE28 CY-1 seeds 1–9), block 10 → two seeds (Hold)
  await E.tick(P, E.at('01-09-26', '10:00 AM')); await E.as(P, 'Gopal');
  await E.laserIssue(P, { pieces: [E.chocNo()], processes: ['Separate', 'Slice'], to: 'Raj', remarks: 'slice → SEP01-26 (9 seeds)', where: 'PE02 slice' });
  await E.tick(P, E.at('03-09-26', '10:00 AM')); await E.as(P, 'Gopal');
  const X = JSON.parse(fs.readFileSync(new URL('./data/pe02_slice_sep01-26.json', import.meta.url), 'utf8'));
  const sl = X.blocks_ct_l_w_h.map((b, k) => ({ block: { ct: b[0], l: b[1], w: b[2] }, seeds: X.seeds_ct_l_w_h[k].map((q) => ({ ct: q[0], l: q[1], w: q[2], h: q[3] })) }));
  await E.laserReceiveSeparate(P, { to: 'Raj', heights: X.blocks_ct_l_w_h.map((b) => b[3]), pieces: sl, where: 'PE02 slice', fromList: true });
  await E.settle(P, 'PE02 slice');
  const made = E.sql(`select s.barcode from seeds s where s.origin = 'slice' and s.from_batch_id = '${ctx.batchId}' and s.from_block_id is not null`);
  const all = E.sql(`select s.barcode, s.weight, b.block_no from seeds s left join blocks b on b.id = s.from_block_id where s.origin = 'slice' and s.from_batch_id = '${ctx.batchId}' order by s.seed_no`);
  ctx.sep = all.slice(0, 9).map((x) => x.barcode);   // seeds of blocks 1–9 go to PE28; the two from block 10 stay on hold
  const sw = all.slice(0, 9).reduce((a, x) => a + Number(x.weight), 0), bw = E.sql(`select sum(b.weight)::numeric(10,3) w from blocks b join batch_cells bc on bc.block_id = b.id where bc.batch_id = '${ctx.batchId}' and bc.held_at_cycle is null`)[0].w;
  E.check('G24', 'slice PE02 JUN-04-26 → 11 new seeds (9 for PE28 SEP01-26, 2 on hold); PE02 continues with its 10 blocks', all.length === 11 && ctx.sep.length === 9 && made.length === 11,
    `${all.length} seeds · ${made.length} linked to PE02 blocks · PE28 seeds ${sw.toFixed(2)} ct (sheet 33.12) · blocks ${bw} ct (sheet 188.0) · block 10 → ${all.slice(9).map((x) => `${x.weight} ct`).join(' + ')} (sheet 2.38 + 2.25)`);
  return r;
}
export async function part2() {
  const P = ctx.P;
  return { C7: await E.runCycle(P, 'PE02', cyc.C7, { lot: 'JUN-04-26' }) };
}
