// App opened while the connection to the site hangs (owner 10-12-2026, iPhone Phone check: screen + server "no answer", saved 3 ms).
// The service worker keeps each screen's file and answers from it at once: taps open screens without waiting for the site.
// Run with PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1 so the hang also applies to the service worker's own requests.
import * as E from './engine.mjs';
const P = await E.floorPhone('swscreens', new Date()); const { page } = P; const ctx = page.context();
await E.onlineSession(P, 'Jaivik');
for (const p of ['/', '/machines', '/batches', '/stock', '/']) { await page.goto(`${E.APP}${p}`); await page.waitForTimeout(2500); }
await page.evaluate(() => { try { localStorage.removeItem('pearl_stuck'); } catch { /* */ } });
let held = 0; await ctx.route(/_rsc=|\/api\/version/, () => { held++; });   // the site never answers (screen files, version check)
await page.reload(); await page.getByRole('link', { name: 'Machines' }).first().waitFor({ timeout: 30000 }); await page.waitForTimeout(1500);
const times = [];
for (const [n, re] of [['Machines', /\/machines/], ['Batches', /\/batches/], ['Stock', /\/stock/], ['Today', /\/$/]]) {
  const t = Date.now(); await page.getByRole('link', { name: n }).first().click();
  times.push(`${n} ${await page.waitForURL(re, { timeout: 15000 }).then(() => Date.now() - t, () => 'stuck')}`);
}
const quick = times.every((x) => { const ms = Number(x.split(' ')[1]); return ms > 0 && ms < 2500; });
E.check('SWSCREENS', 'with the site hanging, screens open from the saved copy (under 2.5 s, no 3 s fallback)', quick && held > 0, `${times.join(' · ')} · requests held ${held}`);
const stuck = await page.evaluate(() => localStorage.getItem('pearl_stuck'));
E.check('SWSCREENS', 'no stuck tap recorded', !stuck, stuck ?? '');
await P.browser.close(); process.exit(0);
