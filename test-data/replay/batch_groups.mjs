// Batches split by who acts (owner 09-12-2026 "redesign further"): To do (lab) · Growing · At laser / polish; search looks everywhere.
import * as E from './engine.mjs';
import { execFileSync } from 'node:child_process';
const q = (sql) => execFileSync('psql', ['postgresql://postgres:postgres@127.0.0.1:54322/postgres', '-qAt', '-c', sql], { encoding: 'utf8' }).trim();
const P = await E.floorPhone('batchgroups', new Date()); const { page } = P;
await E.as(P, 'Jaivik'); await E.onlineSession(P, 'Jaivik');
await E.go(P, '/batches');
const tiles = page.getByRole('navigation', { name: 'Batch states' }); await tiles.waitFor({ timeout: 20000 });
const names = (await tiles.getByRole('button').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
E.check('GRP', 'state map: every state that has batches, with its count', names.length >= 1 && names.every((n) => /\d/.test(n)), names.join(' | '));
const pressed = tiles.locator('button[aria-pressed="true"]');
E.check('GRP', 'one state is open', await pressed.count() === 1, await pressed.innerText().catch(() => ''));
const openLabel = (await pressed.getAttribute('aria-label')).replace(/ \d+.*$/, '');
const rows = await page.locator('li[aria-label]').count();
E.check('GRP', 'the list shows only that state', rows > 0 && await page.locator('li[aria-label]').evaluateAll((els, l) => els.every((e) => e.getAttribute('aria-label').endsWith(`· ${l}`)), openLabel), `${openLabel} · ${rows} rows`);
await page.screenshot({ path: 'screenshots/GRP_todo.png' });
// search looks in every state
const one = q(`select batch_no from batches where status <> 'completed' and batch_no is not null order by created_at desc limit 1`);
await page.getByRole('searchbox', { name: 'Search batches' }).fill(one); await page.waitForTimeout(500);
E.check('GRP', 'search looks in every group', await page.locator(`li[aria-label^="${one} ·"]`).count() >= 1, one);
// run name identifies the batch (owner 09-12-2026); local test data: give one waiting batch a run name if none has one
q(`update cycles set run_no = 'TESTRUN-' || cycle_no where id = (select c.id from cycles c join batches b on b.id = c.batch_id where b.status <> 'completed' and c.end_at > now() - interval '30 days' order by c.end_at desc limit 1) and run_no is null and kodllin_job_no is null`);
await E.go(P, '/batches'); await tiles.waitFor({ timeout: 20000 });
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
