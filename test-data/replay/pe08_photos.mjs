// PE08 NOV01-26 block photos (owner 08-12-2026): one photo per bought block, in sheet order (photo N = SR N).
// Added on each block's page; the slice cut from that block shows the same photo. Also checks a new purchase with a photo on every row.
//   node test-data/replay/pe08_photos.mjs   (local only; run after pe08.mjs)
import fs from 'node:fs';
import * as E from './engine.mjs';
const DIR = new URL('./data/pe08_block_photos/', import.meta.url).pathname;
const files = fs.readdirSync(DIR).filter((f) => /^sr\d+\.jpg$/.test(f)).sort();
const pur = E.sql(`select id from purchases where notes = 'PE08/NOV01-26'`)[0];
const bought = E.sql(`select id, block_no from blocks where purchase_id = '${pur.id}' order by (regexp_replace(block_no, '\\D', '', 'g'))::bigint`);
const P = await E.floorPhone('Office phone', new Date()); const { page } = P;
await E.onlineSession(P, 'Gopal');
const photosOf = (t, id) => Number(E.sql(`select count(*) n from photos where entity_type = '${t}' and entity_id = '${id}' and kind = 'piece' and deleted_at is null`)[0].n);

let added = 0;
for (const f of files) {
  const sr = Number(f.slice(2, -4)); const b = bought[sr - 1];
  if (photosOf('block', b.id)) { added++; continue; }   // resumable
  await page.goto(`${E.APP}/piece?q=${encodeURIComponent(b.block_no)}`);
  await page.locator('input[type=file]').first().setInputFiles(DIR + f, { timeout: 30000 });
  await page.getByRole('button', { name: /^Save 1 photo$/ }).click();
  for (let k = 0; k < 60 && !photosOf('block', b.id); k++) await page.waitForTimeout(500);   // the button reads "Saving…" while it saves
  if (photosOf('block', b.id)) added++;
}
E.check('PE08P', `photos 1-${files.length} saved on blocks SR 1-${files.length} (one each)`, added === files.length && bought.slice(0, files.length).every((b) => photosOf('block', b.id) === 1), `${added}/${files.length}`);

// block page shows its own photo + the purchase photo; its slice shows the block photo too
const b1 = bought[0];
await page.goto(`${E.APP}/piece?q=${encodeURIComponent(b1.block_no)}`);
const blockShows = await page.getByAltText('piece photo').first().waitFor({ timeout: 20000 }).then(() => true, () => false);
await E.shot(page, 'PE08P_block_page', true);
const s1 = E.sql(`select seed_no from seeds where origin = 'slice' and from_block_id = '${b1.id}' and deleted_at is null`)[0];
await page.goto(`${E.APP}/piece?q=${encodeURIComponent(s1.seed_no)}`);
const sliceShows = await page.getByAltText('piece photo').first().waitFor({ timeout: 20000 }).then(() => true, () => false);
await E.shot(page, 'PE08P_slice_page', true);
E.check('PE08P', 'block SR 1 page and its slice page both show the block photo', blockShows && sliceShows, `${b1.block_no} / ${s1.seed_no}`);

// new purchase: a photo on every row is enough (no purchase photo); a missing row photo is refused
const NOTE = 'PHOTO-ROWS-TEST';
if (!E.sql(`select 1 from purchases where notes = '${NOTE}'`).length) {
  await page.goto(`${E.APP}/purchase`);
  await page.getByRole('button', { name: 'Blocks', exact: true }).click({ timeout: 20000 });
  await page.getByRole('textbox', { name: 'Notes' }).fill(NOTE);
  await page.getByText(/^Paste from Excel/).click();
  await page.locator('textarea').fill('1.11\t10.0\t9.0\t1.5\n1.22\t10.1\t9.1\t1.6');
  await page.getByRole('button', { name: 'Add pasted rows' }).click();
  await page.getByRole('button', { name: 'Row 1 photo' }).waitFor();
  await page.locator('input[type=file]').nth(0).setInputFiles(DIR + files[0]);
  await page.getByAltText('Row 1 photo').waitFor();
  await page.getByRole('button', { name: 'Save purchase' }).click();
  const refused = await page.getByText('Take a photo of the purchased pieces, or a photo on every row.').waitFor({ timeout: 3000 }).then(() => true, () => false);
  E.check('PE08P', 'purchase with a photo on only one of two rows is refused', refused);
  await page.locator('input[type=file]').nth(1).setInputFiles(DIR + files[1]);
  await page.getByAltText('Row 2 photo').waitFor();
  await E.shot(page, 'PE08P_purchase_rows', true);
  await page.getByRole('button', { name: 'Save purchase' }).click(); await E.pin(page, 'Gopal');
  await page.getByRole('heading', { name: /^Saved / }).waitFor({ timeout: 30000 });
}
const rowsOk = E.sql(`select k.block_no, (select count(*) from photos ph where ph.entity_type = 'block' and ph.entity_id = k.id and ph.kind = 'piece')::int n
  from blocks k join purchases pu on pu.id = k.purchase_id where pu.notes = '${NOTE}' order by k.block_no`);
E.check('PE08P', 'purchase with a photo on every row: each block gets its own photo', rowsOk.length === 2 && rowsOk.every((r) => r.n === 1), JSON.stringify(rowsOk));
await P.browser?.close?.(); process.exit(E.results.every((r) => r.ok) ? 0 : 1);
