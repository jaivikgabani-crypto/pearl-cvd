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
await P.browser.close(); process.exit(0);
