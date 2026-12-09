// One bottom-bar place for Laser and Polish (owner 09-12-2026 "in bottom bar combine laser and polish option")
import * as E from './engine.mjs';
const P = await E.floorPhone('proctab', new Date()); const { page } = P;
await E.as(P, 'Jaivik'); await E.onlineSession(P, 'Jaivik');
await E.go(P, '/'); const bar = page.getByRole('navigation', { name: 'Main' }).first();
await bar.waitFor({ timeout: 20000 });
const names = (await bar.getByRole('link').allInnerTexts()).map((t) => t.trim());
E.check('PROC', 'bottom bar: one Laser·Polish place, no separate Polish', names.includes('Laser·Polish') && !names.includes('Polish') && !names.includes('Laser'), names.join(' | '));
const tab = bar.getByRole('link', { name: 'Laser·Polish' });
E.check('PROC', 'label fits (no overflow)', await tab.evaluate((el) => { const s = el.querySelector('span'); return s.scrollWidth <= el.clientWidth + 1; }));
await bar.screenshot({ path: 'screenshots/PROC_bar.png', scale: 'device' });
await tab.click(); await page.waitForURL(/\/laser/, { timeout: 20000 });
const sw = page.getByRole('navigation', { name: 'Laser or polish' });
E.check('PROC', 'tab opens Laser with a Laser | Polish switch', await sw.waitFor({ timeout: 20000 }).then(() => true, () => false));
await page.screenshot({ path: 'screenshots/PROC_laser.png' });
await sw.getByRole('link', { name: 'Polish' }).click(); await page.waitForURL(/\/polish/, { timeout: 20000 });
E.check('PROC', 'switch goes to Polish and the bar place stays lit', await tab.getAttribute('aria-current') === 'page');
await E.go(P, '/stock'); await bar.getByRole('link', { name: 'Laser·Polish' }).click(); await page.waitForURL(/\/(laser|polish)/, { timeout: 20000 });
E.check('PROC', 'the bar place reopens the one used last (Polish)', page.url().includes('/polish'), page.url());
// a lab operator (only Laser) keeps a plain Laser place, no switch
const L = await E.floorPhone('proctab2', new Date()); await E.as(L, 'Gopal'); await E.go(L, '/');
const n2 = (await L.page.getByRole('navigation', { name: 'Main' }).first().getByRole('link').allInnerTexts()).map((t) => t.trim());
E.check('PROC', 'lab desk keeps plain Laser', n2.includes('Laser') && !n2.includes('Laser·Polish'), n2.join(' | '));
await P.browser.close(); await L.browser.close(); process.exit(0);
