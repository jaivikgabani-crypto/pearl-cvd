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
await P.browser.close(); process.exit(0);
