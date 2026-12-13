// A tapped screen that never opens (owner 10-12-2026, iPhone installed app): screen fetches never answer and the first page load hangs
// Run with NO_SW=1: with the service worker on, screens open from its saved copies before the 3 s watch (see sw_screens.mjs).
// too (stuck offline helper). After 3 s the app loads the page, after 8 s it switches the helper off and loads again; Sync shows "Phone check".
import * as E from './engine.mjs';
const P = await E.floorPhone('stucktap', new Date()); const { page } = P;
await E.onlineSession(P, 'Jaivik');
await page.route(/_rsc=/, () => {});                       // the in-app move never gets its screen
let hung = 0; await page.route('**/machines', (r) => { if (r.request().resourceType() === 'document' && !hung++) return; return r.continue(); });   // first page load hangs
await page.goto(`${E.APP}/`); await page.getByRole('link', { name: 'Machines' }).first().waitFor({ timeout: 30000 }); await page.waitForTimeout(3000);
// tapping again and again (owner video 10-12-2026) must not restart the watch: Batches, Today, then Machines last
const t = Date.now();
for (const n of ['Batches', 'Today', 'Machines']) { await page.getByRole('link', { name: n }).first().click(); await page.waitForTimeout(900); }
const ms = await page.waitForURL(/\/machines/, { timeout: 30000 }).then(() => page.getByRole('heading', { name: 'Machines' }).first().waitFor({ timeout: 30000 })).then(() => Date.now() - t, () => -1);
E.check('STUCK', 'a tapped screen that hangs opens anyway (within 15 s)', ms > 0 && ms < 15000, `${ms} ms, first load hung: ${hung > 0}`);
await page.unroute(/_rsc=/); await page.goto(`${E.APP}/sync`);
const box = page.getByRole('region', { name: 'Phone check' });
const txt = await box.innerText({ timeout: 20000 }).catch(() => '');
E.check('STUCK', 'Sync shows a Phone check with what was stuck', /to \/machines/.test(txt) && /screen/.test(txt) && /server/.test(txt) && /storage/.test(txt) && /Version /.test(await page.locator('body').innerText()), txt.replace(/\s+/g, ' ').slice(0, 220));
await page.screenshot({ path: 'screenshots/SYNC_phone_check.png', fullPage: true });
await P.browser.close(); process.exit(0);
