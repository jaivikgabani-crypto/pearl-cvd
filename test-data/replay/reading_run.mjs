// Reading screen: the run name stands out, with batch, pieces, weight, moly, recipe and start (owner 10-12-2026)
import * as E from './engine.mjs';
const code = process.env.RUN_MACHINE || 'PE01';
const P = await E.floorPhone('readingrun', new Date()); const { page } = P;
await E.as(P, 'Jaivik'); await E.onlineSession(P, 'Jaivik');
await E.go(P, `/machine?code=${code}&do=reading`);
const run = page.getByLabel(/^Run /).first();
const txt = await run.waitFor({ timeout: 20000 }).then(() => run.getAttribute('aria-label'), () => '');
E.check('READING', 'run name is highlighted at the top', !!txt, txt);
// "Next" on the keyboard goes through the Set tiles too (owner 10-12-2026: the set can be changed)
await page.getByLabel('Temp', { exact: true }).focus(); const seq = [];
for (let i = 0; i < 7; i++) { seq.push(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))); await page.keyboard.press('Enter'); }
E.check('READING', 'Next goes Temp → Power → RP → Chamber Set → Chamber Act. → Plenum Set → Plenum Act.', seq.join('|') === 'Temp|Power|RP|Chamber Set|Chamber Act.|Plenum Set|Plenum Act.', seq.join(' → '));
const box = page.getByRole('region', { name: 'Running batch' });
const t = await box.innerText().catch(() => '');
E.check('READING', 'batch, pieces, moly (kind and size) and start are shown', ['Batch', 'Pieces', 'Moly', 'Started'].every((k) => t.includes(k)) && (!process.env.RUN_MOLY || /Top: Flat Ø \d/.test(t) && /Bottom: Groove Ø \d/.test(t)), t.replace(/\s+/g, ' ').slice(0, 160));
await page.screenshot({ path: 'screenshots/READING_run_details.png' });
// the machine page: run name and cycle no. highlighted on a running machine
await E.go(P, `/machine?code=${code}`);
const mr = page.getByLabel(/^Run /).first(); const mc = page.getByLabel(/^Cycle \d+/).first();
const ok = await mr.waitFor({ timeout: 20000 }).then(() => true, () => false) && await mc.isVisible().catch(() => false);
E.check('MACHINE', 'running machine shows run name and cycle no. highlighted', ok, `${await mr.getAttribute('aria-label').catch(() => '')} · ${await mc.getAttribute('aria-label').catch(() => '')}`);
await page.screenshot({ path: 'screenshots/MACHINE_run_cycle.png' });
await P.browser.close(); process.exit(0);
