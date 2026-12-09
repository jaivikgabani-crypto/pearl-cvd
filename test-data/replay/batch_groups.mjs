// Batches split by who acts (owner 09-12-2026 "redesign further"): To do (lab) · Growing · At laser / polish; search looks everywhere.
import * as E from './engine.mjs';
import { execFileSync } from 'node:child_process';
const q = (sql) => execFileSync('psql', ['postgresql://postgres:postgres@127.0.0.1:54322/postgres', '-qAt', '-c', sql], { encoding: 'utf8' }).trim();
const P = await E.floorPhone('batchgroups', new Date()); const { page } = P;
await E.as(P, 'Jaivik'); await E.onlineSession(P, 'Jaivik');
await E.go(P, '/batches');
const tiles = page.getByRole('navigation', { name: 'Batch groups' }); await tiles.waitFor({ timeout: 20000 });
const names = (await tiles.getByRole('button').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
E.check('GRP', 'three tiles: To do, Growing, At laser · polish', names.length === 3 && names[0].startsWith('To do') && names[1].startsWith('Growing') && names[2].startsWith('At laser'), names.join(' | '));
E.check('GRP', 'To do is open first', await tiles.getByRole('button').first().getAttribute('aria-pressed') === 'true');
const todo = Number(names[0].match(/To do (\d+)/)[1]);
const rows = await page.locator('li[aria-label]').count();
E.check('GRP', 'To do lists only lab steps (no growing / laser / polish rows)', rows > 0 && await page.locator('li[aria-label$="· Growing"], li[aria-label$="· At laser"], li[aria-label$="· At polish"]').count() === 0, `${todo} to do · ${rows} rows`);
await page.screenshot({ path: 'screenshots/GRP_todo.png' });
await tiles.getByRole('button', { name: /^Growing/ }).click(); await page.waitForTimeout(400);
const g = Number(names[1].match(/Growing (\d+)/)[1]);
E.check('GRP', 'Growing tile shows only growing batches', g ? await page.locator('li[aria-label$="· Growing"]').count() === await page.locator('li[aria-label]').count() : await page.getByText('No batch growing.').isVisible(), `growing ${g}`);
// search from any tile finds a to-do batch
const one = q(`select batch_no from batches where status <> 'completed' and batch_no is not null order by created_at desc limit 1`);
await page.getByRole('searchbox', { name: 'Search batches' }).fill(one); await page.waitForTimeout(500);
E.check('GRP', 'search looks in every group', await page.locator(`li[aria-label^="${one} ·"]`).count() >= 1, one);
// run name identifies the batch (owner 09-12-2026); local test data: give one waiting batch a run name if none has one
q(`update cycles set run_no = 'TESTRUN-' || cycle_no where id = (select c.id from cycles c join batches b on b.id = c.batch_id where b.status <> 'completed' and c.end_at > now() - interval '30 days' order by c.end_at desc limit 1) and run_no is null and kodllin_job_no is null`);
await E.go(P, '/batches'); await tiles.waitFor({ timeout: 20000 });
await page.getByRole('searchbox', { name: 'Search batches' }).fill(''); await tiles.getByRole('button', { name: /^To do/ }).click(); await page.waitForTimeout(400);
const [rb, rr] = q(`select b.batch_no || '|' || coalesce(c.run_no, c.kodllin_job_no) from batches b join cycles c on c.batch_id = b.id
  where b.status <> 'completed' and coalesce(c.run_no, c.kodllin_job_no) is not null and c.end_at > now() - interval '30 days'
    and c.cycle_no = (select max(cycle_no) from cycles where batch_id = b.id) order by c.end_at desc limit 1`).split('|');
if (rr) {
  E.check('GRP', 'row shows the run name next to the batch no.', await page.locator(`li[aria-label^="${rb} ·"]`).getByLabel(`Run ${rr}`).isVisible().catch(() => false), `${rb} ${rr}`);
  await page.getByRole('searchbox', { name: 'Search batches' }).fill(rr); await page.waitForTimeout(400);
  E.check('GRP', 'search by run name finds it', await page.locator(`li[aria-label^="${rb} ·"]`).count() >= 1, rr);
  await page.screenshot({ path: 'screenshots/GRP_run.png' });
}
await P.browser.close(); process.exit(0);
