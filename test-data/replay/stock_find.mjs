// Stock search finds a chocolate in any status by its label code (owner 10-12-2026: C1074 issued to laser could not be printed from Stock)
import * as E from './engine.mjs';
const ch = E.sql(`select chocolate_no, status from chocolates where deleted_at is null and status <> 'available' order by created_at desc limit 1`)[0];
if (!ch) { console.log('no non-available chocolate locally'); process.exit(0); }
const code = ch.chocolate_no.replace(/^CH_/, 'C');
const P = await E.floorPhone('stockfind', new Date()); const { page } = P;
await E.as(P, 'Jaivik'); await E.onlineSession(P, 'Jaivik');
await E.go(P, '/stock'); await page.getByRole('tab', { name: /Chocolate/ }).click().catch(async () => page.getByRole('button', { name: /Chocolate/ }).first().click());
await page.getByRole('textbox', { name: 'Search' }).fill(code);
const pick = page.getByRole('checkbox', { name: `Select ${ch.chocolate_no}` });
E.check('STOCK', `typing ${code} finds ${ch.chocolate_no} (${ch.status})`, await pick.waitFor({ timeout: 20000 }).then(() => true, () => false));
await pick.check().catch(() => {});
await page.getByRole('button', { name: 'Print labels' }).click();
E.check('STOCK', 'Print labels opens the label page with it', await page.waitForURL(/\/labels/, { timeout: 15000 }).then(() => true, () => false) && await page.getByText(code, { exact: true }).first().waitFor({ timeout: 15000 }).then(() => true, () => false));
// a badge says where a piece is and with whom (owner 10-12-2026)
const las = E.sql(`select b.block_no, j.job_no, coalesce(pe.name, pa.name) who from laser_job_inputs i join laser_jobs j on j.id = i.job_id join blocks b on b.id = i.piece_id
  left join people pe on pe.id = coalesce(j.issued_to_person, j.taken_by) left join parties pa on pa.id = j.issued_to_party
  where i.piece_type = 'block' and i.status = 'pending' and j.status = 'issued' and b.status = 'at_laser' limit 1`)[0];
const inb = E.sql(`select b.block_no, bt.batch_no from batch_cells bc join blocks b on b.id = bc.block_id join batches bt on bt.id = bc.batch_id
  where b.status = 'in_batch' and bc.released_at is null and bc.deleted_at is null and bt.status not in ('completed','cancelled') order by b.created_at desc limit 1`)[0];
await E.go(P, '/stock'); await page.getByRole('tab', { name: /Block/ }).click().catch(async () => page.getByRole('button', { name: /Block/ }).first().click());
for (const [no, want] of [[las?.block_no, las && `At laser · ${las.who} · ${las.job_no}`], [inb?.block_no, inb && `${inb.batch_no}`]]) {
  if (!no) continue;
  await page.getByRole('textbox', { name: 'Search' }).fill(no);
  const badge = page.locator('li', { has: page.getByRole('checkbox', { name: `Select ${no}` }) }).getByLabel(/^Where: /).first();
  const txt = await badge.waitFor({ timeout: 20000 }).then(() => badge.getAttribute('aria-label'), () => '');
  E.check('STOCK', `${no} shows a badge "${want}"`, !!txt && txt.includes(want), txt);
  if (no === las?.block_no) await page.screenshot({ path: 'screenshots/STOCK_where_badge.png' });
}
await P.browser.close(); process.exit(0);
