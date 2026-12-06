// PE28 SEP01-26: 9 seeds (3×3), CY-1…CY-4 with rework (height goes down) between cycles and 1 piece held before CY-4.
import fs from 'node:fs';
import * as E from './engine.mjs';
const D = JSON.parse(fs.readFileSync(new URL('./data/pe28_sep01-26.json', import.meta.url)));
const cy = D.cycles.filter((c) => c.cycle); const rw = D.cycles.filter((c) => c.rework);
const grid = (arr) => (arr ? Object.fromEntries(arr.map((h, i) => [i + 1, h])) : undefined);
export const ctx = {};

export async function run(sepBarcodes) {
  const P = await E.floorPhone('PE28 phone', E.at('27-09-26', '08:00 PM')); ctx.P = P;
  const r = {};
  const [c1, c2, c3, c4] = cy;
  r['CY-1'] = await E.runCycle(P, 'PE28', c1, { lot: 'SEP01-26', closer: c1.closed_by,
    load: { pieces: sepBarcodes, layout: '3x3', recipe: 'P-1', seedMake: 'MSV', moly: c1.moly_written, notes: 'SEP01-26 · PE02/JUN04-26 = 9 seeds' } });
  ctx.batchId = E.sql(`select b.id from batches b join machines m on m.id = b.machine_id where m.code = 'PE28' limit 1`)[0]?.id;
  // rework after CY-1 and CY-2: height goes DOWN (strip / polish back) — recorded as a laser facing receive of the chocolate
  const rework = async (prev, next, x, where) => {
    await E.tick(P, new Date(E.at(...prev.close).getTime() + 3 * 3600e3)); await E.as(P, 'Gopal');
    await E.laserIssue(P, { pieces: [E.chocNo()], processes: ['Same Ht Facing'], to: 'Raj', remarks: x.rework, where });
    await E.tick(P, new Date(E.at(...next.start).getTime() - 6 * 3600e3));
    await E.laserReceiveFacing(P, { to: 'Raj', rows: [{ ct: x.w[1], h: x.h[1] }], where }); await E.settle(P, where);
  };
  await rework(c1, c2, rw[0], 'PE28 CY1-CY2');
  r['CY-2'] = await E.runCycle(P, 'PE28', c2, { lot: 'SEP01-26', heights: grid(c2.start_grid) });
  await rework(c2, c3, rw[1], 'PE28 CY2-CY3');
  r['CY-3'] = await E.runCycle(P, 'PE28', c3, { lot: 'SEP01-26', heights: grid(c3.start_grid) });
  // after CY-3: 2 pcs corner heat + 1 crack; strip; 1 piece held → 8 run. Laser separates the pieces (heights = CY-4 start grid), piece 9 held
  {
    const where = 'PE28 CY3-CY4';
    await E.tick(P, new Date(E.at(...c3.close).getTime() + 3 * 3600e3)); await E.as(P, 'Gopal');
    await E.laserIssue(P, { pieces: [E.chocNo()], processes: ['Separate'], to: 'Raj', remarks: 'strip + hold 1', where });
    await E.tick(P, new Date(E.at(...c4.start).getTime() - 6 * 3600e3));
    await E.laserReceiveSeparate(P, { to: 'Raj', heights: [...c4.start_grid, 'hold:crack / corner heat (1 PCS Hold)'], total: rw[2].w[1], where });
    await E.settle(P, where);
  }
  r['CY-4'] = await E.runCycle(P, 'PE28', c4, { lot: 'SEP01-26', offlineTail: 5 });
  return r;
}
