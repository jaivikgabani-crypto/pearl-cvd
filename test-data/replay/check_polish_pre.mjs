// Check (local): "Send to polish" on a batch back from the laser (chocolate separated) opens Issue with that batch already picked (owner 07-12-2026)
import * as E from './engine.mjs';
const BATCH = process.argv[2];
const P = await E.floorPhone('polishpre', new Date('2026-12-01T12:00:00+05:30'));
await E.as(P, 'Gopal'); const { page } = P;
await E.go(P, '/laser');
await page.getByRole('button').filter({ hasText: /Raj · \d+ pcs? · / }).first().click();
await page.getByText('Height after laser').first().waitFor({ timeout: 20000 });
for (let i = 0; i < 12; i++) {
  const box = page.getByLabel(/^Height after laser piece \d+$/); if (!(await box.count())) break;
  const start = Number((await page.getByText(/^start/).first().innerText()).match(/[\d.]+/)[0]);
  await box.fill(String((start - 0.1).toFixed(2))); await box.press('Enter'); await page.waitForTimeout(300);
}
await page.getByLabel('Total weight of all pieces').fill('1.5').catch(() => {});
await page.getByRole('button', { name: /^Receive \d+ pcs/ }).click();
await E.returnedBy(page, 'Raj', 'Gopal');
await page.waitForTimeout(3000);
await E.shot(page, 'FIX_polish_pre_laser_received', true);
await E.go(P, `/batch?id=${BATCH}`);
await page.getByRole('link', { name: 'Send to polish' }).click({ timeout: 20000 });
await page.getByRole('group', { name: 'Side for the whole job' }).waitFor({ timeout: 20000 }).catch(() => {});
const btn = await page.getByRole('button', { name: /Send \d+ pcs to polish/ }).innerText().catch(() => 'NO SEND BUTTON');
await E.shot(page, 'FIX_polish_preselected_after_laser', true);
console.log(JSON.stringify({ url: page.url(), send: btn }));
await P.browser.close(); process.exit(0);
