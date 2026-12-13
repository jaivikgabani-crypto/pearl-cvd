// An old copy of the app meets a newer server: it must reload by itself, and links must still open (owner 09-12-2026)
import * as E from './engine.mjs';
const P = await E.floorPhone('stalecopy', new Date()); const { page } = P;
await E.onlineSession(P, 'Jaivik');
await page.goto(`${E.APP}/`); await page.waitForTimeout(2500);
let loads = 0; page.on("load", () => loads++);
await page.route('**/api/version', (r) => r.fulfill({ json: { build: 'newer-deploy' } }));
await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await page.waitForTimeout(3000);
E.check('STALE', 'coming back to the front with a newer version live → the app reloads once', loads === 1, `page loads: ${loads}`);
await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await page.waitForTimeout(3000);
E.check('STALE', 'no reload loop (a second check within a minute does not reload)', loads === 1, `page loads: ${loads}`);
const nav = page.getByRole('navigation', { name: 'Main' }).first();
await nav.getByRole('link', { name: 'Stock', exact: true }).click(); await page.waitForTimeout(3000);
E.check('STALE', 'still on an old copy: tapping Stock opens Stock (full page load)', new URL(page.url()).pathname === '/stock' && loads === 2, `${page.url()} loads ${loads}`);
await page.unroute('**/api/version');
await P.browser.close(); process.exit(0);
