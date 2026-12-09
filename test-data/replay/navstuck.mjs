// Repro: admin taps bottom-bar places; does the screen change? (owner video 09-12-2026)
import * as E from './engine.mjs';
const P = await E.floorPhone('navstuck', new Date()); const { page } = P;
const errs = []; page.on('pageerror', (e) => errs.push('pageerror: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
await E.onlineSession(P, process.env.WHO || 'Amit');
await page.goto(`${E.APP}/`); await page.waitForTimeout(2500);
if (process.env.TAB) { await page.getByRole('tab', { name: process.env.TAB, exact: true }).click(); await page.waitForTimeout(800); }
const nav = page.getByRole('navigation', { name: 'Main' }).first();
const names = (await nav.getByRole('link').allInnerTexts()).map((t) => t.trim());
console.log('bar:', names.join(' · '));
for (const n of [...names.filter((x) => x !== 'Today' && x !== 'More'), 'Today']) {
  const before = page.url(); const t0 = Date.now();
  await nav.getByRole('link', { name: n, exact: true }).click();
  let moved = false; for (let i = 0; i < 40; i++) { await page.waitForTimeout(100); if (page.url() !== before) { moved = true; break; } }
  await page.waitForTimeout(600);
  console.log(n.padEnd(10), moved ? `→ ${new URL(page.url()).pathname} in ${Date.now() - t0}ms` : 'STUCK', '| h1:', (await page.locator('header, main').first().innerText()).split('\n')[0]);
}
console.log(errs.length ? errs.join('\n') : 'no JS errors');
await P.browser.close(); process.exit(0);
