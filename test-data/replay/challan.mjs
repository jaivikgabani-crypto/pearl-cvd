// Challan after issuing stock for a process; outside laser party is a small link (owner 09-12-2026)
import * as E from './engine.mjs';
const P = await E.floorPhone('challan', new Date()); const { page } = P;
await E.as(P, 'Gopal');
await E.go(P, '/laser'); await page.getByRole('button', { name: 'Issue', exact: true }).click({ timeout: 20000 });
// the outside party is no longer a big button: in-house by default, a small "Outside party (rare)" link
const bigOutside = await page.getByRole('button', { name: 'Outside party', exact: true }).count();
const link = page.getByRole('button', { name: 'Outside party (rare)' });
E.check('CHALLAN', 'laser issue: in-house by default, outside party is a small link', bigOutside === 0 && await link.isVisible() && await page.getByText('Laser operator', { exact: true }).isVisible(), '');
await link.click(); const outsideOn = await page.getByText('Outside laser party', { exact: true }).isVisible() && await page.getByPlaceholder('Challan no').isVisible();
await page.getByRole('button', { name: 'Back to in-house' }).click();
E.check('CHALLAN', 'outside party can still be chosen, and back', outsideOn && await page.getByText('Laser operator', { exact: true }).isVisible(), '');
const piece = process.env.PIECE || 'B20021';
await page.getByRole('textbox', { name: 'Search pieces' }).fill(piece);
await page.locator('ul li button').filter({ hasText: piece }).first().click({ timeout: 10000 });
await page.getByRole('group', { name: 'Process' }).getByRole('button').first().click();
await page.getByLabel('Issue to').selectOption({ label: 'Lalit' });
await page.getByRole('textbox', { name: 'Remarks' }).fill('challan test');
await page.getByRole('button', { name: /^Issue 1 pcs/ }).click();
await E.returnedBy(page, 'Lalit', 'Gopal');
await page.getByText('Issued', { exact: true }).waitFor({ timeout: 20000 });
await E.shot(page, 'CHALLAN_offer', true);
E.check('CHALLAN', 'after the issue: "Print challan" is offered', await page.getByRole('link', { name: 'Print challan' }).isVisible(), await page.locator('main').innerText().then((t) => t.slice(0, 120)));
await page.getByRole('link', { name: 'Print challan' }).click();
await page.getByText('Delivery challan', { exact: true }).waitFor({ timeout: 60000 });
const body = await page.locator('main').innerText();
await E.shot(page, 'CHALLAN_laser', true);
E.check('CHALLAN', 'challan shows company, job no, Lalit, the piece and remarks', /LJ\/\d+/.test(body) && body.includes('Lalit') && body.includes(piece) && body.includes('challan test') && body.includes('for job work'), body.replace(/\s+/g, ' ').slice(0, 300));
// later, from the job at the laser
await E.go(P, '/laser'); const row = page.getByRole('button').filter({ hasText: new RegExp(`${piece}`) }).first(); await row.click({ timeout: 20000 });
E.check('CHALLAN', 'the job at the laser has a Challan link', await page.getByRole('link', { name: 'Challan' }).isVisible(), '');
await P.browser.close(); process.exit(0);
