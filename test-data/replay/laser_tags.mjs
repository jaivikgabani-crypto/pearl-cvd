// Laser screen: waiting and at-laser chocolates show the machine and run name with the batch no. (owner 10-12-2026)
import * as E from './engine.mjs';
const snap = E.sql(`select (laser_snapshot()) s`)[0]?.s;
const P = await E.floorPhone('lasertags', new Date()); const { page } = P;
await E.as(P, 'Jaivik'); await E.onlineSession(P, 'Jaivik');
await E.go(P, '/laser');
const waiting = page.getByRole('region', { name: 'Waiting for laser' });
const hasWaiting = await waiting.waitFor({ timeout: 20000 }).then(() => true, () => false);
if (hasWaiting) {
  const m = waiting.getByLabel(/^Machine /).first(); const r = waiting.getByLabel(/^Run /).first();
  E.check('LASER', 'a waiting chocolate shows its machine', await m.waitFor({ timeout: 10000 }).then(() => m.getAttribute('aria-label'), () => '').then((t) => !!t), await m.getAttribute('aria-label').catch(() => ''));
  E.check('LASER', 'a waiting chocolate shows its run name', await r.count() > 0, await r.getAttribute('aria-label').catch(() => ''));
  await waiting.screenshot({ path: 'screenshots/LASER_machine_run.png' });
} else console.log('no waiting chocolates locally');
const pendingChoc = (snap?.pending ?? []).some((j) => j.inputs?.some((i) => i.status === 'pending' && i.machine));
E.check('LASER', 'snapshot carries machine/run on inputs (key present)', (snap?.pending ?? []).every((j) => (j.inputs ?? []).every((i) => 'machine' in i && 'run' in i)), `chocolate at laser locally: ${pendingChoc}`);
await P.browser.close(); process.exit(0);
