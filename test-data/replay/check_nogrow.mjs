// Check (local): laser receive refuses a height above the height before the laser (owner 07-12-2026)
import * as E from './engine.mjs';
const P = await E.floorPhone('nogrow', new Date(process.argv[3] ?? '2026-12-01T10:00:00+05:30'));
await E.as(P, 'Gopal'); const { page } = P;
await E.laserIssue(P, { pieces: [process.argv[2] ?? 'CH_1019'], processes: ['Separate'], to: 'Raj', where: 'nogrow' });
await E.go(P, '/laser');
await page.getByRole('button').filter({ hasText: /Raj · \d+ pcs? · / }).first().click();
await page.getByText('Height after laser').first().waitFor({ timeout: 20000 });
const start = Number((await page.getByText(/^start/).first().innerText()).match(/[\d.]+/)[0]);
const box = page.getByLabel(/^Height after laser piece \d+$/); const label = await box.getAttribute('aria-label');
await box.fill(String((start + 0.2).toFixed(2))); await box.press('Enter');
await page.waitForTimeout(400);
const still = await page.getByLabel(label, { exact: true }).count();
const msg = await page.getByRole('alert').first().innerText().catch(() => '');
await E.shot(page, 'FIX_laser_height_higher_refused', true);
console.log(JSON.stringify({ start, typed: start + 0.2, stayedOnPiece: still === 1, msg }));
await box.fill(String(start)); await box.press('Enter'); await page.waitForTimeout(300);
console.log('after equal value moved on:', (await page.getByLabel(label, { exact: true }).count()) === 0);
await P.browser.close(); process.exit(0);
