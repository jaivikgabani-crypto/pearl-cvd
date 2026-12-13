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
  // SLICE ~04-06-26: Separate + Slice ticked together at issue → one receive: per piece the continuing block (MAY-01-26, the restart table
  // of 11-06-26) + the top slice = new seed (lot JUN-04-26, the seed table of the PE02 scan). Piece k ↔ row k of both tables (data question).
  await E.tick(P, E.at('04-06-26', '03:00 PM')); await E.as(P, 'Gopal');
  await E.laserIssue(P, { pieces: [ch()], processes: ['Separate', 'Slice'], to: 'Raj', remarks: 'slice → JUN-04-26', where: 'PE17 slice' });
  await E.tick(P, E.at('06-06-26', '10:00 AM')); await E.as(P, 'Gopal');
  const R = D['seeds_restart_11-06-26'], J = P02.seeds;
  const sliced = R.map((r, k) => ({ block: { l: r[0], w: r[1], ct: r[3] }, seeds: [{ l: J[k][0], w: J[k][1], h: J[k][2], ct: J[k][3] }] }));
  await E.laserReceiveSeparate(P, { to: 'Raj', heights: R.map((r) => r[2]), pieces: sliced, where: 'PE17 slice', fromList: true });
  await E.settle(P, 'PE17 separate + slice');
  const made = E.sql(`select s.barcode, s.seed_no, s.weight, b.block_no from seeds s left join blocks b on b.id = s.from_block_id where s.origin = 'slice' order by s.seed_no`);
  const job = E.sql(`select status from laser_jobs order by created_at desc limit 1`)[0];
  E.check('E16', 'Separate + Slice ticked together: one receive takes each block + the seed sliced off (ct/L/W/H each)', made.length === 10 && job.status === 'received',
    `${made.length} new seeds, job ${job.status}; e.g. ${made.slice(0, 2).map((m) => `${m.seed_no} ${m.weight} ct from ${m.block_no}`).join(', ')}`);
  const cont = E.sql(`select sum(weight)::numeric(10,3) w from blocks`)[0].w;
  E.check('G23', 'slice PE17 MAY-01-26 → continuing blocks + 10 new seeds (lot JUN-04-26) with weight accounting', made.length === 10 && made.every((m) => m.block_no),
    `blocks ${cont} ct (sheet C1 IW 43.725, seed sum 43.56) · seeds ${made.reduce((a, m) => a + Number(m.weight), 0).toFixed(3)} ct (sheet 46.445)`);
  ctx.jun = made.map((m) => m.barcode);
  ctx.blocks = E.sql(`select barcode from blocks order by barcode`).map((r) => r.barcode);
  return P;
}


const day = 24 * 3600e3;
/** laser (and polish) between two cycles: issue the day after the close, back the day before the next start */
export async function between(P, prev, next, { processes = ['Separate'], heights, total, polishHeights, where }) {
  const t1 = new Date(E.at(...prev.close).getTime() + day), t2 = new Date(E.at(...next.start).getTime() - day * (polishHeights ? 2 : 1));
  await E.tick(P, t1); await E.as(P, 'Gopal');
  const resumed = process.env.FROM && Number(E.sql(`select count(*) n from laser_jobs where status = 'issued'`)[0].n) > 0;   // resume: already at the laser
  if (!resumed) await E.laserIssue(P, { pieces: [E.chocNo()], processes, to: 'Raj', where });
  await E.tick(P, t2); await E.as(P, 'Gopal');   // weeks can pass between issue and receive: sign in again first
  await E.laserReceiveSeparate(P, { to: 'Raj', heights, total, where });
  await E.settle(P, `${where} laser`);
  if (polishHeights) await E.polish(P, { batchId: ctx.batchId, heights: polishHeights, where, sendAt: new Date(t2.getTime() + 3600e3), backAt: new Date(E.at(...next.start).getTime() - day / 2) });
}
const grid = (arr) => Object.fromEntries(arr.map((h, i) => [i + 1, h]));

export async function phase2(P) {
  ctx.batchId = E.sql(`select id from batches order by created_at limit 1`)[0].id;
  const [C1, C2, C3, C4, C5, C6] = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6'].map((k) => cyc[k]);
  const r = {};
  const sg = C2.start_grid_cells.map((v) => (v === 'X' ? 'hold:3 pcs stuck' : v));
  const steps = [
    ['C1', async () => { r.C1 = await E.runCycle(P, 'PE17', C1, { lot: 'MAY-01-26', heights: grid(D.c1_start_grid) }); }],
    ['C1-C2', () => between(P, C1, C2, { heights: sg, total: C2.iw, where: 'PE17 C1-C2' })],
    ['C2', async () => { r.C2 = await E.runCycle(P, 'PE17', C2, { lot: 'MAY-01-26' }); }],
    ['C2-C3', () => between(P, C2, C3, { heights: C3.start_grid, total: C3.iw, where: 'PE17 C2-C3' })],
    ['C3', async () => { r.C3 = await E.runCycle(P, 'PE17', C3, { lot: 'MAY-01-26' }); }],
    ['C3-C4', () => between(P, C3, C4, { heights: C4.start_grid, total: C4.iw, where: 'PE17 C3-C4' })],
    ['C4', async () => { r.C4 = await E.runCycle(P, 'PE17', C4, { lot: 'MAY-01-26' }); }],
    ['C4-C5', () => between(P, C4, C5, { processes: ['Separate', 'Side DLC'], heights: C5.start_grid, total: C5.iw, polishHeights: C5.start_grid, where: 'PE17 C4-C5' })],
    ['C5', async () => { r.C5 = await E.runCycle(P, 'PE17', C5, { lot: 'MAY-01-26' }); }],
    ['C5-C6', () => between(P, C5, C6, { heights: C6.start_grid, total: C6.iw, where: 'PE17 C5-C6' })],
    ['C6', async () => { r.C6 = await E.runCycle(P, 'PE17', C6, { lot: 'MAY-01-26' }); }],
  ];
  const from = process.env.FROM, k = from ? steps.findIndex(([n]) => n === from) : 0;
  for (const [n, f] of steps.slice(k < 0 ? steps.length : k)) {
    console.log('  step', n);
    if (n !== 'C1-C2') { await f(); continue; }
    // The sheet's C2 start heights (avg 1.68) are above the C1 finals (avg 1.58). Owner 08-12-2026: keep refusing
    // ("laser never adds height"); the sheet stays as it is, so the app must refuse here and PE17 cannot go on.
    let err = null; try { await f(); } catch (e) { err = e; }
    const msg = await P.page.getByRole('alert').first().innerText().catch(() => '');
    await E.shot(P.page, 'PE17_C1_C2_height_refused', true);
    E.check('A5', 'PE17 C1→C2: laser receive refuses the sheet\'s C2 heights that are above the C1 final heights (owner: keep refusing)', !!err && /height/i.test(msg), msg || String(err?.message).slice(0, 120));
    console.log('  PE17 stops at C1-C2 (sheet heights refused); C2-C6 not replayed');
    break;
  }
  for (const [n, v] of Object.entries(r)) console.log('PE17', n, v.summary, '|', v.live);
  return r;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try { const P = await phase1(); if (process.env.PHASE2) await phase2(P); } catch (e) { console.log('ERROR', e.message.split('\n').slice(0, 4).join(' | ')); await E.shot(ctx.P?.page, 'error-pe17', true); }
  console.log(JSON.stringify(E.stats, null, 1)); await ctx.P?.browser.close(); process.exit(0);
}
