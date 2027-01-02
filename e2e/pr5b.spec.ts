// PR 5B with made-up data (e2e/mock/data.ts): labels never cut or silently dropped, a form saved once, light-mode text that reads.
// Run like screens.spec.ts (E2E_MOCK=1, app built with the mock address).
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { mockServer, openAs, PIN } from './mock/data';

test.skip(!process.env.E2E_MOCK, 'needs an app built for made-up data (E2E_MOCK=1)');
test.use({ storageState: { cookies: [], origins: [] }, serviceWorkers: 'block', bypassCSP: true });

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
/** every word of every label that will print lies inside the label, 1.5 mm from its sides */
const outside = (page: Page) => page.locator('.label:not(.no-print)').evaluateAll((els) => els.flatMap((x) => { const r = x.getBoundingClientRect(), mm = r.width / 62, bad: string[] = []; const w = document.createTreeWalker(x, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { const t = w.currentNode; if (!t.textContent?.trim()) continue; const g = document.createRange(); g.selectNodeContents(t);
    for (const b of g.getClientRects()) if (b.left < r.left + 1.5 * mm || b.right > r.right - 1.5 * mm || b.top + b.height * 0.17 < r.top || b.bottom - b.height * 0.17 > r.bottom) bad.push(t.textContent); }
  return bad; }));
async function labels(page: Page, items: object[]) {
  await openAs(page, 'supervisor', 'light', '/labels');
  await page.evaluate((i) => sessionStorage.setItem('pearl-labels', JSON.stringify(i)), items);
  await page.reload();
}
const full = { no: 'B22401', barcode: null, code: 'B3462', weight: 12.35, length: 10.1, width: 9.8, height: 1.4, machine: 'PE24', run: 'DEC01-26', packet: 'PKT-1234', color: 'FANCY BROWN' };

test('62 × 29 labels: a full one with REJECT and a very long code keeps every word on the paper', async ({ page, baseURL }) => {
  await mockServer(page, baseURL!);
  await labels(page, [{ ...full, tag: 'REJECT' }, { ...full, no: 'B22402', code: 'B3463-SEPARATED-PIECE-WITH-A-VERY-LONG-CODE-0001', pcs: 128, tag: 'OK' }]);
  await expect(page.locator('.label')).toHaveCount(2); await expect(page.getByRole('button', { name: 'Print', exact: true })).toBeEnabled();
  await expect(page.locator('.label [data-tag]')).toHaveText(['REJECT', 'OK']);
  await expect.poll(() => outside(page)).toEqual([]);
  await page.emulateMedia({ media: 'print' }); await expect.poll(() => outside(page), { message: 'on paper' }).toEqual([]);
});

test('labels: when OK / REJECT cannot be asked nothing prints and it says so; Try again brings the REJECT', async ({ page, baseURL }) => {
  await mockServer(page, baseURL!); let up = false;
  await page.route('**/rpc/piece_label_info', (r) => r.fulfill(up ? { status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ B22401: { machine: 'PE24', run: 'DEC01-26', hold: 'REJECT' } }) } : { status: 500, contentType: 'application/json', headers: cors, body: '{"message":"down"}' }));
  await labels(page, [full]);
  await expect(page.getByRole('alert').filter({ hasText: 'OK / REJECT could not be checked' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print', exact: true })).toBeDisabled();
  up = true; await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.label [data-tag]')).toHaveText('REJECT'); await expect(page.getByRole('button', { name: 'Print', exact: true })).toBeEnabled();
});

test('labels: a chocolate asked for that is not there is named, not dropped in silence', async ({ page, baseURL }) => {
  await mockServer(page, baseURL!);
  await openAs(page, 'supervisor', 'light', '/labels?choc=CH_9999');
  await expect(page.getByRole('alert').filter({ hasText: 'Not found, so not printed: CH_9999' })).toBeVisible();
});

test('utility reading: a lost answer keeps the id for the same values and gives a new one to changed values', async ({ page, baseURL }) => {
  await mockServer(page, baseURL!); let lose = true; const sent: { client_id: string; id: string }[] = [];
  await page.route('**/rpc/sync_push', (r) => { const items = r.request().postDataJSON().p_items as { client_id: string; kind: string; payload: { reading_id: string } }[];
    for (const i of items) if (i.kind === 'utility.add') sent.push({ client_id: i.client_id, id: i.payload.reading_id });
    return lose ? r.abort() : r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(items.map((i) => ({ client_id: i.client_id, status: 'applied' }))) }); });
  await openAs(page, 'admin', 'light', '/utilities');
  await page.getByRole('button', { name: 'Chiller' }).click();
  const amps = page.getByLabel(/^Amps/);
  const save = async (value: string) => { await amps.fill(value); await page.getByRole('button', { name: /^Save/ }).first().click(); await page.getByLabel('PIN').fill(PIN); };
  const cancel = async () => { await page.getByRole('alertdialog', { name: 'Not saved' }).getByRole('button').click(); await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click(); };
  await save('13'); await expect(page.getByRole('dialog').getByRole('alert')).toContainText(/Not saved|internet|connection/i); await cancel();
  await save('13'); await expect.poll(() => sent.length).toBe(2); await expect(page.getByRole('dialog').getByRole('alert')).toContainText(/Not saved|internet|connection/i); await cancel();
  lose = false; await save('14'); await expect.poll(() => sent.length).toBe(3);
  expect(sent[1]).toEqual(sent[0]); expect(sent[2].client_id).not.toBe(sent[0].client_id); expect(sent[2].id).not.toBe(sent[0].id);
});

test('Admin → People: an Admin changes staff shifts and rights, never the Owner’s', async ({ page, baseURL }) => {
  await mockServer(page, baseURL!);
  await page.route('**/rest/v1/people?*', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify([
    { id: 'p-owner', name: 'Test Owner', role: 'admin', home_site_id: null, active: true, is_owner: true, shift: 'both' }, { id: 'p-operator', name: 'Test Operator', role: 'operator', home_site_id: null, active: true, is_owner: false, shift: 'day' }]) }));
  await openAs(page, 'admin', 'light', '/admin');
  await expect(page.getByLabel('Test Operator shift')).toBeEnabled(); await expect(page.getByLabel('Test Owner shift')).toBeDisabled();
  await expect(page.getByRole('listitem').filter({ hasText: 'Test Operator' }).getByRole('button', { name: 'Rights' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Test Owner' }).getByRole('button', { name: 'Rights' })).toHaveCount(0);
});

// light mode text reads at WCAG AA (PR 5B): these screens all failed before
const SCREENS = ['/', '/machines', '/batches', '/stock', '/boxes', '/machine?code=PE09', '/laser', '/polish', '/cylinders', '/utilities', '/maintenance', '/final-blocks'];
for (const role of ['admin', 'owner'] as const) test(`light mode contrast, ${role}`, async ({ page, baseURL }) => {
  test.setTimeout(240_000); await mockServer(page, baseURL!); await openAs(page, role, 'light', '/');
  const bad: string[] = [];
  for (const path of SCREENS) {
    await page.goto(path); await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {}); await page.waitForTimeout(700);
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'), null, { timeout: 3000 }).catch(() => {});
    const { violations } = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
    for (const v of violations) for (const n of v.nodes) bad.push(`${path} ${n.any[0]?.message} ${n.html.slice(0, 120)}`);
  }
  expect(bad).toEqual([]);
});
