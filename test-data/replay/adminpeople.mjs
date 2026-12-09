// Admin → People lists everyone with "Make owner" on admins (owner 09-12-2026: "no option to make owner")
import * as E from './engine.mjs';
const P = await E.floorPhone('adminpeople', new Date()); const { page } = P;
const bad = []; page.on('response', (r) => { if (r.url().includes('/rest/v1/') && r.status() >= 400) bad.push(`${r.status()} ${r.url().split('?')[0].split('/rest/v1/')[1]}`); });
await E.onlineSession(P, process.env.WHO || 'Amit');
await page.goto(`${E.APP}/admin?tab=people`); await page.waitForTimeout(3000);
const owners = await page.getByRole('button', { name: /Make owner|Not owner/ }).count();
const rows = await page.locator('main li').count();
await E.shot(page, 'ADMIN_people', true);
E.check('ADMIN', 'People tab lists people, Make owner on admins', rows > 0 && owners > 0, `rows ${rows}, owner buttons ${owners}; errors: ${bad.join(', ') || 'none'}`);
// mark the admin as owner, then take it back (leaves the data as it was)
const amit = page.locator('main li').filter({ hasText: /^Amit/ });
await amit.getByRole('button', { name: 'Make owner' }).click(); await page.waitForTimeout(2000);
const marked = await page.getByText(/Amit is the owner/).first().isVisible();
await amit.getByRole('button', { name: 'Not owner' }).click(); await page.waitForTimeout(2000);
E.check('ADMIN', 'Make owner works, and can be taken back', marked && await page.getByText(/no longer the owner/).first().isVisible(), '');
await P.browser.close(); process.exit(0);
