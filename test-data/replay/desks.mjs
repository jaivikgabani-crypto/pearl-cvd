// Working screens (owner 08-12-2026): each person opens their own desk; the bottom bar follows the desk.
//   node test-data/replay/desks.mjs   (local only)
import * as E from './engine.mjs';
const PEOPLE = [
  ['Lalit', 'laser', ['Waiting for laser', 'At the laser'], ['Today', 'Laser', 'Polish', 'Stock']],
  ['Pinal', 'polish', ['Waiting for polish', 'At polish'], ['Today', 'Polish', 'Stock']],
  ['Gopal', 'lab', [], ['Today', 'Machines', 'Batches', 'Laser', 'Stock']],
  ['Amit', 'admin', ['Needs attention', 'Set-up'], ['Today', 'Machines', 'Batches', 'Laser', 'Polish', 'Stock']],   // 09-12-2026: admin does every task
  ['Jaivik', 'owner', ['Needs attention', 'What the numbers say', 'Where machine time goes', 'Work by person', 'Pieces', 'Everything'], ['Today', 'Machines', 'Batches', 'Laser', 'Polish', 'Stock']],
];
const P = await E.floorPhone('desks', new Date()); const { page } = P;
for (const [who, desk, sections, bar] of PEOPLE) {
  await E.onlineSession(P, who);
  await page.goto(`${E.APP}/`); await page.waitForTimeout(2500);
  const heads = await page.locator('main h2').allInnerTexts();
  const nav = (await page.getByRole('navigation', { name: 'Main' }).first().getByRole('link').allInnerTexts()).map((t) => t.trim()).filter((t) => t !== 'More');
  const okHeads = sections.every((s) => heads.some((h) => h.toUpperCase().startsWith(s.toUpperCase())));
  const okBar = JSON.stringify(nav) === JSON.stringify(bar);
  await E.shot(page, `DESK_${desk}`, true);
  E.check('DESK', `${who} (${desk}) opens the ${desk} desk; bottom bar ${bar.join(' · ')}`, okHeads && okBar, `sections: ${heads.join(' | ')} · bar: ${nav.join(' · ')}`);
  if (desk === 'owner' || desk === 'admin') {   // they can look at the other desks
    const tabs = await page.getByRole('tab').allInnerTexts();
    E.check('DESK', `${who} can switch to the other desks`, tabs.length >= 4, tabs.join(' · '));
    if (desk === 'owner') for (const t of ['Laser', 'Polish', 'Lab']) { await page.getByRole('tab', { name: t, exact: true }).click(); await page.waitForTimeout(800); await E.shot(page, `DESK_owner_views_${t}`, true); }
  }
}
// a laser person sees no Admin anywhere; the admin page refuses them
await E.onlineSession(P, 'Lalit'); await page.goto(`${E.APP}/admin`); await page.waitForTimeout(1500);
E.check('DESK', 'laser person cannot open Admin', await page.getByText('Admin only.').isVisible(), '');
await P.browser.close(); process.exit(0);
