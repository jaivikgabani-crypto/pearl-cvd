// Many labels at once (owner 09-12-2026): /labels?choc=CH_…,C… prints exactly those chocolates; unknown numbers are named.
import * as E from './engine.mjs';
const P = await E.floorPhone('labels', new Date()); const { page } = P;
await E.as(P, 'Gopal'); await E.onlineSession(P, 'Gopal');
await E.go(P, '/labels?choc=CH_1005,C1004,CH_1003,CH_1002,CH_99999');
await page.getByText('Not found: CH_99999').waitFor({ timeout: 20000 });
const n = await page.locator('.label').count();
const t = (await page.locator('main').innerText()).replace(/\u200b/g, '').replace(/\s+/g, ' ');
E.check('LABELS', '4 labels in the given order, short code, ct, run name, pcs, colour (not white), missing number named', n === 4 && /C1005.*C1004.*C1003.*C1002/.test(t) && t.includes('212.35 ct') && t.includes('PE16 PE25/JUL02-26 12 pcs YELLOW') && t.includes('SEP01-26 12 pcs H') && !t.includes('WHITE'), `${n} · ${t.slice(0, 200)}`);
await E.shot(page, 'LABELS_many', true);
await E.go(P, '/stock'); await page.getByRole('tab', { name: /Chocolate/ }).click().catch(() => {});
await page.getByRole('checkbox', { name: 'Select all shown' }).check({ timeout: 20000 });
const sel = (await page.locator('main').innerText()).match(/(\d+) found · (\d+) selected/);
E.check('LABELS', 'Stock: select all shown ticks every row on the page', !!sel && Number(sel[2]) === Math.min(Number(sel[1]), 100), sel?.[0]);
await P.browser.close(); process.exit(0);
