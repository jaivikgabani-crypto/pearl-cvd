// PE05 MAY01-26 (owner 08-12-2026): buy 9 blocks → laser slices one seed off each (block keeps its number = bought − slice).
//   node test-data/replay/pe05.mjs        (local only, resumable)
import fs from 'node:fs';
import * as E from './engine.mjs';
const D = JSON.parse(fs.readFileSync(new URL('./data/pe05_may01-26.json', import.meta.url)));
const NOTE = 'PE05/MAY01-26';
const r4 = (x) => Math.round(x * 10000) / 10000, r2 = (x) => Math.round(x * 100) / 100;
const P = await E.floorPhone('PE05 phone', E.at('05-12-26', '10:00 AM')); const { page } = P;

if (!E.sql(`select 1 from purchases where notes = '${NOTE}'`).length) {
  await E.onlineSession(P, 'Gopal');
  await page.goto(`${E.APP}/purchase`);
  await page.getByRole('button', { name: 'Blocks', exact: true }).click({ timeout: 20000 });
  await page.locator('input[type=date]').fill(D.date);
  await page.getByRole('textbox', { name: 'Notes' }).fill(NOTE);
  await page.getByText(/^Paste from Excel/).click();
  await page.locator('textarea').fill(D.buy.map((r) => [r.ct, r.l, r.w, r.h].join('\t')).join('\n'));
  await page.getByRole('button', { name: 'Add pasted rows' }).click();
  await page.locator('input[type=file]').last().setInputFiles(E.PHOTO);   // purchase photo (real photo not sent yet)
  await page.getByAltText('Photo of the purchased blocks').waitFor();
  await E.shot(page, 'PE05_purchase', true);
  await page.getByRole('button', { name: 'Save purchase' }).click(); await E.pin(page, 'Gopal');
  await page.getByRole('heading', { name: /^Saved / }).waitFor({ timeout: 30000 });
  await E.shot(page, 'PE05_purchase_saved', true);
  await E.offlineAgain(P);
}
const pur = E.sql(`select id, purchase_no, weight_ct::float wt, total_pcs n from purchases where notes = '${NOTE}'`)[0];
const bought = E.sql(`select k.id, k.block_no, coalesce(i.issue_weight, k.weight)::float ct, coalesce(i.issue_length, k.length)::float l, coalesce(i.issue_width, k.width)::float w, coalesce(i.issue_height, k.height)::float h
  from blocks k left join laser_job_inputs i on i.piece_id = k.id where k.purchase_id = '${pur.id}' order by (regexp_replace(k.block_no, '\\D', '', 'g'))::bigint`);
const sameBuy = bought.length === 9 && D.buy.every((r, i) => bought[i].ct === r.ct && bought[i].l === r.l && bought[i].w === r.w && bought[i].h === r.h);
E.check('PE05', 'purchase: 9 blocks, 111.8265 ct (purchase total kept to 3 decimals: 111.827), every ct / L / W / H as on the sheet (SR 2 = 12.7915)', sameBuy && Math.abs(pur.wt - 111.8265) <= 0.0005 && pur.n === 9,
  `${pur.purchase_no} · ${bought.length} blocks ${pur.wt} ct`);

const sliced = (i) => E.sql(`select 1 from seeds where origin = 'slice' and from_block_id = '${bought[i].id}'`).length > 0;
if (!E.sql(`select 1 from laser_job_inputs where piece_id = '${bought[0].id}'`).length) {
  await E.tick(P, E.at('05-12-26', '12:00 PM')); await E.as(P, 'Gopal');
  await E.laserIssue(P, { pieces: bought.map((b) => b.block_no), processes: ['Slice'], to: 'Raj', remarks: 'Slicing 1 seed each', where: 'PE05 slice' });
  await E.settle(P, 'PE05 laser issue');
}
const keep = (i) => ({ ct: r4(D.buy[i].ct - D.slice[i].ct), l: D.buy[i].l, w: D.buy[i].w, h: r2(D.buy[i].h - D.slice[i].h) });
const todo = D.buy.map((_, i) => i).filter((i) => !sliced(i));
if (todo.length) {
  await E.tick(P, E.at('05-12-26', '06:00 PM')); await E.as(P, 'Gopal');
  await E.laserSlice(P, { to: 'Raj', parts: todo.map((i) => [keep(i), D.slice[i]]), pick: todo.map((i) => bought[i].block_no), where: 'PE05 slice' });
  await E.settle(P, 'PE05 slice');
}
const rows = D.buy.map((_, i) => {
  const b = E.sql(`select block_no, status, weight::float ct, length::float l, width::float w, height::float h from blocks where id = '${bought[i].id}'`)[0];
  const s = E.sql(`select seed_no, status, weight::float ct, length::float l, width::float w, height::float h from seeds where origin = 'slice' and from_block_id = '${bought[i].id}' and deleted_at is null`);
  const k = keep(i), x = D.slice[i];
  const ok = b.ct === k.ct && b.h === k.h && b.l === k.l && b.w === k.w && s.length === 1 && s[0].ct === x.ct && s[0].l === x.l && s[0].w === x.w && s[0].h === x.h;
  return { sr: i + 1, ok, block: `${b.block_no} ${b.ct}ct h${b.h} ${b.status}`, seed: s.map((z) => `${z.seed_no} ${z.ct}ct ${z.l}×${z.w}×${z.h} ${z.status}`).join(',') };
});
E.check('PE05', 'slice: each of the 9 blocks → 1 new seed (sheet SR 1-9) + the block as bought − slice', rows.every((r) => r.ok), rows.filter((r) => !r.ok).map((r) => JSON.stringify(r)).join(' | ') || `${rows.length} ok`);
fs.writeFileSync(new URL('./data/pe05_result.json', import.meta.url), JSON.stringify({ purchase: pur.purchase_no, rows }, null, 1));
await E.shot(page, 'PE05_after', true);
process.exit(E.results.every((r) => r.ok) ? 0 : 1);
