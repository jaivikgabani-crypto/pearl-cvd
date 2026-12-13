// No long lists (owner 09-12-2026): old batches only by search; boxed / old chocolates not in "Waiting for laser"; machine badge on the piece page
import * as E from './engine.mjs';
import { execFileSync } from 'node:child_process';
const q = (sql) => execFileSync('psql', ['postgresql://postgres:postgres@127.0.0.1:54322/postgres', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' }).trim();
const P = await E.floorPhone('longlists', new Date()); const { page } = P;
await E.as(P, 'Jaivik'); await E.onlineSession(P, 'Jaivik');
// Batches: old ones are a count, not a list
await E.go(P, '/batches'); await page.getByLabel('Search batches').waitFor({ timeout: 30000 });
const oldLine = page.getByLabel('Old batches');
const hasOld = await oldLine.isVisible().catch(() => false);
E.check('LONG', 'Batches: old batches are one line, no list', hasOld ? (await page.getByRole('list', { name: 'Old, not closed' }).count()) === 0 && /old batches .* not listed/i.test(await oldLine.innerText()) : 'GAP', hasOld ? await oldLine.innerText() : 'no old batch locally');
await E.shot(page, 'LONG_batches');
// Laser: a chocolate kept in a box is not in "Waiting for laser"
const boxed = q(`select c.short_code from chocolates c join cycles cy on cy.id = c.origin_cycle_id where c.status = 'available' and c.box_id is not null and cy.end_at > now() - interval '30 days' and c.short_code is not null limit 1`);
await E.go(P, '/laser'); await page.getByRole('heading', { name: 'Laser', exact: true }).first().waitFor({ timeout: 20000 }); await page.waitForTimeout(1500);
const wait = await page.getByRole('region', { name: 'Waiting for laser' }).innerText().catch(() => '');
E.check('LONG', 'Laser: a boxed chocolate is not in "Waiting for laser"', boxed ? !wait.includes(boxed) : 'GAP', boxed || 'no recent boxed chocolate locally');
// piece page: machine as a badge for a chocolate
const ch = q(`select coalesce(c.short_code, c.chocolate_no) || '|' || m.code from chocolates c join cycles cy on cy.id = c.origin_cycle_id join machines m on m.id = cy.machine_id where c.deleted_at is null order by c.created_at desc limit 1`).split('|');
await E.go(P, `/piece?q=${encodeURIComponent(ch[0])}`);
const badge = page.getByLabel(`Machine ${ch[1]}`).first();
await badge.waitFor({ timeout: 20000 }).catch(() => {});
E.check('LONG', 'piece page: chocolate shows "Grown on" with the machine badge', await badge.isVisible().catch(() => false) && /Grown on/.test(await page.locator('main').innerText()), ch.join(' '));
await E.shot(page, 'LONG_piece');
await P.browser.close();
