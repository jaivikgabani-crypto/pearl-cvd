// "Mark batch finished" (owner 09-12-2026): a batch whose last cycle ended without the Final tick is finished afterwards.
// Needs the DOC66 batch after cycle 1 (not final):  FROM=purchase UNTIL=C1 node test-data/replay/doc66.mjs  then this.
import fs from 'node:fs';
import * as E from './engine.mjs';
const D = JSON.parse(fs.readFileSync(new URL('./data/doc66_pe13_jun01-26.json', import.meta.url)));
const day = 86_400_000;
const b = () => E.sql(`select b.id, b.batch_no, b.status, (select is_final from cycles where batch_id = b.id order by cycle_no desc limit 1) fin,
  (select h.status from cycles y join chocolates h on h.id = y.output_chocolate_id where y.batch_id = b.id order by y.cycle_no desc limit 1) choc
  from batches b where notes like 'DOC66%' order by created_at desc limit 1`)[0];
const before = b(); E.check('FIN', `batch ${before.batch_no} after cycle 1 is not final`, before.fin === false && before.status !== 'completed', JSON.stringify(before));
const P = await E.floorPhone('FIN phone', new Date(E.at(...D.cycles[0].close).getTime() + day)); const { page } = P;
await E.as(P, 'Gopal');
await E.go(P, `/batch?id=${before.id}`);
const link = page.getByRole('button', { name: 'No more cycles? Mark batch finished' });
const shown = await link.waitFor({ timeout: 20000 }).then(() => true, () => false);
E.check('FIN', 'batch page offers "Mark batch finished" (supervisor)', shown);
if (shown) {
  await link.click(); await E.shot(page, 'FIN_confirm', true);
  await page.getByRole('button', { name: 'Mark finished · PIN' }).click(); await E.pin(page, 'Gopal');
  await page.waitForTimeout(1500); await E.shot(page, 'FIN_saved', true);
  await E.settle(P, 'FIN');
  const after = b();
  E.check('FIN', 'batch completed, last cycle final, chocolate still available (now a final chocolate)', after.status === 'completed' && after.fin === true && after.choc === 'available', JSON.stringify(after));
  await E.go(P, `/batch?id=${before.id}`); await page.waitForTimeout(2500); await E.shot(page, 'FIN_batch_after', true);
  const again = await page.getByRole('button', { name: 'No more cycles? Mark batch finished' }).isVisible().catch(() => false);
  E.check('FIN', 'the button is gone once finished', !again);
}
fs.writeFileSync(new URL('./out/mark_finished.json', import.meta.url), JSON.stringify({ results: E.results }, null, 1));
await P.browser.close(); process.exit(0);
