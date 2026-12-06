// PE17 MAY-01-26: purchase → cycle a → facing → cycle b → laser separate + slice (top slices = new lot JUN-04-26) → later C1…C6.
import fs from 'node:fs';
import * as E from './engine.mjs';
const D = JSON.parse(fs.readFileSync(new URL('./data/pe17_may-01-26.json', import.meta.url)));
const P02 = JSON.parse(fs.readFileSync(new URL('./data/pe02_jun-04-26.json', import.meta.url)));
const cyc = Object.fromEntries(D.cycles.map((c) => [c.cycle, c]));
export const ctx = {};

export async function phase1() {
  const P = await E.floorPhone('PE17 phone', E.at('05-05-26', '10:00 AM'));
  ctx.P = P;
  // A1: the original 10 MSV seeds. Only the totals are on the scan (10 pcs, 0.61 mm, 33.88 ct) — no per-seed table.
  const items = await E.purchaseSeeds(P, { date: '05-05-26', notes: 'MSV · original seeds of MAY-01-26 (per-seed sizes not on the sheet)', where: 'A1-pe17',
    rows: Array.from({ length: 10 }, () => ({ ct: 3.388, h: 0.61 })) });
  const seeds = E.sql(`select barcode from seeds order by barcode`).map((r) => r.barcode);
  E.check('A1', 'purchase 10 MSV seeds (PE17 originals), numbered by the server', seeds.length === 10, items.slice(0, 3).join(' | '));
  ctx.seeds = seeds;
  // cycle a — no checklist / readings on the scan (only the result page): checklist signed by Gopal as "unknown"
  const a = cyc.a;
  await E.tick(P, E.at('05-05-26', '11:00 PM')); await E.as(P, 'Gopal');
  await E.checklist(P, 'PE17', null, { where: 'PE17 a' });
  await E.loadBatch(P, 'PE17', { pieces: seeds, layout: '3-4-3', recipe: 'M-1', seedMake: 'MSV', moly: a.moly_written, where: 'PE17 a', notes: 'MAY-01-26' });
  await E.tick(P, E.at(...a.start)); await E.as(P, E.signer(a.microscope));
  const sum = await E.startCycle(P, 'PE17', { when: E.at(...a.start), runNo: 'MAY-01-26', microscope: a.microscope, where: 'PE17 a' });
  E.check('A2', 'PE17 a started: pieces summary', /10 pcs/.test(sum), sum);
  await E.tick(P, E.at(...a.close)); await E.as(P, E.signer(a.approved_close));
  const live = await E.endCycle(P, 'PE17', { when: E.at(...a.close), reason: E.REASON[a.reason], finals: a.final_grid, weight: a.fw, where: 'PE17 a' });
  console.log('live', live);
  await E.settle(P, 'PE17 a');
  const ch = () => E.sql(`select chocolate_no from chocolates order by created_at desc limit 1`)[0].chocolate_no;
  // a → b: facing at the laser (FW 73.02 → IW 70.36, FH 1.33 → IH 1.31; not on the scan, from the result page)
  const b = cyc.b;
  await E.tick(P, E.at('20-05-26', '10:00 AM')); await E.as(P, 'Gopal');
  await E.laserIssue(P, { pieces: [ch()], processes: ['Same Ht Facing'], to: 'Raj', where: 'PE17 a-b' });
  await E.tick(P, E.at('22-05-26', '10:00 AM'));
  await E.laserReceiveFacing(P, { to: 'Raj', rows: [{ ct: b.iw, h: b.ih }], where: 'PE17 a-b' });
  await E.settle(P, 'PE17 a-b facing');
  await E.tick(P, E.at('30-05-26', '10:00 PM')); await E.as(P, 'Gopal');
  await E.checklist(P, 'PE17', null, { where: 'PE17 b' });
  await E.tick(P, E.at(...b.start)); await E.as(P, E.signer(b.microscope));
  const sb = await E.startCycle(P, 'PE17', { when: E.at(...b.start), runNo: 'MAY-01-26', microscope: b.microscope, where: 'PE17 b' });
  E.check('A4', 'PE17 b starts with IW from the facing receive (sheet 70.36 ct, IH 1.31)', /70\.36 ct/.test(sb), sb);
  await E.tick(P, E.at(...b.close)); await E.as(P, E.signer(b.approved_close));
  const lb = await E.endCycle(P, 'PE17', { when: E.at(...b.close), reason: 'Check Lot Condition', finals: b.final_grid, weight: b.fw, where: 'PE17 b' });
  console.log('live b', lb);
  await E.settle(P, 'PE17 b');
  // SLICE ~04-06-26: separate the chocolate, then cut every piece in 2 → continuing piece (MAY-01-26) + new seed (lot JUN-04-26)
  await E.tick(P, E.at('04-06-26', '03:00 PM')); await E.as(P, 'Gopal');
  await E.laserIssue(P, { pieces: [ch()], processes: ['Separate', 'Slice'], to: 'Raj', remarks: 'slice → JUN-04-26', where: 'PE17 slice' });
  await E.tick(P, E.at('06-06-26', '10:00 AM'));
  await E.laserReceiveSeparate(P, { to: 'Raj', heights: b.final_grid, total: b.fw, where: 'PE17 slice', fromList: true });
  await E.settle(P, 'PE17 separate');
  const R = D['seeds_restart_11-06-26'], J = P02.seeds;
  const parts = R.map((r, k) => [{ l: r[0], w: r[1], h: r[2], ct: r[3] }, { l: J[k][0], w: J[k][1], h: J[k][2], ct: J[k][3] }]);
  await E.laserSlice(P, { to: 'Raj', parts, where: 'PE17 slice' });
  await E.settle(P, 'PE17 slice');
  const made = E.sql(`select s.seed_no, s.barcode, s.weight, s.height, bl.block_no from seeds s join blocks bl on bl.id = s.from_block_id where s.origin = 'slice' order by s.barcode`);
  E.check('G23', 'slice PE17 MAY-01-26 → 10 new seeds that remember their block (lot JUN-04-26)', made.length === 10, JSON.stringify(made.slice(0, 2)));
  ctx.jun = made.map((m) => m.barcode);
  return P;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try { await phase1(); } catch (e) { console.log('ERROR', e.message.split('\n').slice(0, 4).join(' | ')); await E.shot(ctx.P?.page, 'error-pe17', true); }
  console.log(JSON.stringify(E.stats, null, 1)); await ctx.P?.browser.close(); process.exit(0);
}
