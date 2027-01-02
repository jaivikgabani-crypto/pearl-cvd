// The changed screens with made-up data (e2e/mock/data.ts), phone and computer, light and dark: nothing cut off, text readable, a picture of each.
// No server and no secrets: build with a made-up address, start it, then run only this file:
//   NEXT_PUBLIC_SUPABASE_URL=https://mock.invalid NEXT_PUBLIC_SUPABASE_ANON_KEY=mock npm run build && npm start
//   E2E_MOCK=1 E2E_SHOTS=/tmp/shots npx playwright test screens --trace off
import fs from 'node:fs';
import { type Browser, expect, type Page, test, type Locator } from '@playwright/test';
import { CONTRAST, typePin as typeAnyPin } from './helpers';
import { canContinue } from '../src/lib/floor';
import { BOXES, CODE, FLOOR, LOCK, type MockRole, mockServer, openAs, PIN, picksWith, RESULT, SAVED, TELEMETRY, DRAFTS, HANDS, LASER, POLISH, PACKED, WAITING, YY } from './mock/data';

test.skip(!process.env.E2E_MOCK, 'needs an app built for made-up data (E2E_MOCK=1)');
test.describe.configure({ mode: 'parallel' });
test.use({ storageState: { cookies: [], origins: [] }, serviceWorkers: 'block', bypassCSP: true });

const text = (page: Page, t: string | RegExp) => expect(page.getByText(t).filter({ visible: true }).first()).toBeVisible();
const none = (page: Page, t: string | RegExp) => expect(page.getByText(t).filter({ visible: true })).toHaveCount(0);
/** "To put in box" with its count pill */
const boxCount = (page: Page, n: number) => expect(page.locator('[data-box-waiting]').getByRole('heading', { name: /To put in box/ })).toContainText(String(n));
/** the page as a computer prints it: its number of pages (a label is one, never a blank second one); kept beside the pictures */
const printed = async (page: Page, name: string) => { const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true }); if (process.env.E2E_SHOTS) fs.writeFileSync(`${process.env.E2E_SHOTS}/${name}-print.pdf`, pdf); return pdf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g)?.length; };
/** the label itself: its kind, every word inside the safe 58 × 22 mm and none over another, a plain-letter QR, and as many pages as labels */
async function label(page: Page, name: string, lot: string, n = 1) {
  const el = page.locator('.label').first(); await expect(el).toHaveAttribute('data-lot', lot); await expect(page.locator('.label')).toHaveCount(n); await expect(el.locator('svg[aria-label^="QR code"]')).toBeVisible(); await page.waitForTimeout(300);
  expect(await el.locator('[aria-label^="QR code"]').getAttribute('aria-label')).toMatch(/^[\x20-\x7e]+$/);
  const out = () => el.evaluate((x) => { const r = x.getBoundingClientRect(), mm = r.width / 62, bad: string[] = [], rects: { t: Node; left: number; right: number; top: number; bottom: number }[] = []; const w = document.createTreeWalker(x, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) { const t = w.currentNode; if (!t.textContent?.trim()) continue; const g = document.createRange(); g.selectNodeContents(t);
      for (const q of g.getClientRects()) { const b = { left: q.left, right: q.right, top: q.top + q.height * 0.17, bottom: q.bottom - q.height * 0.17 }; /* the letters, not their line */ if (b.left < r.left + 1.8 * mm || b.right > r.right - 1.8 * mm || b.top < r.top + 3 * mm || b.bottom > r.bottom - 3 * mm) bad.push(t.textContent); else if (rects.some((o) => o.t !== t && Math.min(o.right, b.right) - Math.max(o.left, b.left) > 0.2 * mm && Math.min(o.bottom, b.bottom) - Math.max(o.top, b.top) > 0.25 * mm)) bad.push(`over another word: ${t.textContent}`); rects.push({ t, ...b }); } }
    return bad; });
  expect(await out(), 'words outside the safe area').toEqual([]);
  expect(await quiet(el), 'QR: 2 mm of white on every side, no word in it').toEqual([]);
  if (process.env.E2E_SHOTS) await el.screenshot({ path: `${process.env.E2E_SHOTS}/${name}-screen.png` });
  expect(await printed(page, name), 'printed pages').toBe(n); await page.emulateMedia({ media: 'print' }); expect(await out(), 'words outside the safe area on paper').toEqual([]); await page.emulateMedia({ media: null });
}
/** every QR of a label (31-12-2026): 2 mm of white round its black squares, inside the label, and no letter in that white */
const quiet = (el: Locator) => el.evaluate((x) => { const r = x.getBoundingClientRect(), mm = r.width / 62, bad: string[] = [];
  for (const svg of x.querySelectorAll('svg[aria-label^="QR code"]')) { const q = svg.querySelector('path')!.getBoundingClientRect(); const need = 2 * mm - 0.5;
    if (q.left - r.left < need || q.top - r.top < need || r.bottom - q.bottom < need || r.right - q.right < need) bad.push(`edge ${((q.left - r.left) / mm).toFixed(2)} ${((q.top - r.top) / mm).toFixed(2)} ${((r.bottom - q.bottom) / mm).toFixed(2)}`);
    const w = document.createTreeWalker(x, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) { const t = w.currentNode; if (!t.textContent?.trim() || svg.contains(t)) continue; const g = document.createRange(); g.selectNodeContents(t);
      for (const b of g.getClientRects()) if (b.left < q.right + need && b.right > q.left - need && b.top + b.height * 0.17 < q.bottom + need && b.bottom - b.height * 0.17 > q.top - need) bad.push(`near ${t.textContent}`); } }
  return bad; });
/** JSON for one server function, in place of the made-up default */
const rpc = (p: Page, name: string, body: unknown) => p.route(`**/rpc/${name}`, (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) }));
/** 62 × 28.9 mm labels without a data-lot: a plain-letter QR with 2 mm of white and no word in it, no word cut off by the label or by its own box, one printed page each */
async function roll(page: Page, name: string, n: number) {
  const all = page.locator('.label'); await expect(all).toHaveCount(n);
  for (const el of await all.all()) { const qr = el.locator('svg[aria-label^="QR code"]'); await expect(qr).toHaveAttribute('data-qr', /^[\x20-\x7e]+$/); expect(await quiet(el), 'QR: 2 mm of white on every side, no word in it').toEqual([]); }
  const cut = () => all.evaluateAll((els) => els.flatMap((x) => { const r = x.getBoundingClientRect(), bad: string[] = []; const w = document.createTreeWalker(x, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) { const t = w.currentNode; if (!t.textContent?.trim()) continue; const g = document.createRange(); g.selectNodeContents(t);
      for (const b of g.getClientRects()) if (b.left < r.left || b.right > r.right + 0.5 || b.top + b.height * 0.17 < r.top || b.bottom - b.height * 0.17 > r.bottom) bad.push(t.textContent); }
    return bad; }));
  await expect.poll(cut, { message: 'words cut off' }).toEqual([]);
  if (process.env.E2E_SHOTS) await all.first().screenshot({ path: `${process.env.E2E_SHOTS}/${name}-screen.png` });
  await expect.poll(() => page.getByRole('button', { name: /^Print/ }).isEnabled()).toBe(true);
  expect(await printed(page, name), 'printed pages').toBe(n);
}
/** /labels as Stock opens it: a block and a harvested seed of PE17 · OCT 01, their batch at cycle 2 */
async function pieceLabels(p: Page) {
  const ran = { machine: 'PE17', run: 'OCT01-26' };
  await rpc(p, 'piece_codes', { B22401: { kind: 'block', no: 'B22401', serial: 'B22401', ...ran, cell: 3, batch_no: 'P1017' }, S20140: { kind: 'seed', no: 'S20140', serial: 'S20140', harvested: true, size: 10, ...ran, cell: 4, batch_no: 'P1017' }, P1017: { kind: 'batch', no: 'P1017', serial: 'P1017', ...ran, cycle: 2 } });
  await p.evaluate((items) => sessionStorage.setItem('pearl-labels', JSON.stringify(items)), [
    { no: 'B22401', barcode: null, code: 'B3462', weight: 1.35, length: 10.1, width: 9.8, height: 1.4, ...ran }, { no: 'S20140', barcode: null, code: 'S3684', weight: 0.21, length: 10, width: 10, height: 0.5, ...ran }]);
  await p.reload(); await roll(p, 'piece-labels', 2);
  const [block, seed] = await p.locator('.label').all();
  // the same label as a packet (02-01-2027): the dark word, the run and cycle, the numbers large
  for (const l of [block, seed]) await expect(l).toContainText(/PE17.*OCT ?01.*C2/);
  await expect(block).toHaveAttribute('data-lot', 'blocks'); await expect(block).toContainText('BLOCK'); await expect(block).toContainText('B3462'); await expect(block).toContainText('1.35 ct'); await expect(block).toContainText('1.40 mm');
  await expect(seed).toHaveAttribute('data-lot', 'seeds'); await expect(seed).toContainText('SEED'); await expect(seed).toContainText('500 µm'); await expect(seed).toContainText('0.21 ct');
  await expect(block.locator('[data-qr]')).toHaveAttribute('data-qr', 'B3462'); await expect(seed.locator('[data-qr]')).toHaveAttribute('data-qr', 'S3684');
}
/** all labels of a box: a chocolate, and a packet of blocks */
async function boxRoll(p: Page) {
  const row = (sr: number, o: object) => ({ id: `mr${sr}`, sr, machine: 'PE24', lot: 'DEC01', pcs: 30, ct: 242.25, avg_h: 3.2, sd_date: null, size_group: '10x10', tag: null, source: 'app', chocolate_id: null, chocolate_no: null, barcode: null, packet_id: null, packet_no: null, in_box: true, status: 'available', blocks: [], ...o });
  const ran = { machine: 'PE24', run: `DEC01-${YY}` };
  await rpc(p, 'piece_codes', { CH_1062: { kind: 'chocolate', no: 'CH_1062', serial: 'CH_1062', ...ran, cycle: 2 }, B22401: { kind: 'block', no: 'B22401', serial: 'B22401', ...ran, cell: 1, batch_no: 'P1062' }, P1062: { kind: 'batch', no: 'P1062', serial: 'P1062', ...ran, cycle: 2 } });
  await rpc(p, 'box_manifest_list', [row(1, { kind: 'chocolate', code: 'CH · PE24-DEC01', chocolate_id: 'ch62', chocolate_no: 'CH_1062' }), row(2, { kind: 'packet', code: 'PK · PE24-DEC01 · C2', tag: 'SEED REMOVE', packet_id: 'PKT-2', packet_no: 'PKT-2', pcs: 6, ct: 8.4, blocks: [{ seq: 1, code: 'B3462', block_no: 'B22401' }] })]);
  await p.reload(); await roll(p, 'box-labels', 2);
  for (const l of await p.locator('.label').all()) await expect(l.locator('[data-run]')).toHaveText('PE24 · DEC 01 · C2');
  expect(await p.locator('.label [data-qr]').evaluateAll((q) => q.map((x) => x.getAttribute('data-qr')))).toEqual(['CH_1062', 'PKT-2']);
}
/** the Lab accepts two rough blocks back from the laser: the "What next?" card opens */
async function labReceipt(p: Page) {
  const piece = (n: number) => ({ id: `bl${n}`, no: `B${22400 + n}`, type: 'block', machine: 'PE04', run: 'DEC01-26', batch_no: 'P1002', weight: 1.5, before: 1.4, height: 1.3 });
  const h = { id: 'back1', kind: 'laser_return', ref_no: 'LJ/26-7', sent_at: new Date().toISOString(), from: 'Test Laser', to: 'Test Admin', to_id: 'p-admin', mine: true, to_me: true, what: 'Separate', pieces: [piece(3), piece(4)], count: 2, total_ct: 3, status: 'pending_receipt' };
  await rpc(p, 'my_handovers', { me: 'p-admin', people: [], pending: [h] });
  await p.reload(); await p.getByRole('button', { name: /^Accept with PIN/ }).click(); await rpc(p, 'my_handovers', { me: 'p-admin', people: [], pending: [] }); await typePin(p);
  await expect.poll(() => lastSaved('handover.confirm')).toMatchObject({ id: 'back1' });
  const card = p.getByRole('status', { name: 'What next?' }); await expect(card.getByRole('radiogroup', { name: 'Which box?' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Choose the box' })).toBeDisabled();   // no box is forced, none is ticked beforehand
  await expect(card.getByRole('button', { name: 'Mark OK / REJECT pieces' })).toBeVisible();
  return card;
}
/** a new packet of rough blocks back from the laser, first in "To put in box" */
async function returnedLot(page: Page) {
  const lot = { ...WAITING.lots[0], key: 'packet:PKT-2', kind: 'packet', id: 'PKT-2', no: 'PKT-2', batch_id: null, batch_no: null, packet_id: 'PKT-2', packet_no: 'PKT-2', hold: null, pcs: 4, to_box: 'BOX-1', blocks: null, cells: null, seeds: null };
  await page.route('**/rpc/box_waiting', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify({ ...WAITING, lots: [lot, ...WAITING.lots] }) }));
  await page.reload(); await boxCount(page, 7);
}
/** the card of a packet */
const card = (p: Page, no: string) => p.locator('[data-lot="packet"]').filter({ has: p.locator('[data-packet]', { hasText: new RegExp(`^${no}$`) }) }).first();
/** the group photo, the PIN, and what was sent to the server */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const photo = async (p: Page, n = 0) => { const at = p.locator('main input[type=file][accept^="image"]:not([capture])').nth(n); await at.setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG }); const b = p.getByRole('button', { name: 'Save photo', exact: true }); await b.click(); await expect(b).toBeHidden(); await expect(p.getByRole('button', { name: 'Remove photo' }).nth(n)).toBeVisible(); /* the photo lands a moment after the crop closes */ };
const pin = async (p: Page) => p.locator('#pin-input').fill(PIN);
const typePin = (p: Page) => typeAnyPin(p, PIN);
const lastSaved = (kind: string) => SAVED.filter((x) => x.kind === kind).at(-1)?.payload;
/** fill a column of a height table */
const col = async (p: Page, label: RegExp, v: (i: number) => string) => { const l = p.getByLabel(label); for (let i = 0; i < await l.count(); i++) await l.nth(i).fill(v(i)); };
/** the badge and the pills of the gases that are on, as every role reads them on the machine; CO2 and Ar are off */
const recipeCheck = async (within: Locator) => { const g = within.getByRole('group', { name: 'Recipe check' });
  for (const x of ['Recipe: k1', 'H2 OK 0%', 'CH4 Drift +4.2%', 'N2 Alert -16.7%']) await expect(g.getByText(x, { exact: true })).toBeVisible(); await expect(g.getByText(/Off|CO2|Ar /)).toHaveCount(0); };
/** a locked Owner: no recipe name and no CH4 / N2 / CO2 / Ar pill; H2 stays */
const lockedCheck = async (within: Locator) => { const g = within.getByRole('group', { name: 'Recipe check' }); await expect(g.getByText('H2 OK 0%', { exact: true })).toBeVisible(); await expect(g.locator(':scope > span')).toHaveCount(1); await expect(within.getByText(/Recipe: |(CH4|N2|CO2|Ar) (OK|Drift|Alert)/)).toHaveCount(0); };
/** the board tile: the recipe and alerts only */
const tileCheck = async (within: Locator, ...shown: string[]) => { const g = within.getByRole('group', { name: 'Recipe check' });
  for (const x of shown) await expect(g.getByText(x, { exact: true })).toBeVisible(); await expect(g.locator(':scope > span')).toHaveCount(shown.length); };
/** the Admin's Today with PE12 · JUN 02 · C5 (P1014) added: held pieces marked REJECT that are still recorded in Hold for Laser */
/** Today's three tabs (01-01-2027): the one the screen under test lives on */
const todayTab = (p: Page, name: string) => p.getByRole('tab', { name: new RegExp(`^${name}( \\(\\d+\\))?$`) }).click();
async function labStock(page: Page) {
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) });
  const lot = { key: 'held:p1014', kind: 'held', id: 'b1014', no: 'P1014', batch_id: 'b1014', batch_no: 'P1014', cycle_id: null, machine: 'PE12', run: 'JUN02', pcs: 2, ct: 3.1, hold: 'REJECT', at: new Date().toISOString(), box_id: 'BOX-1', packet_id: null, packet_no: null, to_box: 'BOX-1', cells: ['p14a', 'p14b'], blocks: ['p14x', 'p14y'], seeds: null };
  await page.route('**/rpc/box_waiting', (r) => r.fulfill(json({ ...WAITING, lots: [lot, ...WAITING.lots] })));
  await page.route('**/rpc/piece_codes', (r) => r.fulfill(json({ ...PACKED, P1014: { kind: 'batch', no: 'P1014', serial: 'P1014', machine: 'PE12', run: 'JUN02', cycle: 5 } })));
  await page.reload(); await todayTab(page, 'Box'); await expect(page.getByRole('region', { name: 'Lab stock today' }).locator('[data-lot]')).toHaveCount(7);
}
const SCREENS: { name: string; role: MockRole; path: string; /** a picture of the screen where it stands, not of the whole page */ here?: boolean; /** the Owner's Authenticator when the screen opens (default: unlocked) */ lock?: Partial<typeof LOCK>; /** tagged @dark-mode */ dm?: boolean; act?: (page: Page) => Promise<void> }[] = [
  // Today in three tabs, the header's one menu, the dock and the one stock search (01-01-2027)
  ...([['admin', ['Approve', 'Box', 'Plant']], ['supervisor', ['Approvals', 'Machines', 'Shift']], ['laser', ['Receive', 'Active', 'Summary']], ['polish', ['Receive', 'Active', 'Summary']], ['owner', ['Alerts', 'Actions', 'Plant']]] as const)
    .map(([role, tabs]) => ({ name: `today-tabs-${role}`, role, path: '/', act: async (p: Page) => { for (const t of tabs) await expect(p.getByRole('tab', { name: new RegExp(`^${t}( \\(\\d+\\))?$`) })).toBeVisible();
      await expect(p.getByRole('tablist')).toHaveCount(1); const bar = p.getByRole('banner'); const find = bar.getByRole('button', { name: 'Search', exact: true }), scan = bar.getByRole('link', { name: 'Scan', exact: true });
      // the Laser and Polish logins have no stock, so no search and scan, as before
      if (role === 'laser' || role === 'polish') await expect(find).toHaveCount(0); else { await expect(find).toBeVisible(); await expect(scan).toBeVisible(); } await todayTab(p, tabs[1]); } })),
  // one 3-tab bar on Home: the desk switch is a pill beside the date (owner 02-01-2027)
  { name: 'today-desk-switch', role: 'owner', path: '/', here: true, act: async (p) => { const desk = p.getByRole('combobox', { name: 'Desk' }); await expect(desk).toHaveValue('owner'); await desk.selectOption('admin'); await expect(p.getByRole('tab', { name: /^Approve/ })).toBeVisible(); await expect(p.getByRole('tablist')).toHaveCount(1); await desk.selectOption('owner');
    const dock = p.locator('nav[aria-label="Main"]').first(); if (await dock.isVisible()) { await expect(dock.getByRole('link', { name: 'More', exact: true })).toBeVisible(); await expect(dock.locator('[data-dock]')).toHaveCount(1); expect((await dock.locator('[data-dock]').boundingBox())!.height).toBeLessThanOrEqual(62); } } },
  { name: 'header-menu', role: 'supervisor', path: '/', here: true, act: async (p) => { await p.getByRole('button', { name: /· Account$/ }).click(); const d = p.getByRole('dialog', { name: 'Sign out' });
    await expect(d.getByRole('button', { name: /^(Dark|Light) mode$/ })).toBeVisible(); await expect(d.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible(); await expect(d.getByRole('button', { name: 'Search', exact: true })).toHaveCount(0); await expect(d.getByRole('link', { name: 'Scan', exact: true })).toHaveCount(0); } },
  // one search above the tabs, every form at once, a count each, nothing for an empty form; clearing brings the tabs back (owner 02-01-2027)
  { name: 'stock-search-all', role: 'supervisor', path: '/stock', act: async (p) => { const box = p.getByRole('searchbox', { name: 'Search', exact: true }); expect((await box.boundingBox())!.y).toBeLessThan((await p.getByRole('tab', { name: /^Packets/ }).boundingBox())!.y);
    await box.fill('30'); const found = p.getByRole('region', { name: 'Search results' }); await expect(p.getByRole('tab', { name: 'All', exact: true })).toHaveAttribute('aria-selected', 'true'); await expect(p.getByRole('tab', { name: /^Packets [1-9]/ })).toBeVisible(); await expect(found.getByRole('heading', { name: /^Packets · [1-9]/ })).toBeVisible(); await expect(found.getByRole('heading', { name: / · 0$/ })).toHaveCount(0);
    await box.fill('S2'); await expect(found.getByRole('heading', { name: /^Seeds · [1-9]/ })).toBeVisible();
    await box.fill('zzzz'); await expect(found.getByText(/Nothing found for/)).toBeVisible(); await expect(found.getByRole('heading')).toHaveCount(0);
    await box.fill(''); await expect(p.getByRole('tab', { name: /^Packets/ })).toBeVisible(); await box.fill('30'); await expect(found.getByRole('heading').first()).toBeVisible(); } },
  // 02-01-2027: one search, the form chips and the Filters sheet
  { name: 'stock-chips-search', role: 'supervisor', path: '/stock', act: async (p) => { await p.getByRole('searchbox', { name: 'Search', exact: true }).fill('30'); await p.getByRole('tab', { name: /^Blocks [1-9]/ }).click(); await expect(p.getByRole('tab', { name: /^Blocks/ })).toHaveAttribute('aria-selected', 'true'); await expect(p.getByRole('region', { name: 'Search results' })).toBeHidden(); await text(p, / found/); await expect(p.getByRole('button', { name: /^Filters/ })).toBeVisible(); } },
  { name: 'stock-all', role: 'supervisor', path: '/stock', act: async (p) => { await p.getByRole('tab', { name: 'All', exact: true }).click(); const all = p.getByRole('region', { name: 'Search results' }); for (const h of [/^Packets · [1-9]/, /^Blocks · [1-9]/]) await expect(all.getByRole('heading', { name: h })).toBeVisible(); await expect(all.getByText(/Searching every form|Nothing found/)).toHaveCount(0); } },
  { name: 'stock-filters', role: 'supervisor', path: '/stock', act: async (p) => { await p.getByRole('tab', { name: /^Blocks/ }).click(); await p.getByRole('button', { name: /^Filters/ }).click(); const d = p.getByRole('dialog', { name: 'Filters' });
    await expect(d.getByLabel('Box').locator('option')).toContainText(['All boxes', 'BOX-1', 'No box']); await expect(d.getByLabel('Machine').locator('option')).toHaveCount(31); for (const n of ['Idle over 60 days', 'No weight', 'Newest', 'Weight', 'Height', 'Run']) await expect(d.getByRole('button', { name: n, exact: true }).first()).toBeVisible();
    await d.getByRole('button', { name: 'No weight' }).click(); await d.getByRole('group', { name: 'Sort' }).getByRole('button', { name: 'Height' }).click(); await d.getByRole('button', { name: /^Show \d+ results?$/ }).click(); await expect(d).toHaveCount(0);
    await expect(p.getByRole('button', { name: 'Filters (2)' })).toBeVisible(); await p.getByRole('button', { name: 'Remove filter No weight' }).click(); await expect(p.getByRole('button', { name: 'Filters (1)' })).toBeVisible(); } },
  // gas refill (0182): a row added by mistake is removed; C/Amount starts at the usual one and can be changed; the totals follow
  { name: 'cylinder-send', role: 'admin', path: '/cylinders?send', act: async (p) => { await p.getByLabel('Cylinder 1').selectOption('ct-ch4'); await expect(p.getByLabel('C/Amount 1')).toHaveValue('15000'); await p.getByLabel('Quantity 1').fill('2');
    await p.getByRole('button', { name: '+ Another cylinder type' }).click(); await p.getByLabel('Cylinder 2').selectOption('ct-o2'); await expect(p.getByLabel('C/Amount 2')).toHaveValue('');
    await p.getByRole('button', { name: '+ Another cylinder type' }).click(); await p.getByRole('button', { name: 'Remove row 3' }).click(); await expect(p.getByRole('group', { name: /^Row / })).toHaveCount(2);
    await p.getByLabel('C/Amount 2').fill('1200'); await text(p, '₹31,200'); await expect(p.getByLabel('Refilled by')).toHaveValue('pt-gas'); } },
  { name: 'cylinder-saved', role: 'admin', path: '/cylinders?send', here: true, act: async (p) => { await p.getByLabel('Cylinder 1').selectOption('ct-ch4'); await p.getByLabel('Quantity 1').fill('15000'); await p.getByRole('button', { name: /sign with PIN/ }).click(); await text(p, /amount goes in C\/Amount/);
    await p.getByLabel('Quantity 1').fill('2'); await p.getByRole('button', { name: /sign with PIN/ }).click(); await pin(p); await text(p, 'Sent for refilling'); expect(lastSaved('cylinder.issue')).toMatchObject({ party_id: 'pt-gas', lines: [{ cylinder_type_id: 'ct-ch4', qty: 2, unit_amount: 15000 }] }); } },
  { name: 'challan-refill', role: 'supervisor', path: '/challan?type=cylinder&ids=cy2', act: async (p) => { await text(p, '27122026-2'); await text(p, /Purpose: Gas Refill/); await text(p, 'BHURUKA GASES LIMITED KARNATAKA'); await text(p, 'Methane Cylinder Empty'); await text(p, /45,000/); expect(await printed(p, 'challan-refill'), 'one A4 page').toBe(1); } },
  { name: 'challan-repair', role: 'supervisor', path: '/challan?type=repair&ids=rp1', act: async (p) => { await text(p, '147'); await text(p, /Purpose: Repair/); await text(p, /45,900/); expect(await printed(p, 'challan-repair'), 'one A4 page').toBe(1); } },
  { name: 'admin-parties', role: 'admin', path: '/admin?tab=parties', act: async (p) => { await p.getByRole('button', { name: /BHORUKA/ }).click(); await expect(p.getByLabel(/BHORUKA.*type/)).toHaveValue('gas'); await expect(p.getByLabel(/BHORUKA.*second line/)).toHaveValue('BHURUKA GASES LIMITED KARNATAKA'); } },
  { name: 'boxes', role: 'supervisor', path: '/boxes', act: async (p) => { await text(p, '5 chocolates + 2 packets'); await text(p, /3 packets · 22 blocks \+ 2 seeds/); await none(p, /0 chocolates/); await text(p, /Packets in no box/); } },
  { name: 'box-1', role: 'supervisor', path: '/boxes', act: async (p) => { await p.getByRole('link', { name: /^Hold for Laser/ }).click(); await text(p, 'PKT-2'); await expect(p.getByRole('searchbox').first()).toBeVisible(); } },
  { name: 'box-3', role: 'supervisor', path: '/boxes', act: async (p) => { await p.getByRole('link', { name: /^Rejection Box/ }).click(); await text(p, 'PKT-21'); await none(p, /Put chocolates in this box/); } },
  { name: 'packet', role: 'supervisor', path: '/boxes', act: async (p) => { await p.getByRole('link', { name: /^Rejection Box/ }).click(); await p.getByText('PKT-21').first().click(); await text(p, 'Take out'); } },
  // "To put in box" and seeds like blocks (0177)
  { name: 'box-waiting', role: 'admin', path: '/boxes', act: async (p) => { const w = p.locator('[data-box-waiting]'); await boxCount(p, 6); await expect(w.locator('li[data-lot]')).toHaveCount(6); await text(p, 'Make packet + label'); await text(p, 'Mark OK / REJECT');
    await w.getByRole('button', { name: 'Select all' }).click(); await text(p, /No one box may hold all of these/); await w.getByRole('button', { name: 'Clear' }).click();   // 0190
    for (const n of [0, 1]) await w.getByRole('checkbox').nth(n).check(); await expect(w.getByRole('radio')).toHaveCount(2); await w.getByRole('radio', { name: /Laser Box/ }).click(); await text(p, /Laser Box · Admin PIN/); } },
  { name: 'box-waiting-owner', role: 'owner', path: '/', act: async (p) => { await p.getByRole('combobox', { name: 'Desk' }).selectOption('lab'); await boxCount(p, 6); await expect(p.locator('[data-box-waiting] input')).toHaveCount(0); await none(p, /Admin PIN/); } },
  // Lab Stock Today (30-12-2026): the Admin's cockpit. Every row leads with its run name and cycle; lots are placed many at a time, each in its box
  { name: 'lab-stock', role: 'admin', path: '/', act: async (p) => { await labStock(p); const lab = p.getByRole('region', { name: 'Lab stock today' });
    for (const g of ['Laser and polish approvals', 'In no box', 'Ready to load']) await lab.getByRole('button', { name: new RegExp(`^.?${g}`) }).click();
    await expect(lab.locator('[data-lot]')).toHaveCount(7); await expect(p.locator('[data-box-waiting]')).toHaveCount(0);
    for (const g of ['Hold handovers to verify', 'Laser and polish approvals', 'In no box', 'Ready to load']) await expect(lab.getByRole('list', { name: g }).locator('li').first()).toBeVisible();
    await expect(lab.getByRole('list', { name: 'Hold handovers to verify' })).toContainText('PE27 · DEC 04 · C3');
    // never only an internal number as a row's name
    for (const n of await lab.locator('[data-run]').allInnerTexts()) expect(n).not.toMatch(/^(P\d+|PKT-|CH_|[BS]\d|PJ\/|LJ\/)/); } },
  // PE12 · JUN 02 · C5 (P1014): rejected pieces still recorded in Hold for Laser showed "REJECT" and the blue "Hold for Laser" badge together
  { name: 'lab-stock-reject', role: 'admin', path: '/', act: async (p) => { await labStock(p); const row = p.locator('[data-lot="held"]').filter({ hasText: 'P1014' });
    await expect(row.locator('[data-run]')).toHaveText('PE12 · JUN 02 · C5'); await expect(row.getByText('REJECT', { exact: true })).toBeVisible();
    await expect(row.locator('[data-to-box]')).toHaveCount(0); await expect(row.locator('[data-now-in]')).toHaveText('now in Hold for Laser');
    // two loose pieces, recorded in BOX-1 but in no packet: no tick, packet and label first
    await expect(row.getByRole('checkbox')).toHaveCount(0); await expect(row.getByRole('button', { name: 'Make packet + label' })).toBeVisible(); } },
  { name: 'lab-stock-packet', role: 'admin', path: '/', here: true, act: async (p) => { await labStock(p); await p.locator('[data-lot="held"]').filter({ hasText: 'P1014' }).getByRole('button', { name: 'Make packet + label' }).click(); await typePin(p);
    await expect(p).toHaveURL(/\/packet\?id=.+&print=label/); await expect.poll(() => lastSaved('box.create')?.block_ids).toEqual(['p14x', 'p14y']); expect(lastSaved('box.confirm')).toBeFalsy(); } },
  { name: 'lab-stock-bulk', role: 'admin', path: '/', here: true, act: async (p) => { await labStock(p); const lab = p.getByRole('region', { name: 'Lab stock today' });
    await expect(lab.getByRole('checkbox', { name: /P10(08|14)$/ })).toHaveCount(1);   // the separate pieces of P1008: no held lot has a tick
    await lab.getByRole('checkbox', { name: /CH_1062$/ }).check(); await lab.getByRole('checkbox', { name: /CH_1101$/ }).check(); await lab.getByRole('checkbox', { name: /PKT-22$/ }).check();
    const bar = p.getByRole('region', { name: 'Put the ticked lots in their boxes' }); await expect(bar).toContainText('3 ticked'); await expect(bar).toBeInViewport(); if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/lab-stock-bar-${p.viewportSize()!.width}-${await p.evaluate(() => localStorage.getItem('pearl-theme'))}.png` });
    await bar.getByRole('button', { name: 'Put 3 in their boxes · Admin PIN' }).click(); await typePin(p);
    await expect.poll(() => (lastSaved('box.confirm')?.lots as { key: string; box_id: string }[] | undefined)?.map((l) => `${l.key}>${l.box_id}`).sort()).toEqual(['chocolate:ch101>BOX-1', 'chocolate:ch62>BOX-1', 'packet:PKT-22>BOX-3']); } },
  // Find CH_1125 (Deenanath, 01-01-2027): the badges counted every row, and a tap on a header did nothing while searching
  { name: 'lab-stock-find', role: 'admin', path: '/', here: true, act: async (p) => { await labStock(p);
    const choc = { key: 'chocolate:ch1125', kind: 'chocolate', id: 'ch1125', no: 'CH_1125', batch_id: 'b1125', batch_no: 'P1125', cycle_id: null, machine: 'PE24', run: 'DEC01', pcs: 12, ct: 5.4, hold: null, at: new Date().toISOString(), box_id: null, packet_id: null, packet_no: null, to_box: 'BOX-1', cells: null, blocks: null, seeds: null };
    await p.route('**/rpc/box_waiting', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify({ ...WAITING, lots: [choc, ...WAITING.lots] }) }));
    await p.reload(); const lab = p.getByRole('region', { name: 'Lab stock today' }); await expect(lab.locator('[data-lot]')).toHaveCount(7);
    const box = lab.locator('[data-group="box"]'), head = box.getByRole('button', { name: /^.?To put in a Vault box/ }), find = lab.getByRole('searchbox', { name: 'Find on this screen' });
    for (const q of ['1125', 'CH_1125']) { await find.fill(q); await expect(head).toContainText('1 of 7'); await expect(head).toHaveAttribute('aria-expanded', 'true'); await expect(box.locator('[data-lot]')).toHaveCount(1); }
    // a group with no match is not a button, and says so
    for (const g of ['hold', 'approve', 'nobox', 'ready']) { await expect(lab.locator(`[data-group="${g}"]`)).toContainText('No matches'); await expect(lab.locator(`[data-group="${g}"]`).getByRole('button')).toHaveCount(0); }
    await head.click(); await expect(box.locator('[data-lot]')).toHaveCount(0); await head.click(); await expect(box.locator('[data-lot]')).toHaveCount(1);
    await find.fill('zzz'); await expect(lab.getByRole('status').filter({ hasText: 'No matches for zzz' })).toBeVisible(); await expect(head).toHaveCount(0);
    // cleared: the counts come back and a header folds and opens as before
    await find.fill(''); await expect(head).toContainText('7'); await expect(box.locator('[data-lot]')).toHaveCount(7); await head.click(); await expect(box.locator('[data-lot]')).toHaveCount(0); await head.click(); await expect(box.locator('[data-lot]')).toHaveCount(7);
    await find.fill('CH_1125'); await expect(box.locator('[data-lot]')).toHaveCount(1); } },
  // nobody else: not the floor, not the stations, not the Owner (who only looks)
  ...(['operator', 'supervisor', 'laser', 'polish', 'owner'] as const).map((role) => ({ name: `lab-stock-hidden-${role}`, role, path: '/', act: async (p: Page) => { await expect(p.getByRole('heading', { name: /^Good / })).toBeVisible(); await p.waitForTimeout(600);
    await expect(p.getByRole('region', { name: 'Lab stock today' })).toHaveCount(0);
    if (role === 'owner') { await p.getByRole('combobox', { name: 'Desk' }).selectOption('admin'); await p.waitForTimeout(400); await expect(p.getByRole('region', { name: 'Lab stock today' })).toHaveCount(0); } } })),
  { name: 'box-waiting-more', role: 'admin', path: '/boxes', act: async (p) => { await p.locator('[data-box-waiting]').getByRole('button', { name: /^More for / }).first().click(); await expect(p.getByRole('dialog').getByRole('link', { name: 'Heat treatment' })).toBeVisible(); await expect(p.locator('[data-box-waiting] ul a', { hasText: 'Heat treatment' })).toHaveCount(0); } },
  // live telemetry (0187): the card on the machine that sends, nothing on the others; the reading form filled from it, Power in W
  { name: 'telemetry-card', role: 'admin', path: '/machine?code=PE01', act: async (p) => { const c = p.getByRole('region', { name: 'Live telemetry' }); await expect(c.getByText(/^Live · /)).toBeVisible(); await expect(c.getByText('5850')).toBeVisible(); await expect(c.getByText('RP 108 W')).toBeVisible();
    await expect(c.getByRole('alert').getByText(/MW Head Water Temp High/)).toBeVisible(); await expect(c.getByText(/Top recurring/)).toHaveCount(0);
    // an Admin who is not the Owner: the detected recipe and each gas's %, never a restricted number or the batch's recipe (0198)
    await recipeCheck(c); await expect(p.getByLabel('Gases and recipe')).toHaveCount(0); await expect(c.getByText(/sccm/)).toHaveCount(1); await expect(c.getByText(/^set /)).toHaveCount(0); await expect(c.getByText('Batch recipe')).toHaveCount(0);
    // health is open already (a cooling alarm is firing)
    await expect(c.getByText('Chamber water')).toBeVisible(); await expect(c.getByRole('listitem', { name: 'V1 open' })).toBeVisible(); await expect(c.getByRole('listitem', { name: 'V2 closed' })).toBeVisible(); } },
  { name: 'telemetry-history', role: 'admin', path: '/machine?code=PE01', act: async (p) => { await p.getByRole('button', { name: /Alarm history/ }).click(); await text(p, /Top recurring \(7d\): MW Head Water Temp High ×4/); await text(p, /machine idle/); } },
  { name: 'telemetry-desk', role: 'admin', path: '/', act: async (p) => { await todayTab(p, 'Plant'); await text(p, 'Cooling · MW Head Water Temp High'); await text(p, 'Active 18 min · 4x in 45 min'); await p.getByRole('button', { name: /Acknowledge PE01/ }).click(); } },
  { name: 'telemetry-owner', role: 'owner', path: '/machine?code=PE01', act: async (p) => { const g = p.getByLabel('Gases and recipe'); for (const x of ['CH4', 'N2', 'CO2', 'Ar']) await expect(g.getByText(x, { exact: true })).toBeVisible(); await expect(g.getByText('set 24')).toBeVisible(); await recipeCheck(p.getByRole('region', { name: 'Live telemetry' })); } },
  // the recipe the reactor PC matched and each gas's % (0198): every role, on the machine and on the board
  { name: 'recipe-operator', role: 'operator', path: '/machine?code=PE01', act: async (p) => { await recipeCheck(p.getByRole('region', { name: 'Live telemetry' })); await expect(p.getByLabel('Gases and recipe')).toHaveCount(0); } },
  { name: 'recipe-board', role: 'supervisor', path: '/machines', act: async (p) => { const t = p.getByRole('link', { name: /^PE01,.*recipe k1.*N2 Alert -16\.7%/ }); await tileCheck(t, 'Recipe: k1', 'N2 Alert -16.7%'); await none(p, /sccm|CH4|H2 OK|CO2|Ar Off/); } },
  // the Owner's 6 h Authenticator unlock (0193): locked = no gas and no recipe anywhere, one button; a code opens it
  { name: 'recipes-locked', role: 'owner', path: '/machine?code=PE01', lock: { unlocked: false }, act: async (p) => { await text(p, 'Recipes locked'); await expect(p.getByRole('region', { name: 'Live telemetry' })).toBeVisible(); await expect(p.getByLabel('Gases and recipe')).toHaveCount(0); await lockedCheck(p.getByRole('region', { name: 'Live telemetry' })); for (const x of ['CH4', 'N2', 'Ar', 'R3']) await none(p, new RegExp(`^${x}$`)); await expect(p.getByRole('button', { name: 'Unlock recipes (valid for 6 hours)' })).toBeVisible(); } },
  { name: 'recipes-locked-board', role: 'owner', path: '/machines', lock: { unlocked: false }, act: async (p) => { const t = p.getByRole('link', { name: /^PE01,/ }); await expect(t).toBeVisible(); await expect(t).not.toHaveAccessibleName(/recipe|CH4|N2|CO2/); await expect(t.getByRole('group', { name: 'Recipe check' })).toHaveCount(0); await none(p, /Recipe: |(CH4|N2|CO2|Ar) (OK|Drift|Alert)/); } },
  { name: 'recipes-unlock', role: 'owner', path: '/machine?code=PE01', lock: { unlocked: false }, act: async (p) => { await p.getByRole('button', { name: 'Unlock recipes (valid for 6 hours)' }).click(); const d = p.getByRole('dialog', { name: 'Unlock recipes' }), code = d.getByLabel('6-digit code');
    await expect(code).toHaveAttribute('autocomplete', 'one-time-code'); await expect(code).toHaveAttribute('inputmode', 'numeric'); await code.fill('000000'); await expect(d.getByRole('alert')).toHaveText('That code is not right. 4 tries left.'); await code.fill(CODE); await expect(d).toHaveCount(0);
    await text(p, /Recipes unlocked · Valid for 6 hours \((6h 0m|5h 59m) left\)/); await expect(p.getByLabel('Gases and recipe')).toBeVisible(); await p.getByRole('button', { name: 'Lock now' }).click(); await text(p, 'Recipes locked'); await expect(p.getByLabel('Gases and recipe')).toHaveCount(0); } },
  { name: 'recipes-setup', role: 'owner', path: '/machine?code=PE01', here: true, lock: { enrolled: false, unlocked: false }, act: async (p) => { await p.getByRole('button', { name: 'Set up Authenticator' }).click(); const d = p.getByRole('dialog', { name: 'Set up Authenticator' });
    await expect(d.getByRole('img', { name: 'QR code to set up the Authenticator' })).toBeVisible(); await expect(d.getByLabel('Setup key')).toHaveText('JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP'); await expect(d.getByRole('button', { name: 'Copy setup key' })).toBeVisible(); await expect(d.getByText('Verification stays valid for 6 hours.', { exact: false })).toBeVisible(); await expect(d.getByRole('button', { name: 'Turn on' })).toBeDisabled(); } },
  { name: 'recipes-run-data', role: 'owner', path: '/machine?code=PE09&do=running', lock: { unlocked: false }, act: async (p) => { await text(p, 'H2'); await text(p, 'Recipes locked'); for (const x of ['CH4', 'N2', 'Ar', 'Recipe', 'R3']) await none(p, new RegExp(`^${x}$`)); } },
  { name: 'recipes-run-feed', role: 'owner', path: '/machine?code=PE09', here: true, lock: { unlocked: false }, act: async (p) => { await text(p, 'Recipes locked'); await expect(p.getByRole('tabpanel', { name: 'Run Feed' })).toBeVisible(); await none(p, /CH4|recipe R\d/); await p.getByRole('tab', { name: /^Parameters/ }).click(); await none(p, /^(CH4|N2|Ar)$/); } },
  { name: 'recipes-more', role: 'owner', path: '/more', lock: { unlocked: false }, act: async (p) => { await text(p, 'Security'); await p.getByRole('button', { name: /Unlock recipes/ }).click(); const d = p.getByRole('dialog', { name: 'Unlock recipes' }); await d.getByLabel('6-digit code').fill(CODE); await expect(d).toHaveCount(0); await text(p, /Recipes unlocked · Valid for 6 hours/); } },
  { name: 'telemetry-none', role: 'admin', path: '/machine?code=PE02', act: async (p) => { await expect(p.getByRole('heading', { name: 'PE02' })).toBeVisible(); await none(p, 'Live from the machine'); } },
  { name: 'telemetry-reading', role: 'operator', path: '/machine?code=PE01&do=reading', act: async (p) => { const card = p.getByRole('region', { name: 'Live parameters' }); for (const x of ['973', '5850', '108', '90', '61.12', '500']) await expect(card.getByText(x, { exact: false }).first()).toBeVisible();
    await expect(p.getByLabel(/^Temp/)).toHaveCount(0); await text(p, 'What do you see?'); } },
  // "Enter manually" opens the usual boxes, already holding the live values; Power is in W
  { name: 'telemetry-manual', role: 'operator', path: '/machine?code=PE01&do=reading', act: async (p) => { await p.getByRole('button', { name: 'Enter manually' }).click(); await expect(p.getByLabel(/^Power/).first()).toHaveValue('5850'); await expect(p.getByLabel(/^Temp/).first()).toHaveValue('973'); await expect(p.getByRole('button', { name: 'Use live values again' })).toBeVisible(); } },
  // no collector on the machine: the form as it has always been
  { name: 'telemetry-off-reading', role: 'operator', path: '/machine?code=PE02&do=reading', act: async (p) => { await expect(p.getByLabel(/^Temp/).first()).toBeVisible(); await none(p, /From the live machine|Enter manually/); } },
  // recipe and its gases (CH4, N2, Ar) are the Owner's only, on the running data too (28-12-2026)
  { name: 'telemetry-run-data', role: 'admin', path: '/machine?code=PE09&do=running', act: async (p) => { await text(p, 'H2'); for (const x of ['CH4', 'N2', 'O2', 'Ar', 'Recipe', 'R3']) await none(p, new RegExp(`^${x}$`)); } },
  // already done at laser (0181): where the pieces go is said before the PIN; the green tick shows the new number
  { name: 'backlog-confirm', role: 'admin', path: '/backlog', act: async (p) => { await p.getByRole('list', { name: 'Backlog chocolates' }).getByRole('button').click(); await p.getByRole('radio', { name: /Separated into blocks/ }).check(); await p.getByRole('button', { name: 'Check before saving' }).click();
    await text(p, 'The pieces STAY WITH THE BATCH'); await text(p, 'Already moved on: not changed (1)'); await text(p, 'This cannot be undone.'); } },
  { name: 'backlog-saved', role: 'admin', path: '/backlog', here: true, act: async (p) => { await p.getByRole('list', { name: 'Backlog chocolates' }).getByRole('button').click(); await p.getByRole('radio', { name: /Separated into blocks/ }).check(); await p.getByRole('button', { name: 'Check before saving' }).click();
    await p.getByRole('button', { name: 'Save · Admin PIN' }).click(); await pin(p); await text(p, 'Recorded as done at laser'); await text(p, 'New block'); expect(lastSaved('backlog.laser')).toMatchObject({ chocolate_id: 'old-choc', outcome: 'separated', destination: 'batch' }); } },
  { name: 'box-waiting-pin', role: 'supervisor', path: '/boxes', act: async (p) => { await p.locator('[data-box-waiting] input').first().check(); await p.locator('[data-box-waiting]').getByRole('radio', { name: /Laser Box/ }).click(); await p.getByRole('button', { name: /Laser Box · Admin PIN$/ }).click(); await text(p, 'Test Admin'); await none(p, 'Test Owner'); } },
  // PR 191's screens (31-12-2026): block and seed labels, start labels, box labels and the Lab's "What next?" after the laser
  { name: 'piece-labels', role: 'supervisor', path: '/labels', dm: true, act: pieceLabels },
  { name: 'start-label', role: 'supervisor', path: '/labels/start?code=PE23', dm: true, act: async (p) => { await roll(p, 'start-label', 1); const l = p.locator('.label'); await expect(l).toContainText(/Run\s*[A-Z]{3}-\d{2}/); await expect(l).toContainText('Cycle 3'); await expect(l.locator('[data-qr]')).toHaveAttribute('data-qr', /^PE23 P\d+$/); } },
  { name: 'start-labels-all', role: 'supervisor', path: '/labels/start?code=all', dm: true, act: async (p) => { await expect(p.getByRole('heading', { name: /^Start labels · \d+ running machines$/ })).toBeVisible(); const n = await p.locator('.label').count(); expect(n).toBeGreaterThan(1); await roll(p, 'start-labels-all', n); } },
  { name: 'box-labels', role: 'supervisor', path: '/boxlabels?box=BOX-1&no=BOX-1', dm: true, act: boxRoll },
  { name: 'what-next-no-box', role: 'admin', path: '/receive', here: true, dm: true, act: async (p) => { const c = await labReceipt(p); await c.getByRole('radio', { name: /^Keep in Lab · no box/ }).click(); await c.getByRole('button', { name: 'Keep out · Admin PIN' }).click(); await typePin(p);
    await expect.poll(() => lastSaved('box.place')).toMatchObject({ box_id: null, lots: [{ type: 'handover', id: 'back1' }] }); await expect(c.getByText('Kept out to issue or batch now')).toBeVisible(); } },
  { name: 'what-next-box', role: 'admin', path: '/receive', here: true, dm: true, act: async (p) => { const c = await labReceipt(p); await c.getByRole('radio', { name: /Laser Box/ }).click(); await c.getByRole('button', { name: /^In Laser Box.* · Admin PIN$/ }).click(); await typePin(p);
    await expect.poll(() => lastSaved('box.place')).toMatchObject({ box_id: 'BOX-2', lots: [{ type: 'handover', id: 'back1' }] }); } },
  { name: 'what-next-grade', role: 'admin', path: '/receive', here: true, dm: true, act: async (p) => { const c = await labReceipt(p); await c.getByRole('button', { name: 'Mark OK / REJECT pieces' }).click(); const d = p.getByRole('dialog', { name: 'Mark OK / REJECT' }); await expect(d.locator('[data-grade]')).toHaveCount(2);
    await d.getByRole('button', { name: /^REJECT / }).first().click(); await d.getByRole('button', { name: 'Mark 1 · PIN' }).click(); await typePin(p); await expect.poll(() => lastSaved('batch.pieces')).toMatchObject({ op: 'hold', reason: 'REJECT' }); } },
  // Laser → Lab (31-12-2026): no box is forced; the lot may stay in the Lab, or its pieces be marked OK / REJECT first
  { name: 'receipt-no-box', role: 'admin', path: '/boxes', act: async (p) => { await returnedLot(p); const w = p.locator('[data-box-waiting]'); await w.getByRole('checkbox').first().check();
    await w.getByRole('button', { name: 'Keep in Lab · no box · Admin PIN' }).click(); await typePin(p); await expect.poll(() => lastSaved('box.place')).toMatchObject({ box_id: null, lots: [{ type: 'packet', id: 'PKT-2' }] }); } },
  { name: 'receipt-grade', role: 'admin', path: '/boxes', here: true, act: async (p) => { await returnedLot(p); await p.locator('[data-box-waiting]').getByRole('button', { name: /^More for / }).first().click();
    await p.getByRole('button', { name: 'Mark OK / REJECT pieces' }).click(); const d = p.getByRole('dialog', { name: 'Mark OK / REJECT' }); await d.locator('[data-grade]').first().getByRole('button', { name: /^REJECT / }).click();
    await d.getByRole('button', { name: 'Mark 1 · PIN' }).click(); await typePin(p); await expect.poll(() => lastSaved('batch.pieces')).toMatchObject({ op: 'hold', reason: 'REJECT' }); } },
  // the Final Blocks label says the run and cycle of its blocks, and still fits
  { name: 'final-label-run', role: 'owner', path: '/final-blocks?id=fp1&label=1', act: async (p) => { const items = [1, 2].map((n) => ({ block_id: `fb${n}`, block_no: `B2400${n}`, code: null, status: 'available', weight: '7.0000', now_weight: '7.0000', length: 10, width: 10, height: 4, color: null, batch_id: 'bf', batch_no: null, machine: 'PE17', run: 'OCT01-26', cell_no: n, flag: null }));
    await p.route('**/rpc/owner_packet_get', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify({ id: 'fp1', packet_no: 'FB-1', title: 'Final blocks', status: 'open', buyer: null, pcs: 2, carats: '14.000', batches: 1, created_at: new Date().toISOString(), closed_at: null, sold_at: null, note: null, items, history: [] }) }));
    await p.reload(); const l = p.locator('.label'); await expect(l.locator('[data-run]')).toContainText('PE17 · OCT 01');
    expect(await l.evaluate((x) => { const r = x.getBoundingClientRect(), mm = r.width / 62; return [...x.querySelectorAll('div')].filter((d) => d.textContent && !d.children.length).filter((d) => { const b = d.getBoundingClientRect(); return b.bottom > r.bottom - 1.8 * mm || b.top < r.top + 1.8 * mm; }).map((d) => d.textContent); })).toEqual([]);
    expect(await printed(p, 'final-label-run'), 'one label').toBe(1); } },
  // LJ/0073: a job of 17 loose seeds says how many, and the ct it went out with
  { name: 'laser-seed-job-card', role: 'laser', path: '/laser', act: async (p) => { const seeds = Array.from({ length: 17 }, (_, i) => ({ id: `ls${i}`, piece_type: 'seed', piece_id: `s73-${i}`, piece_no: `S${20545 + i}`, code: null, status: 'pending', weight: null, length: 10, width: 10, height: null, has_seed: false, seed: null, batch_no: null, cells: null, machine: 'PE04', run: 'MAY01-26' }));
    const job = { ...LASER.pending[0], id: 'lj73', job_no: 'LJ/0073', processes: ['Seed Remove'], input_weight: 81.13, inputs: seeds };
    await p.route('**/rpc/laser_snapshot', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify({ ...LASER, pending: [job], accepted: {} }) }));
    await p.reload(); const c = p.locator('[data-lot]').filter({ hasText: 'LJ/0073' }).first(); await expect(c).toContainText('17'); await expect(c).toContainText(/81\.13/); } },
  { name: 'packet-label-box', role: 'supervisor', path: '/packet?no=PKT-22&print=label', act: async (p) => { await text(p, 'Put in box'); await text(p, 'Choose the box'); } },
  { name: 'cycle-label-box', role: 'supervisor', path: '/labels/packet?cycle=cy62', act: async (p) => text(p, 'Choose the box') },
  { name: 'box-1-not-in', role: 'supervisor', path: '/boxes?box=BOX-1', act: async (p) => text(p, 'Not in the box yet') },
  { name: 'seed-put-in', role: 'supervisor', path: '/packet?no=PKT-21', act: async (p) => { await expect(p.locator('[data-piece="S20117"]').getByRole('button', { name: 'Take out' })).toBeVisible(); await p.getByLabel('Scan or type block or seed').fill('S20140'); await p.getByRole('button', { name: 'Add', exact: true }).click(); await text(p, /Put 1 seed in/); } },
  { name: 'seed-box-4', role: 'supervisor', path: '/boxes?box=BOX-4', act: async (p) => { await p.getByLabel('Scan or type block or seed').fill('S20140'); await p.getByRole('button', { name: 'Add', exact: true }).click(); await text(p, 'Put 1 seed in OK Box'); } },
  { name: 'laser', role: 'supervisor', path: '/laser', act: async (p) => { await text(p, 'At the laser'); await text(p, 'Waiting to accept'); await text(p, 'Accepted · Test Laser'); await text(p, 'SR 500 µm'); await none(p, /Accepted by/); const c = p.locator('[data-lot]').filter({ hasText: 'Accepted · Test Laser' }).filter({ hasNotText: 'Night' }).first(); expect((await c.innerText()).match(/Test Laser/g)).toHaveLength(1); await text(p, 'Accepted · Test Laser Night'); } },
  { name: 'batch-at-laser', role: 'supervisor', path: '/batch?id=b10', act: async (p) => { const c = p.getByLabel('Open laser job'); for (const x of ['LJ/0123', 'Accepted · Test Laser', 'L03 Gravitas', 'Separate', '500 µm (0.50 mm)', '0.70 mm · 700 µm', 'by Test Incharge']) await expect(c.getByText(x).first()).toBeVisible(); await expect(c.getByRole('link', { name: 'Open LJ/0123 →' })).toHaveAttribute('href', '/laser?job=lj1'); expect(await p.locator('a[href="/laser"]').filter({ hasText: 'Open the laser job' }).count()).toBe(0); } },
  // weighed together (0178): the total everywhere, never 0.00; from the packet straight to Issue to polish, every piece picked
  { name: 'packet-together', role: 'supervisor', path: '/packet?no=PKT-35', act: async (p) => { await text(p, '150.52'); await text(p, '≈ 4.43'); await none(p, /(^|\D)0\.00/); await expect(p.getByRole('link', { name: 'Issue to polish' })).toHaveAttribute('href', '/polish?packet=PKT-35'); } },
  { name: 'label-together', role: 'supervisor', path: '/packet?no=PKT-35&print=label', act: async (p) => { await expect(p.locator('.label')).toContainText('150.52'); } },
  { name: 'packet-to-polish', role: 'supervisor', path: '/polish?packet=PKT-35', act: async (p) => { await text(p, /^PK · PE22-NOV03.*34 pcs added/); await text(p, /34 pcs · 150\.52 ct/); await text(p, /≈ 4\.43 ct/); await none(p, /Ghanti/i); } },
  { name: 'polish', role: 'supervisor', path: '/polish', act: async (p) => { await text(p, 'At polish'); await text(p, 'Waiting for polish'); await none(p, /^Packet$/); for (const [kind, pkt] of [['blocks', 'PKT-51'], ['seeds', 'PKT-43'], ['mixed', 'PKT-21'], ['mixed', 'PKT-22']]) await expect(p.locator(`[data-lot="${kind}"]`).locator('[data-packet]', { hasText: pkt }).first()).toBeVisible(); } },
  { name: 'machine-prep', role: 'operator', path: '/machine?code=PE12', act: async (p) => { await text(p, 'Prep · 4 of 5 steps done'); await text(p, 'Continue prep'); await none(p, /Clean · free/); } },
  { name: 'machine-shut', role: 'operator', path: '/machine?code=PE07', act: async (p) => { await text(p, 'Shut down · 2 of 3 steps done'); await text(p, 'Continue shutdown'); } },
  { name: 'machine-prep-owner', role: 'owner', path: '/machine?code=PE12', act: async (p) => { await text(p, 'Prep · 4 of 5 steps done'); await none(p, 'Continue prep'); } },
  { name: 'machines', role: 'operator', path: '/machines', act: async (p) => { await text(p, 'Prep 4/5'); await text(p, '→ Back-side cleaning'); } },
  { name: 'machines-owner', role: 'owner', path: '/machines', act: async (p) => { await text(p, 'PE12'); await none(p, 'Prep 4/5'); } },
  { name: 'batches-search', role: 'supervisor', path: '/batches', act: async (p) => {
    await p.getByRole('searchbox', { name: 'Search batches' }).fill('PE'); const tile = p.getByRole('navigation', { name: 'Batch states' }).getByRole('button', { name: /^Cycle ended/ });
    const parts = () => p.locator('section[id^="stage-"]:visible'); const all = await parts().count(); expect(all).toBeGreaterThan(1);
    await tile.click(); await expect(tile).toHaveAttribute('aria-pressed', 'true'); await expect(parts()).toHaveCount(1); await tile.click(); await expect(parts()).toHaveCount(all); await tile.click(); await expect(parts()).toHaveCount(1); } },
  // 0208: the vital strip with the estimate, one launcher line, every reading its own card with its own photos
  { name: 'run-feed', role: 'owner', path: '/machine?code=PE09', here: true, act: async (p) => { await text(p, /^Run Timeline & Changes$/); await none(p, /shift digest|so far|steady reading/i);
    const f = p.getByRole('tabpanel', { name: 'Run Feed' }); expect(await f.locator('[data-type="reading"]').count()).toBeGreaterThan(5); await expect(f.getByLabel('Values').first()).toContainText(/°C.* W/); await expect(f.getByText('All OK', { exact: true }).first()).toBeVisible();
    expect(await f.locator('[data-type="reading"] [data-photo-group] figure').count()).toBeGreaterThan(0); await expect(f.locator('[data-type="reading"] figcaption')).toHaveCount(0); await expect(f.getByText(/^(Plasma|Seeds|Screen|Photo \d)$/)).toHaveCount(0);
    const chips = f.getByRole('list', { name: 'All values' }).first(); await expect(chips.getByText(/^Chamber \d+(\.\d+)? \/ \d+/)).toBeVisible(); await expect(chips.getByText(/^Plenum \S+ \/ \d+/)).toBeVisible(); await expect(chips.getByText(/(Chamber|Plenum) (set|act\.)/)).toHaveCount(0); await expect(chips.getByText(/^Refl \d/)).toBeVisible();
    await f.getByRole('button', { name: 'Readings', exact: true }).click(); await expect(f.locator('[data-entry]:not([data-type="reading"])')).toHaveCount(0); await f.getByRole('button', { name: 'All', exact: true }).click(); } },
  { name: 'run-health', role: 'owner', path: '/machine?code=PE09', here: true, act: async (p) => { const h = p.getByLabel('Run health');
    for (const x of [/Growth 57h 15m/, /Treatment 1h 30m/, /Est\. \d+\.\d\d mm @ \d+\.\d µm\/h/]) await expect(h.getByText(x).first()).toBeVisible(); await expect(h.getByRole('status')).toHaveAttribute('aria-label', /alert/);
    // the strip alone says the hours: the run card above the tabs repeats none of them
    for (const x of [/Run hours, from the machine/, /^Usual growth$/, /^Deposition$/, /usual end/]) await none(p, x);
    expect((await h.boundingBox())!.height, 'the strip stays slim').toBeLessThan(96); const go = p.getByRole('button', { name: /^Run Timeline & Changes/ }); expect((await go.boundingBox())!.height, 'the launcher is one line').toBeLessThan(50); expect(await go.locator('span').first().evaluate((x) => x.scrollWidth - x.clientWidth), 'nothing of it cut off').toBeLessThanOrEqual(0);
    await h.getByRole('button', { name: /Est\./ }).click(); await expect(h.locator('[data-breakdown]')).toContainText(/mm start \+ 57h 15m growth .*× .* \(from .*cycle 2\)/); await h.getByRole('button', { name: /Est\./ }).click();
    for (const x of ['Plasma ignited', 'Reflected power spike', 'CH4 MFC drift', 'LabVIEW alarm']) await text(p, x); await text(p, /33\.4 sccm/);
    const f = p.getByRole('tabpanel', { name: 'Run Feed' }); await f.getByRole('button', { name: 'Alerts & defects' }).click(); await none(p, 'Plasma ignited'); await text(p, 'Reflected power spike'); await f.getByRole('button', { name: 'All', exact: true }).click(); await h.evaluate((el) => el.scrollIntoView()); } },
  { name: 'run-timeline', role: 'owner', path: '/machine?code=PE09', here: true, act: async (p) => { await p.getByRole('button', { name: /^Run Timeline & Changes/ }).click(); const d = p.getByRole('dialog', { name: 'Run Timeline' });
    expect(await d.locator('[data-phase]').count()).toBeGreaterThan(0); await expect(d.getByText(/Uptime \d+%/)).toBeVisible(); await expect(d.locator('[data-chart]')).toHaveCount(4); expect(await d.locator('[data-chart]').evaluateAll((x) => x.map((y) => y.getAttribute('data-chart')))).toEqual(['Temp', 'Power', 'Pressure', 'Plenum']);
    await d.getByRole('img', { name: /^Temp:/ }).click({ position: { x: 100, y: 20 } }); await expect(d.locator('[data-readout]').first()).toContainText(/°C.* W.*Torr · Plenum (—|[\d.]+ Torr)/); await expect(d.locator('[data-mark]').first()).toBeAttached();
    await d.getByRole('button', { name: 'Gas', exact: true }).click(); expect(await d.locator('[data-chart]').count()).toBeGreaterThan(3);
    await d.getByRole('group', { name: 'Date range' }).getByRole('button').nth(1).click(); await expect(d.getByRole('region', { name: 'Stability and growth' })).toContainText(/Start → Est\. height/); await d.getByRole('group', { name: 'Date range' }).getByRole('button', { name: 'Full Run' }).click();
    await expect(d.locator('[data-type="reading"]').first()).toContainText('· Reading'); const g = d.locator('[data-photo-group]'); expect(await g.count()).toBeGreaterThan(0); await expect(d.locator('[data-type="reading"] figcaption')).toHaveCount(0); } },
  { name: 'run-health-locked', role: 'owner', path: '/machine?code=PE09', here: true, lock: { unlocked: false }, act: async (p) => { await text(p, 'Reflected power spike'); await none(p, /CH4 MFC drift|from its set point|33\.4/); await expect(p.locator('[data-recipe]')).toHaveCount(0); await p.getByRole('tab', { name: /^Parameters/ }).click(); await expect(p.getByRole('button', { name: 'Stage water flow: open the machine log chart' })).toBeVisible(); await none(p, /^CH4$/); } },
  // 0201: moves made together are one card; a card opens what it was; the pinned block never covers the filter row
  { name: 'run-detail-card', role: 'owner', path: '/machine?code=PE09', here: true, act: async (p) => { await text(p, /Temp -83 °C · Pressure -14\.5 Torr · Power -1049 W/); await p.getByRole('button', { name: /Temp -83 °C.*: details$/ }).first().click(); const d = p.getByRole('dialog'); await expect(d.getByText('Machine times', { exact: true })).toBeVisible(); await expect(d.getByText('Event start → end')).toBeVisible(); await expect(d.getByRole('row', { name: /Power \(FP\).*3450.*2401/ })).toBeVisible(); await expect(d.locator('[data-window]').first()).toBeAttached();
    // one hairline through the charts: scrub Temp, every chart names the same minute
    const temp = d.getByRole('img', { name: /^Temp:/ }); await expect(temp).toHaveCSS('touch-action', 'pan-y'); await temp.click({ position: { x: 140, y: 20 } }); const said = d.locator('[data-readout]'); await expect(d.locator('[data-chart="Plenum"]')).toBeAttached(); expect(await said.count()).toBeGreaterThan(2); const times = (await said.allInnerTexts()).map((t) => t.split(' · ')[0]); expect(new Set(times).size).toBe(1); await expect(said.first()).toContainText('Main Run'); } },
  // the gases of a hand reading: only for an unlocked Owner, on the card too
  { name: 'run-feed-locked-gas', role: 'owner', path: '/machine?code=PE09', here: true, lock: { unlocked: false }, act: async (p) => { await text(p, 'Recipes locked'); await expect(p.getByRole('button', { name: /details$/ }).first()).toBeVisible(); await none(p, /^(CH4|N2|O2|Ar)$/); await none(p, /\b(CH4|N2|O2|Ar) [\d.]+( → [\d.]+)? sccm/); } },
  { name: 'run-pinned', role: 'owner', path: '/machine?code=PE09', here: true, act: async (p) => { const h = p.getByLabel('Run health'); const tabs = p.getByRole('tabpanel', { name: 'Run Feed' }).getByRole('button', { name: 'Readings', exact: true }); const pin = h.locator('xpath=ancestor::*[@data-kb-top][1]');
    const apart = async () => { const a = (await pin.boundingBox())!, b = (await tabs.boundingBox())!; return b.y - (a.y + a.height); }; expect(await apart(), 'the health line lies on the filter row').toBeGreaterThanOrEqual(0);
    await tabs.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + scrollY + 300)); await expect(h).toBeInViewport(); const top = (await pin.boundingBox())!, inner = (await h.boundingBox())!; expect(inner.y + inner.height).toBeLessThanOrEqual(top.y + top.height + 1); } },
  { name: 'run-log-chart', role: 'owner', path: '/machine?code=PE09', here: true, act: async (p) => { await p.getByRole('tab', { name: /^Parameters/ }).click(); await p.getByRole('button', { name: 'Temp: open the detailed chart', exact: true }).click(); const d = p.getByRole('dialog', { name: 'Temp chart' });
    await expect(d.locator('[data-band]').first()).toBeVisible(); await expect(d.locator('[data-log]').first()).toBeVisible(); expect(await d.locator('[data-hand]').count()).toBeGreaterThan(5); const svg = d.getByRole('img'); await expect(svg).toHaveCSS('touch-action', 'none'); await expect(svg.locator('polyline[data-log]')).toHaveCount(1); await svg.click({ position: { x: 100, y: 40 } }); await expect(d.locator('[data-readout]')).toContainText(/hour -?\d+\.\d · [\d,.]+ °C.*Δ/); await expect(d.locator('[data-cursor] line')).toBeAttached(); } },
  { name: 'run-chamber-chart', role: 'owner', path: '/machine?code=PE09', here: true, act: async (p) => { await p.getByRole('tab', { name: /^Parameters/ }).click(); await p.getByRole('button', { name: 'Chamber: open the detailed chart', exact: true }).click(); const d = p.getByRole('dialog', { name: 'Chamber chart' }); const svg = d.getByRole('img');
    const y = (await svg.locator('text[text-anchor="end"]').allTextContents()).map((t) => Number(t.replace(/,/g, ''))); expect(Math.min(...y), 'the axis is fitted to the data, not drawn from 0').toBeGreaterThan(0); await svg.click({ position: { x: 150, y: 60 } }); await expect(d.locator('[data-readout]')).toContainText(/\d \/ \d.*Δ/); } },
  // the form follows the address: it opens from this very screen, and Back closes it
  { name: 'maintenance', role: 'supervisor', path: '/maintenance', act: async (p) => { const down = p.getByRole('article', { name: 'PE07 in maintenance' }); const at = (t: string) => expect(p.getByRole('heading', { name: t, exact: true })).toBeVisible();
    await down.getByRole('link', { name: 'Change part' }).click(); await at('Log part / change'); await expect(p.getByLabel('Machine', { exact: true })).toHaveValue('m7'); await p.getByRole('button', { name: 'Close' }).click(); await at('Maintenance');
    await down.getByRole('link', { name: 'To repair' }).click(); await at('Send for repair'); await p.goBack(); await at('Maintenance'); await p.getByRole('link', { name: 'Send for repair' }).click(); await at('Send for repair'); await p.getByRole('button', { name: 'Close' }).click(); await at('Maintenance'); } },
  { name: 'maintenance-part', role: 'supervisor', path: '/maintenance?machine=PE07&part=PE07', act: async (p) => { await expect(p.getByLabel('Machine', { exact: true })).toHaveValue('m7'); await p.getByRole('button', { name: 'Close' }).click(); await text(p, 'Maintenance · PE07'); } },
  { name: 'maintenance-report', role: 'supervisor', path: '/maintenance/report?day=2026-12-24&pdf=1', act: async (p) => { await text(p, 'Repairs'); const [file] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Print / PDF' }).click()]);
    const pdf = fs.readFileSync(await file.path(), 'latin1'); expect(Number(/\/Count (\d+)/.exec(pdf)?.[1]), 'pages of the iPhone PDF').toBeGreaterThan(1); if (process.env.E2E_SHOTS) await file.saveAs(`${process.env.E2E_SHOTS}/maintenance-report-iphone.pdf`); expect(await printed(p, 'maintenance-report')).toBeGreaterThan(1); } },
  // the 62 × 28.9 mm labels (owner 26-12-2026): each kind, one label on one page, nothing cut
  ...([['chocolate', '/labels/packet?cycle=cy62', 'chocolate'], ['pieces', '/labels/packet?cycle=cy8', 'blocks'], ['chocolate-long', '/labels/packet?cycle=long', 'chocolate'], ['pieces-long', '/labels/packet?cycle=longpieces', 'blocks'],
    ['blocks', '/packet?no=PKT-30&print=label', 'blocks'], ['seeds', '/packet?no=PKT-43&print=label', 'seeds'], ['mixed', '/packet?no=PKT-21&print=label', 'mixed'], ['box', '/boxes?box=BOX-3&print=label', 'box']] as const).map(([k, path, lot]) => ({ name: `label-${k}`, role: 'supervisor' as const, path, act: (p: Page) => label(p, `label-${k}`, lot) })),
  ...([['chocolate', '/labels/packet?cycle=long&pdf=1'], ['seeds', '/packet?no=PKT-43&print=label&pdf=1']] as const).map(([k, path]) => ({ name: `iphone-label-${k}`, role: 'supervisor' as const, path, act: async (p: Page) => { await expect(p.locator('.label svg[aria-label^="QR code"]')).toBeVisible(); await p.waitForTimeout(300);
    const [file] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Print', exact: true }).click()]); expect(fs.readFileSync(await file.path(), 'latin1')).toContain('/Count 1 '); if (process.env.E2E_SHOTS) await file.saveAs(`${process.env.E2E_SHOTS}/iphone-label-${k}.pdf`); } })),
  { name: 'label-issued', role: 'supervisor', path: '/pktlabel', act: async (p) => { await p.evaluate(() => sessionStorage.setItem('pearl-pktlabels', JSON.stringify(['A', 'B'].map((x) => ({ code: `PK · PE12-TR01 · C1-${x}`, qr: `PKT-7-${x}`, machine: 'PE12', run: 'TR01-26', pcs: 12, ct: 48.6, avgH: 3.6, tag: x === 'A' ? 'Issued · -A' : 'Stays in packet · -B', no: x === 'A' ? 'from PKT-7' : 'PKT-7' }))))); await p.reload(); await label(p, 'label-issued', 'blocks', 2); } },
  { name: 'result', role: 'supervisor', path: '/result?q=P1062', act: async (p) => { await expect(p.getByLabel('Avg height')).toContainText('3.60'); await text(p, 'Avg 3.60 mm'); await text(p, /Result by Test Incharge/); } },
  { name: 'stock', role: 'supervisor', path: '/stock', act: async (p) => { await expect(p.getByRole('tab', { name: /^Packets \d/ })).toHaveAttribute('aria-selected', 'true'); for (const n of ['PKT-21', 'PKT-30', 'PKT-43']) await expect(card(p, n)).toBeVisible(); await expect(card(p, 'PKT-21')).toContainText('Rejection Box'); await expect(p.locator('[data-piece]')).toHaveCount(0); } },
  { name: 'stock-packet-open', role: 'supervisor', path: '/stock', act: async (p) => { const c = card(p, 'PKT-21'); await c.getByRole('button').first().click(); await expect(c.locator('[data-piece]')).toHaveCount(9); await expect(c.getByLabel('Length, width, height').first()).toBeVisible(); await expect(c.getByRole('link', { name: /Label, move/ })).toBeVisible(); await expect(c).toContainText(/avg height/i);
    /* no name broken letter by letter, nothing cut off at the side (seen on a computer, 26-12-2026) */ for (const r of await c.locator('[data-piece]').all()) { expect((await r.boundingBox())!.height).toBeLessThan(180); expect(await r.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1); } } },
  { name: 'stock-search-inside', role: 'supervisor', path: '/stock', act: async (p) => { const c = card(p, 'PKT-21'); await c.getByRole('button').first().click(); const no = (await c.locator('[data-piece]').nth(2).getAttribute('data-piece'))!; await c.getByRole('button').first().click(); await p.getByRole('searchbox', { name: 'Search', exact: true }).fill(no); await expect(p.locator('[data-lot="packet"]')).toHaveCount(1); await expect(c.locator(`[data-piece="${no}"]`)).toBeVisible(); await p.getByRole('searchbox', { name: 'Search', exact: true }).fill('PKT-43'); await expect(card(p, 'PKT-43')).toBeVisible(); await expect(p.locator('[data-lot="packet"]')).toHaveCount(1); } },
  { name: 'stock-loose', role: 'supervisor', path: '/stock', act: async (p) => { await p.getByRole('tab', { name: /^Blocks/ }).click(); await text(p, /^130 loose · \d+ in packets$/); await none(p, /^PKT-/); await text(p, 'Page 1 / 2'); await p.getByRole('button', { name: 'Next →' }).click(); await text(p, 'Page 2 / 2'); await expect(p.getByRole('checkbox', { name: /^Select [BS]/ })).toHaveCount(30); } },
  { name: 'stock-zones', role: 'supervisor', path: '/stock', act: async (p) => {
    for (const n of [/^Lab Office Vault: 49,271\.18 ct/, /^Lab Floor \(Machines\): 4,285\.37 ct, 2 CH · 1,085 pcs/, /^At Laser: 1,204\.60 ct/, /^At Polish: 402\.75 ct, 103 pcs/, /^Final: 3,410\.55 ct/, /^On hold: 640\.23 ct/]) await expect(p.getByRole('button', { name: n })).toBeVisible();
    await text(p, /Factory stock 55,163\.90 ct/); await text(p, '24/30 running'); await none(p, 'Free stock (in lab)'); await none(p, 'On machines');
    for (const t of await p.getByRole('tab').all()) expect(await t.evaluate((e) => e.scrollWidth - e.clientWidth), 'a tab label is cut off').toBeLessThanOrEqual(0); } },
  { name: 'stock-vault-open', role: 'supervisor', path: '/stock', act: async (p) => { await p.getByRole('button', { name: /^Lab Office Vault/ }).click(); const g = p.getByRole('group', { name: 'Vault boxes' }); await expect(g.getByRole('link')).toHaveCount(5); await expect(p.getByRole('list', { name: 'Lab Office Vault pieces' })).toBeVisible(); } },
  { name: 'stock-on-hold', role: 'supervisor', path: '/stock', act: async (p) => { const h = p.getByRole('button', { name: /^On hold:/ }); await h.click(); await expect(h).toHaveAttribute('aria-pressed', 'true'); await expect(p.getByRole('button', { name: /^Hold box ·/ })).toHaveAttribute('aria-pressed', 'true'); } },
  { name: 'hold', role: 'admin', path: '/hold', act: async (p) => {
    const card = (cell: number) => p.locator(`li[data-held="${cell}"]`); const open = (cell: number) => card(cell).locator('button[aria-expanded]').click();
    await open(4); await expect(card(4)).toContainText('In OK Box'); await expect(card(4).getByRole('button', { name: /^Put in/ })).toHaveCount(0);
    await open(5); await expect(card(5)).toContainText('Not in box yet'); await expect(card(5).getByRole('button', { name: 'Put in OK Box' })).toBeVisible();
    await open(6); await expect(card(6)).toContainText('In OK Box'); await expect(card(6).getByRole('button', { name: 'Put in Rejection Box' })).toBeVisible();
    await open(7); await expect(card(7)).toContainText('In Rejection Box'); await expect(card(7).getByRole('button', { name: /^(Put in|Return to)/ })).toHaveCount(0);
    await open(8); await expect(card(8)).toContainText('Choose OK or REJECT first'); await expect(card(8).getByRole('button', { name: /^Put in/ })).toHaveCount(0);
    await none(p, /Back to stock/); await none(p, /^Scrap/); } },
  { name: 'hold-more', role: 'admin', path: '/hold', here: true, act: async (p) => { await p.locator('li[data-held="4"] button[aria-expanded]').click(); await p.getByRole('button', { name: /^More for/ }).first().click(); const d = p.getByRole('dialog'); await expect(d.getByRole('button', { name: /^Release to stock · 2\.25 mm/ })).toBeVisible(); await d.getByRole('button', { name: 'Scrap…' }).click(); await expect(d.getByRole('button', { name: 'Scrap this piece' })).toBeDisabled(); } },
  { name: 'stock-quick', role: 'supervisor', path: '/stock', act: async (p) => { const b = p.getByRole('button', { name: /^Back from polish/ }); await b.click(); await expect(b).toHaveAttribute('aria-pressed', 'true'); await expect(p.locator('[data-packet]').filter({ visible: true }).first()).toBeVisible(); await b.click(); await expect(b).toHaveAttribute('aria-pressed', 'false'); await b.click(); } },
  { name: 'more', role: 'admin', path: '/more', act: async (p) => { for (const h of ['Inventory & Vault', 'Reports & Load', 'Plant & Facilities', 'Admin & System']) await text(p, h); await none(p, 'Scan a piece'); await none(p, 'Final Blocks'); await text(p, '6 to put in box');
    const t = p.getByRole('list', { name: 'Quick places' }).getByRole('link'); await expect(t).toHaveCount(4); const b = await Promise.all([0, 1, 2, 3].map((i) => t.nth(i).boundingBox())); expect(b[0]!.y).toBe(b[1]!.y); expect(b[2]!.y).toBeGreaterThan(b[0]!.y); expect(new Set(b.map((x) => Math.round(x!.height))).size).toBeLessThanOrEqual(2); } },
  { name: 'more-laser', role: 'laser', path: '/more', act: async (p) => { await text(p, 'To receive'); await none(p, 'Purchases'); await none(p, 'People & devices'); await none(p, 'Print daily sheet'); await text(p, 'Help'); } },
  // 0179: the laser table, slices, the approval, the polish table in µm, the history
  { name: 'laser-lot', role: 'laser', path: '/laser?job=lj1', act: async (p) => { await text(p, 'Heights of the blocks'); await none(p, 'Whole chocolate'); await text(p, 'Pre-facing µm'); await p.getByRole('button', { name: 'Only some now' }).click(); for (const n of [1, 2, 3]) await p.getByRole('button', { name: `Piece ${n}`, exact: true }).click(); await text(p, '3 of 26 now');
    await p.getByRole('button', { name: /^Done \(3 of 26\)/ }).click(); await text(p, /Sending 3 of 26 pcs/); await col(p, /^Piece \d+ post-facing height/, (i) => String(3000 + i)); await text(p, /^-?2\d\d$/); await p.getByLabel('Total ct of the blocks').fill('21.5'); await p.getByRole('button', { name: /Polish/ }).first().click(); await text(p, /Test Incharge/); await text(p, 'Saved'); } },
  { name: 'laser-slice', role: 'laser', path: '/laser?job=lj6', act: async (p) => { await text(p, /Expected slices per block/); await text(p, /700 µm/); await text(p, 'Slices achieved'); await expect(p.getByRole('region', { name: 'Required work' })).toContainText(/Slice \+ Same Ht Facing.*To 700 µm.*4 slices/); await expect(p.getByLabel(/slice \d.*post-facing/i)).toHaveCount(12); await expect(p.getByRole('checkbox', { name: /Main block remains/ }).first()).not.toBeChecked(); await col(p, /slice \d.*pre-facing/i, () => '1200'); await text(p, /4800 of 4500 µm used · 300 too much/); await expect(p.getByRole('button', { name: /^0 of 3 done/ })).toBeVisible(); } },
  { name: 'laser-seeds', role: 'laser', path: '/laser?job=lj2', act: async (p) => { await text(p, 'Weigh the seeds'); await expect(p.getByRole('region', { name: 'Piece 26', exact: true })).toHaveCount(1); await p.getByLabel('Piece 1 post-facing height (µm)', { exact: true }).fill('3100'); await p.getByLabel('Seed of piece 1 post-facing height (µm)').fill('500'); await p.getByLabel('Total ct of the blocks').focus(); await text(p, '0/26 · Next'); } },
  { name: 'laser-separate', role: 'laser', path: '/laser?job=lj5', act: async (p) => { await text(p, 'Height (µm)'); await none(p, /Pre-facing/); await expect(p.getByLabel('Piece 1 height (µm)')).toHaveCount(1); await expect(p.getByRole('button', { name: /^Polish/ })).toBeDisabled(); await text(p, /Not faced: an unfaced piece cannot be polished/); } },
  { name: 'laser-issue', role: 'supervisor', path: '/laser?issue=ch62', act: async (p) => { await p.getByRole('button', { name: 'Side DLC + Separate + Facing', exact: true }).click(); await expect(p.getByLabel('Required post-facing height')).toHaveValue(/^\d{4}$/); await text(p, /Average of the picked pieces/); await p.getByRole('button', { name: 'Side DLC + Separate + Slicing + Facing' }).click();
    await expect(p.getByRole('button', { name: 'Separate', exact: true })).toBeDisabled(); await expect(p.getByLabel('Required post-facing height')).toHaveValue(''); await p.getByLabel('Expected slices per block').fill('4'); await p.getByLabel('Required post-facing height').fill('0.7'); await text(p, /700 µm \(0.70 mm\)/); } },
  { name: 'approve', role: 'supervisor', path: '/receive', act: async (p) => { const c = p.getByRole('region', { name: 'Pieces to approve' }); if (!(await c.isVisible())) await p.getByText('PKT-61-A').first().click(); await none(p, /Ghanti/i); await p.getByRole('button', { name: 'Hold piece 4' }).click(); await p.getByRole('button', { name: 'REJECT', exact: true }).click(); await p.getByLabel('Why is it held').fill('crack');
    const go = p.getByRole('button', { name: /^Approve 14 pcs/ }); await go.click(); await text(p, /Choose the side/); await p.getByRole('button', { name: /^Growth/ }).last().click(); await go.click(); await text(p, /Piece 4: weigh it/); await p.getByLabel('Held piece ct').fill('4.5'); } },
  { name: 'polish-table', role: 'polish', path: '/polish?job=pj1', act: async (p) => { await text(p, 'Before Polish Ht (µm)'); await text(p, 'PKT-51'); await expect(p.getByLabel('Piece 1 height before polish (µm)')).toHaveValue('3100'); await p.getByLabel('Piece 1 Die number').fill('7'); await p.getByLabel('Piece 3 Die number').fill('2');
    const a = p.getByLabel('Piece 1 height after polish (µm)'); await a.fill('3090'); await a.press('Enter'); await expect(p.getByLabel('Piece 2 height after polish (µm)')).toBeFocused(); await p.getByLabel('Piece 2 height before polish (µm)').fill('3500'); await text(p, 'Laser said 3120 µm'); await p.getByRole('button', { name: 'Sort by Die #' }).click(); await expect(p.getByLabel(/height after polish/).first()).toHaveAttribute('aria-label', /^Piece 3 /); await text(p, 'Saved'); } },
  // 0203: the card says what each wave brought; the job page too, with time and people
  { name: 'polish-waves', role: 'polish', path: '/polish', act: async (p) => { const c = p.locator('[data-waves]').first(); await expect(c).toContainText('18 pcs in 2 waves · 88.400 ct'); await expect(c).toContainText('Wave 1 · 11 pcs · 54.000 ct'); await expect(c).toContainText('Wave 2 · 7 pcs · 34.400 ct'); await text(p, '18 of 30 received (11 + 7) · 12 at Laser'); } },
  { name: 'polish-waves-job', role: 'supervisor', path: '/polish?job=pj1', act: async (p) => { const w = p.getByRole('region', { name: 'Waves from the laser' }); await expect(w).toContainText('Test Laser · OK Test Incharge'); await expect(p.getByRole('button', { name: /^Take off wave 2 · 7 pcs/ })).toBeVisible(); await none(p, /^Take off wave 1/); } },
  { name: 'polish-admin', role: 'admin', path: '/polish?job=pj1', act: async (p) => { await p.getByRole('button', { name: /Admin entry/ }).click(); await p.locator('main input').last().fill('phone broken'); await p.getByRole('button', { name: /Enter for/ }).click(); await text(p, 'After Polish Ht (µm)'); await none(p, 'Die No.'); } },
  { name: 'polish-two-phones', role: 'polish', path: '/polish?job=pj2', act: async (p) => { await p.getByLabel('Total ct').fill('81'); await text(p, /Test Admin/); await expect(p.getByRole('button', { name: /Send to Lab/ })).toBeDisabled(); } },
  { name: 'shutdown-edit', role: 'admin', path: '/machine?code=PE07', act: async (p) => { await p.getByRole('button', { name: 'Edit shut-down time (Admin)' }).first().click(); const d = p.getByRole('dialog', { name: 'Edit shut-down time' }); const box = d.getByLabel('New shut-down time (IST)');
    const was = await box.inputValue(); const earlier = new Date(Date.parse(`${was}:00Z`) - 2 * 3_600_000).toISOString().slice(0, 16); await box.fill(earlier); await expect(d.getByRole('button', { name: /^Save new time/ })).toBeDisabled(); await d.getByLabel('Reason for the change').fill('tapped late'); await text(p, /Active methane \d+:\d\d → /); await expect(d.getByRole('button', { name: /^Save new time/ })).toBeEnabled(); } },
  // 0195: a pause and its resume, edited by a plain Admin before the Result; the order is kept on the phone too
  { name: 'pause-edit', role: 'admin', path: '/machine?code=PE07', act: async (p) => { await p.getByRole('button', { name: 'Edit pause time (Admin)' }).first().click(); const d = p.getByRole('dialog', { name: 'Edit pause time' }), box = d.getByLabel('New pause time (IST)'), save = d.getByRole('button', { name: /^Save new time/ });
    const was = Date.parse(`${await box.inputValue()}:00Z`); const move = (h: number) => box.fill(new Date(was + h * 3_600_000).toISOString().slice(0, 16));
    await move(4); await d.getByLabel('Reason for the change').fill('tapped late'); await text(p, 'The pause must be before methane was resumed.'); await expect(save).toBeDisabled();
    await move(-2); await text(p, /Active methane \d+:\d\d → /); await save.click(); await pin(p); await expect.poll(() => lastSaved('admin.override')).toMatchObject({ kind: 'pause_at', segment: 1, cycle_id: 'cy7', reason: 'tapped late' }); await expect(d).toHaveCount(0); } },
  { name: 'resume-edit', role: 'admin', path: '/machine?code=PE07', act: async (p) => { await p.getByRole('button', { name: 'Edit resume time (Admin)' }).first().click(); const d = p.getByRole('dialog', { name: 'Edit resume time' }), box = d.getByLabel('New resume time (IST)');
    const was = Date.parse(`${await box.inputValue()}:00Z`); await box.fill(new Date(was - 4 * 3_600_000).toISOString().slice(0, 16)); await text(p, 'The resume must be after the pause.'); await expect(d.getByRole('button', { name: /^Save new time/ })).toBeDisabled(); await box.fill(new Date(was + 3_600_000).toISOString().slice(0, 16)); await d.getByLabel('Reason for the change').fill('tapped early'); await expect(d.getByRole('button', { name: /^Save new time/ })).toBeEnabled(); } },
  ...(['owner', 'supervisor', 'operator'] as const).map((role) => ({ name: `pause-no-edit-${role}`, role, path: '/machine?code=PE07', act: async (p: Page) => { await text(p, /[Ss]hut ?down/); await expect(p.getByRole('button', { name: /Edit (pause|resume|shut-down) time/ })).toHaveCount(0); } })),
  { name: 'shutdown-no-edit', role: 'owner', path: '/machine?code=PE07', act: async (p) => { await text(p, /[Ss]hut ?down/); await expect(p.getByRole('button', { name: /Edit shut-down time/ })).toHaveCount(0); } },
  { name: 'shutdown-no-edit-floor', role: 'supervisor', path: '/machine?code=PE07', act: async (p) => { await text(p, /[Ss]hut ?down/); await expect(p.getByRole('button', { name: /Edit shut-down time/ })).toHaveCount(0); } },
  { name: 'history', role: 'admin', path: '/transfers', act: async (p) => { await none(p, 'Back from polish'); await p.getByRole('button', { name: /older|more/i }).last().click(); await text(p, /Kodllin/); await text(p, 'OI-12'); await p.getByRole('button', { name: 'Polish', exact: true }).click(); await none(p, 'OI-12'); await text(p, /one piece is broken/); await p.getByRole('button', { name: 'All', exact: true }).click(); } },
  { name: 'history-receives', role: 'admin', path: '/transfers', act: async (p) => { await p.getByRole('tab', { name: 'Receives' }).click(); await text(p, '32 → 15 + 17 → 7 + 8'); await text(p, 'Approved by Test Incharge for Test Admin'); await none(p, 'OI-12'); await none(p, 'Dept transfers'); await none(p, 'Issued to laser'); } },
  { name: 'history-laser', role: 'laser', path: '/laser?tab=history', act: async (p) => { await text(p, 'LJ/26-9'); await text(p, 'Sent to Polish'); await none(p, 'Received from Lab Office'); await p.getByRole('tab', { name: 'Receives' }).click(); await text(p, 'Received from Lab Office'); await none(p, 'Sent to Polish'); await none(p, 'Issued to owner'); } },
  { name: 'history-polish', role: 'polish', path: '/polish', act: async (p) => { await text(p, 'Issue and receive history'); await text(p, 'Sent to Lab Office Vault'); await text(p, 'PKT-61-C'); await none(p, 'Laser → Polish'); await none(p, /Received from/);
    await p.getByRole('tab', { name: 'Receives' }).click(); await text(p, 'Received from Lab Office'); await text(p, 'PJ/26-8'); await none(p, 'PKT-61-C'); await none(p, 'Issued to polish'); } },
  { name: 'polish-some', role: 'polish', path: '/polish?job=pj1', act: async (p) => { await p.getByRole('button', { name: 'Only some now' }).click(); await text(p, 'Pick the pieces going now to enter heights.'); await expect(p.getByLabel(/height after polish/)).toHaveCount(0);
    await p.getByLabel('Piece numbers to send').fill('1-5, 12, 30'); await p.getByRole('button', { name: 'Pick', exact: true }).click(); await text(p, 'Not on this list: 30.'); await p.getByLabel('Piece numbers to send').fill('1-7'); await p.getByRole('button', { name: 'Pick', exact: true }).click();
    await p.getByRole('button', { name: 'Done (7 of 18)' }).click(); await text(p, /Sending 7 of 18 pcs/); await text(p, /11 stay on PJ\/26-1/); await expect(p.getByLabel(/height after polish/)).toHaveCount(7); await expect(p.getByRole('button', { name: 'Piece 8', exact: true })).toHaveCount(0); } },
  // PR #153 (0180): the vault, a moved batch, the gun
  { name: 'packet-laser', role: 'laser', path: '/packet?no=PKT-21&print=label', act: async (p) => { await expect(p.getByRole('button', { name: 'Print', exact: true })).toBeVisible(); } },
  { name: 'boxes-laser', role: 'laser', path: '/boxes', act: async (p) => { await none(p, 'Rejection Box'); } },
  { name: 'make-batch-packet', role: 'supervisor', path: '/batches?make=1', act: async (p) => { const q = p.getByRole('region', { name: 'Pieces', exact: true }).getByRole('searchbox'); await q.fill('PKT-43'); await q.press('Enter'); await text(p, /Add all/); await text(p, 'Loading Box'); } },
  // 0184: part of a packet, the own size at Final, the own ct of a held piece
  { name: 'make-batch-part', role: 'supervisor', path: '/batches?make=1', act: async (p) => { const r = p.getByRole('region', { name: 'Pieces', exact: true }); await r.getByRole('searchbox').fill('PKT-36'); await r.getByRole('button', { name: 'Pieces', exact: true }).first().click(); await r.getByRole('button', { name: /^Add B/ }).first().click(); await text(p, '7 stay'); await p.getByLabel(/ remaining weight \(ct\)$/).fill('5'); await text(p, /Check the scale/); } },
  { name: 'final-size', role: 'admin', path: '/final?do=details&batch=fb1', act: async (p) => { await text(p, '1 of 3 done'); await text(p, 'Entering piece 2'); await p.getByRole('button', { name: /^Save piece 2/ }).click(); await text(p, 'Piece 2: enter its length, width, weight.');
    for (const [k, v] of [['length (mm)', '10.2'], ['width (mm)', '9.8'], ['weight (ct)', '5.2']]) await p.getByLabel(`Piece 2 ${k}`).fill(v); await p.getByRole('button', { name: /^Save piece 2/ }).click(); await text(p, '2 of 3 done'); await p.getByRole('button', { name: /^Save final details/ }).click(); await pin(p);
    await expect.poll(() => lastSaved('final.details')).toMatchObject({ sizes: true, rows: [{ cell_no: 1, weight: 5.1 }, { cell_no: 2, length: 10.2, width: 9.8, height: 6.22, weight: 5.2 }] }); } },
  { name: 'polish-hold', role: 'polish', path: '/polish?job=pj1', act: async (p) => { await p.getByRole('button', { name: 'Piece 1: hold or more' }).click(); const h = p.getByRole('group', { name: 'Piece 1: hold', exact: true }); await h.getByRole('button', { name: 'REJECT' }).click(); await h.getByLabel('Why is piece 1 held').fill('chip'); await expect(h.getByRole('button', { name: 'Hold', exact: true })).toBeDisabled();
    await h.getByLabel('Held piece 1 own weight (ct)').fill('4.9'); await h.getByRole('button', { name: 'Hold', exact: true }).click(); await text(p, /chip · 4.90 ct/); await text(p, /Weigh the held piece with the others/); } },
  { name: 'batch-moved', role: 'admin', path: '/batch?id=b20', act: async (p) => { await text(p, 'PE20/PE22 · MAY 03'); await none(p, /from PE22/); await text(p, 'From packets'); await expect(p.getByRole('region', { name: 'From packets' }).locator('b').first(), 'the run leads, the PKT beside').not.toHaveText(/PKT/); await text(p, /4 pcs stayed: 7.70 ct \(weighed\)/); await text(p, /about, not weighed/); } },
  { name: 'scan', role: 'supervisor', path: '/scan', act: async (p) => { await text(p, /barcode gun|camera/i); } },
  // 28-12-2026: find across the boxes, the physical check, the empty places of the moly
  { name: 'box-find', role: 'supervisor', path: '/boxes', act: async (p) => { await p.getByRole('searchbox', { name: 'Find in all boxes' }).fill('https://pearllgd.com/scan?c=CH_1062'); await p.getByRole('searchbox', { name: 'Find in all boxes' }).press('Enter'); await text(p, /1 found · Hold for Laser/); await expect(p.getByRole('button', { name: 'Export all boxes' })).toBeVisible(); } },
  { name: 'box-export', role: 'supervisor', path: '/boxes?box=BOX-1', act: async (p) => { await expect(p.getByRole('button', { name: 'Physical check' })).toHaveCount(0);
    const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Export Excel' }).click()]); expect(d.suggestedFilename()).toMatch(/^Hold-for-Laser_\d{4}-\d\d-\d\d\.xlsx$/); } },
  // 0190: the box rules, the ledger, take-out with a reason, the signed check
  { name: 'box-overview', role: 'admin', path: '/boxes', act: async (p) => { await text(p, /Last checked: .* Test Admin · 0 mismatches/); await text(p, /2 mismatches/); const w = p.getByRole('alert', { name: 'In no box' }); await w.getByText(/In no box:/).click(); await text(p, /1 chocolate · 1 loose piece/); } },
  { name: 'box-ledger', role: 'owner', path: '/boxes?box=BOX-1', act: async (p) => { await p.getByRole('tab', { name: 'Ledger (IN / OUT)' }).click(); await expect(p.locator('[data-ledger]')).toHaveCount(3); await text(p, /Reason: Re-weigh/);
    const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Export Ledger (.xlsx)' }).click()]); expect(d.suggestedFilename()).toMatch(/^Ledger-Hold-for-Laser_.*\.xlsx$/); } },
  { name: 'box-take-out', role: 'admin', path: '/boxes', act: async (p) => { await boxCount(p, 6); await p.getByRole('link', { name: /^Rejection Box/ }).click(); await p.getByText('PKT-21').first().click(); const out = p.getByRole('button', { name: 'Take out' }).first(); await out.press('Enter'); const s = p.getByRole('dialog', { name: 'Why does it leave the box?' }); /* Enter, not a tap: the page still loading slid the tap onto the tab bar */
    await expect(s.getByRole('button', { name: 'Choose the reason' })).toBeDisabled(); await s.getByRole('radio', { name: 'Lab inspection' }).click(); await s.getByRole('button', { name: /Take out · Admin PIN/ }).click(); await typePin(p); await expect.poll(() => lastSaved('box.take')).toMatchObject({ reason: 'Lab inspection' }); } },
  { name: 'box-sign-off', role: 'admin', path: '/boxes?box=BOX-1&check=1', act: async (p) => { const i = p.getByLabel('Scan each chocolate and packet'); await i.fill('CH_1062'); await i.press('Enter'); await p.getByRole('button', { name: /Save check sign-off/ }).click(); await typePin(p); await expect.poll(() => lastSaved('box.check')).toMatchObject({ box_id: 'BOX-1', matched: 1 }); await expect(p.getByRole('button', { name: 'Signed off' })).toBeDisabled(); } },
  // Admin → Observations (0202): add a chip; switch one off; the words of the groups
  { name: 'admin-defect-types', role: 'admin', path: '/admin?tab=defects', act: async (p) => { await expect(p.getByRole('tab', { name: 'Defect types' })).toHaveAttribute('aria-selected', 'true'); await expect(p.locator('[data-type="active"]')).toHaveCount(8);
    await p.getByRole('button', { name: '+ Add defect type' }).click(); const f = p.getByRole('form', { name: 'New defect type' }); await f.getByLabel('Name of the defect').fill('Edge pit'); await f.getByRole('button', { name: 'Add', exact: true }).click(); await expect.poll(() => lastSaved('defect_type_save')).toMatchObject({ p_label: 'Edge pit', p_serious: false }); } },
  { name: 'admin-observations', role: 'admin', path: '/admin?tab=observations', act: async (p) => { await expect(p.getByRole('tab', { name: 'Observations' })).toHaveAttribute('aria-selected', 'true'); await expect(p.locator('[data-chip="active"]')).toHaveCount(19); await expect(p.locator('[data-chip="inactive"]')).toHaveCount(1);
    await p.getByRole('button', { name: 'Switch off Grit' }).click(); await expect.poll(() => lastSaved('obs_chip_save')).toMatchObject({ p_key: 'grit', p_active: false });
    await p.getByRole('button', { name: '+ Add chip' }).click(); await p.getByLabel('Words on the chip').fill('Flicker seen'); await p.getByLabel('Group').selectOption('plasma'); await p.getByLabel('Kind').selectOption('red'); await p.getByRole('button', { name: 'Add', exact: true }).click();
    await expect.poll(() => lastSaved('obs_chip_save')).toEqual({ p_key: null, p_grp: 'plasma', p_label: 'Flicker seen', p_tone: 'red' }); } },
  { name: 'reading-chips', role: 'operator', path: '/machine?code=PE02&do=reading', act: async (p) => { const okay = p.getByRole('button', { name: /Okay · pieces clean, plasma stable$/ }); await okay.click(); await expect(okay).toHaveAttribute('aria-pressed', 'true');
    for (const n of ['Clean', 'Stable', 'Gas stable']) await expect(p.getByRole('button', { name: `✓ ${n}`, exact: true })).toBeVisible(); await expect(p.getByRole('button', { name: /Old chip/ })).toHaveCount(0); } },
  { name: 'admin-reasons', role: 'admin', path: '/admin?tab=reasons', act: async (p) => { await expect(p.getByRole('tab', { name: 'Shutdown reasons' })).toHaveAttribute('aria-selected', 'true'); await expect(p.locator('[data-reason="inactive"]')).toHaveCount(1);
    await p.getByRole('button', { name: '+ Add reason' }).click(); await p.getByLabel('Reason', { exact: true }).fill('Fan stopped'); await p.getByRole('button', { name: 'Add', exact: true }).click(); await expect.poll(() => lastSaved('closure_reason_save')).toMatchObject({ p_id: null, p_name: 'Fan stopped' });
    await p.getByRole('button', { name: 'Edit Height reached' }).click(); await p.getByLabel('Short code (optional)').fill('HT'); await p.getByRole('button', { name: 'Save', exact: true }).click(); await expect.poll(() => lastSaved('closure_reason_save')).toMatchObject({ p_id: 'rs1', p_code: 'HT' });
    await p.getByRole('button', { name: 'Switch off DB Trip Auto Shut Down' }).click(); await expect.poll(() => lastSaved('closure_reason_save')).toMatchObject({ p_id: 'rs2', p_active: false }); await p.getByRole('button', { name: 'Edit Height reached' }).click(); } },
  // 29-12-2026: a bag with a batch label (P####) in the Vault, and the Result label with the thing's own number
  { name: 'batch-label-check', role: 'admin', path: '/boxes?box=BOX-1&check=1', act: async (p) => { const i = p.getByLabel('Scan each chocolate and packet'); const scan = async (v: string, said: RegExp) => { await i.fill(v); await i.press('Enter'); await expect(p.getByRole('status').filter({ hasText: said })).toBeVisible(); };
    await scan('P1062', /^Matched: .*CH_1062 · label P1062/); await scan('P1002', /^Matched: .*PKT-2.*label P1002/); await scan('P1002', /^Already scanned: .*PKT-2/); await expect(p.getByRole('tab', { name: 'Matched 2' })).toBeVisible(); } },
  { name: 'batch-label-choose', role: 'admin', path: '/boxes?box=BOX-1&check=1', act: async (p) => { const i = p.getByLabel('Scan each chocolate and packet'); await i.fill('P2000'); await i.press('Enter');
    const which = p.getByRole('region', { name: 'Which one?' }); await expect(which.getByRole('button', { name: /Pick/ })).toHaveCount(2); await expect(which).toContainText(/PKT-2 · C2 · 2 pcs/); await expect(which).toContainText(/PKT-7 · C2 · 9 pcs/);
    await which.getByRole('button', { name: /PKT-7/ }).click(); await expect(p.getByRole('status').filter({ hasText: /^Matched: .*PKT-7.*label P2000/ })).toBeVisible(); } },
  { name: 'batch-label-box-in', role: 'admin', path: '/boxes?box=BOX-2', act: async (p) => { const i = p.getByLabel('Scan or type chocolate'); await i.fill('P1062'); await i.press('Enter'); await expect(p.getByRole('status').filter({ hasText: /P1062 → .*CH_1062.*in the list below/ })).toBeVisible(); await expect(p.getByRole('button', { name: /Put 1 in/ })).toBeVisible();
    await i.fill('P1002'); await i.press('Enter'); await expect(p.getByRole('button', { name: /Put the packet in .*Admin PIN/ })).toBeVisible(); } },
  { name: 'batch-label-search', role: 'admin', path: '/boxes', act: async (p) => { await p.getByRole('searchbox', { name: 'Find in all boxes' }).fill('P2000'); await expect(p.getByRole('status').filter({ hasText: /P2000 → 2 found/ })).toBeVisible(); } },
  { name: 'result-label-packet', role: 'supervisor', path: '/labels/packet?cycle=cyPk', act: async (p) => { await expect(p.locator('.label [data-qr="PKT-2"]')).toBeVisible(); await expect(p.locator('.label')).toContainText('P1002'); await expect(p.locator('.label')).toContainText('PKT-2'); } },
  { name: 'result-label-chocolate', role: 'supervisor', path: '/labels/packet?cycle=cy62', act: async (p) => { await expect(p.locator('.label')).toContainText('P1062'); await expect(p.locator('.label [data-qr="CH_1062"]')).toBeVisible(); } },
  { name: 'box-check', role: 'admin', path: '/boxes?box=BOX-1&check=1', act: async (p) => { const i = p.getByLabel('Scan each chocolate and packet'); const scan = async (v: string, said: RegExp) => { await i.fill(v); await i.press('Enter'); await expect(p.getByRole('status').filter({ hasText: said })).toBeVisible(); };
    await scan('CH_1062', /^Matched/); await scan('CH_1062', /^Already scanned/); await scan('CH_1015', /^Not in this box.*Laser Box/); await scan('ZZZ-1', /Unknown code/);
    await expect(p.getByRole('tab', { name: 'Matched 1' })).toBeVisible(); await p.getByRole('tab', { name: 'Unexpected 2' }).click(); await expect(p.getByRole('button', { name: 'Move to this box' })).toHaveCount(1); await text(p, 'CH · PE11-OCT04');
    await p.reload(); await expect(p.getByRole('tab', { name: 'Matched 1' })).toBeVisible(); await p.getByRole('tab', { name: 'Unexpected 2' }).click();
    // 29-12-2026: pieces, ct, ct a piece and the last shutdown under each title; what is not known is left out; never a fourth line
    const meta = (tab: string) => p.locator(`[data-row=${tab}] [data-meta]`); const lines = (tab: string) => meta(tab).evaluateAll((els) => Math.max(...els.map((e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)))));
    await p.getByRole('tab', { name: 'Matched 1' }).click(); await expect(meta('matched')).toHaveText(/^Chocolate · 32 pcs · 242\.25 ct · 7\.57 ct\/pc · Ended \d{1,2} \w{3,4}$/); expect(await lines('matched')).toBeLessThanOrEqual(2);
    await p.getByRole('tab', { name: /^Missing/ }).click(); await expect(meta('missing').filter({ hasText: /^Packet · 6 pcs · [\d.]+ ct · [\d.]+ ct\/pc · Ended / })).toHaveCount(1); expect(await lines('missing')).toBeLessThanOrEqual(2);
    await p.getByRole('tab', { name: 'Unexpected 2' }).click(); await expect(meta('unexpected').filter({ hasText: /^Chocolate · \d+ pcs · / })).toHaveCount(1); await expect(p.locator('[data-row=unexpected]').filter({ hasText: 'App has it: ' })).toHaveCount(1); expect(await lines('unexpected')).toBeLessThanOrEqual(2);
    if (process.env.E2E_SHOTS) for (const [t, n] of [['Matched 1', 'matched'], [/^Missing/, 'missing'], ['Unexpected 2', 'unexpected']] as const) { await p.getByRole('tab', { name: t }).click(); await p.screenshot({ path: `${process.env.E2E_SHOTS}/check-${n}.png`, fullPage: true }); }
    await p.getByRole('tab', { name: 'Unexpected 2' }).click();
    const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Export check report (.xlsx)' }).click()]); expect(d.suggestedFilename()).toMatch(/^Check-Hold-for-Laser_/); } },
  // after a cycle the card's third number is the height (29-12-2026); an old batch with none recorded keeps its cycle
  { name: 'batches-height', role: 'supervisor', path: '/batches', act: async (p) => { const card = (no: string) => p.getByRole('listitem', { name: new RegExp(`^${no} ·`) });
    const search = p.getByRole('searchbox', { name: 'Search batches' }); await search.fill('P1013'); await expect(card('P1013')).toContainText('C2done · PE14'); await expect(card('P1013')).not.toContainText(/Height mm|0\.00/);   // old: listed only when searched
    await search.fill(''); await p.getByRole('button', { name: /^Cycle ended/ }).click(); await card('P1001').scrollIntoViewIfNeeded(); await expect(card('P1001')).toContainText('3.30Height mm'); await expect(card('P1001')).not.toContainText('done ·'); } },
  // the Result form says what cycle 1 started with, above the heights and at the seed height target
  { name: 'result-c1-seed', role: 'supervisor', path: '/machine?code=PE23', act: async (p) => { await openResult(p); const c1 = p.getByLabel('C1 seed height'); await expect(c1).toHaveText('C1 seed height0.30 mm · 300 µm');
    await p.getByRole('checkbox', { name: 'Seed Remove' }).check(); await expect(c1).toHaveCount(2); await c1.last().scrollIntoViewIfNeeded(); } },
  { name: 'moly-grid', role: 'supervisor', path: '/batch?id=b6', act: async (p) => { await text(p, /Before cycle \d+ starts/); const free = p.getByRole('button', { name: /^Empty place/ }).first(); await expect(free).toBeVisible(); await free.scrollIntoViewIfNeeded(); await free.hover(); } },
  { name: 'economics', role: 'admin', path: '/economics', act: async (p) => { await text(p, 'µm/h (median)'); } },
];
/** the Result form of a machine that was shut down and has only its result to make */
async function openResult(p: Page) { await p.getByRole('button', { name: /^Continue shutdown/ }).click(); const map = p.getByLabel('Holder map'), make = p.getByRole('button', { name: /^Make Result & close cycle/ });
  await expect(map.or(make).first()).toBeVisible(); if (await make.isVisible()) await make.click(); await expect(map).toBeVisible(); }
const SIZES = { phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, desktop: { viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false } };

test.describe('result form without a known C1 seed height', () => {
  test.use(SIZES.phone);
  for (const [why, cycles] of [['no cycle 1 on record', []], ['cycle 1 has no height', [{ no: 1, start: '2026-11-01T00:00:00Z', h_in: null }]]] as const) test(why, async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); const asked = p.waitForResponse('**/rpc/batch_timeline');
    await p.route('**/rpc/batch_timeline', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify({ cycles }) }));
    await openAs(p, 'supervisor', 'light', '/machine?code=PE23'); await openResult(p); await asked; await expect(p.getByLabel('C1 seed height')).toHaveCount(0); await none(p, /C1 seed height/);
    if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/result-no-c1-${cycles.length}.png`, fullPage: true });
  });
});

// what the new forms send (0179): heights in mm, only the pieces that go, the approver and the side
test.describe('search', () => {
  for (const theme of ['light', 'dark'] as const) test(`header search finds a packet by its number and opens it, ${theme}`, async ({ page: p, baseURL }) => {
    await p.setViewportSize(SIZES.phone.viewport); await mockServer(p, baseURL!); await openAs(p, 'admin', theme, '/');
    await p.getByRole('button', { name: 'Search', exact: true }).click(); const d = p.getByRole('dialog', { name: 'Search' }); await d.getByRole('searchbox', { name: 'Search everything' }).fill('30');
    const hit = d.getByRole('region', { name: 'Packets' }).getByRole('link').first(); await expect(hit).toContainText('PKT-30');
    await expect(hit.locator('span.font-semibold'), 'the run leads, never the bare PKT').not.toHaveText(/^PKT-\d+$/);
    await p.waitForFunction(() => document.getAnimations().every((x) => x.playState !== 'running' || x.effect?.getComputedTiming().endTime === Infinity));
    expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0); expect(((await p.evaluate(CONTRAST)) as { k: number; t: string }[]).map((x) => `${x.k}:1 ${x.t}`), 'text under 3:1').toEqual([]);
    if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/search-${theme}.png` });
    await d.getByRole('region', { name: 'Packets' }).getByRole('link').first().click(); await expect(p).toHaveURL(/\/packet\?id=/); await expect(d).toHaveCount(0);
  });
});
test.describe('hold routing', () => {
  test.use(SIZES.phone);
  const card = (p: Page, cell: number) => p.locator(`li[data-held="${cell}"]`);
  const open = (p: Page, cell: number) => card(p, cell).locator('button[aria-expanded]').click();
  test('put in the box of the decision; a flip moves a boxed piece', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await openAs(p, 'admin', 'light', '/hold');
    await open(p, 5); await card(p, 5).getByRole('button', { name: 'Put in OK Box' }).click(); await pin(p);
    await expect.poll(() => lastSaved('box.place')).toMatchObject({ box_id: 'BOX-4', signed_by: 'p-admin', lots: [{ type: 'block', id: 'bl901' }] });
    await open(p, 4); await card(p, 4).getByRole('button', { name: 'REJECT', exact: true }).click(); await pin(p);
    await expect.poll(() => lastSaved('hold.decide')).toMatchObject({ cell_ids: ['hc4'], decision: 'REJECT' });
    await expect.poll(() => lastSaved('box.place')).toMatchObject({ box_id: 'BOX-3', signed_by: 'p-admin' });
  });
});
// two-stage hold handover (0204): the operator proposes and weighs, the Admin verifies, changes one, weighs both groups, prints both labels
for (const theme of ['light', 'dark'] as const) test.describe(`hold handover ${theme}`, () => {
  test.use(SIZES.phone);
  const shot = async (p: Page, name: string) => { if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/${name}-${theme}.png`, fullPage: true }); };
  const readable = async (p: Page) => { expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'wider than the screen').toBeLessThanOrEqual(0);
    await p.waitForFunction(() => document.getAnimations().every((x) => x.playState !== 'running' || x.effect?.getComputedTiming().endTime === Infinity));
    expect(((await p.evaluate(CONTRAST)) as { k: number; t: string }[]).map((x) => `${x.k}:1 ${x.t}`), 'text under 3:1').toEqual([]); };
  test('stage 1: the operator hands over 7 as 4 OK + 3 REJECT', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); const asked = p.waitForRequest(/\/piece_events\?/); await openAs(p, 'operator', theme, '/hold/custody'); const s = p.getByRole('region', { name: 'Hand over', exact: true });
    expect(decodeURIComponent((await asked).url()), 'a hold made at polish or the laser is dated too').toMatch(/event_type=in\.\(held,polished,separated\)/);
    // nothing is ticked at first; the pieces stand under their run (31-12-2026)
    await expect(s.getByRole('checkbox')).toHaveCount(8); await expect(s.getByRole('checkbox', { checked: true })).toHaveCount(0); await expect(s.getByRole('checkbox', { name: 'All of PE27 · DEC 04 · C3' })).toBeVisible();
    await expect(s.locator('[data-meta]').first()).toHaveText('2.25 mm · thin'); await text(p, '0 pieces · proposed 0 OK · 0 REJECT'); await s.getByRole('button', { name: 'Select all' }).click();
    const row = s.getByRole('listitem').first(); expect((await row.boundingBox())!.height, 'one compact row').toBeLessThanOrEqual(64); expect((await row.getByRole('button', { name: 'OK' }).boundingBox())!.height).toBeGreaterThanOrEqual(36);
    expect(await s.locator('[data-meta]').evaluateAll((l) => l.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent)), 'lines under a piece that are cut').toEqual([]); await expect(p.getByRole('button', { name: 'Receive and verify' })).toHaveCount(0); await text(p, '7 pieces · proposed 4 OK · 3 REJECT');
    await s.getByRole('button', { name: 'Clear' }).click(); await expect(s.getByRole('checkbox', { checked: true })).toHaveCount(0); await expect(s.getByRole('button', { name: 'Hand over to Deenanath' })).toBeDisabled(); await s.getByRole('checkbox', { name: /^Hand over / }).first().check(); await expect(s.getByRole('button', { name: 'Hand over 1 piece', exact: true })).toBeVisible();
    await s.getByRole('checkbox', { name: /^All of/ }).check(); await expect(s.getByRole('checkbox', { checked: true })).toHaveCount(8);
    const ct = s.getByLabel('Total ct of the held pieces'); await expect(ct).toHaveAttribute('inputmode', 'decimal'); const go = s.getByRole('button', { name: 'Hand over 7 pieces' }); await expect(go).toBeDisabled();
    await ct.fill('14.2'); await readable(p); await shot(p, 'hold-stage1'); await go.click(); await pin(p);
    await expect.poll(() => lastSaved('hold.handover')).toMatchObject({ ct: 14.2, pieces: [1, 2, 3, 4, 5, 6, 7].map((i) => ({ cell_id: `hf${i}`, tag: i <= 4 ? 'OK' : 'REJECT' })) });
  });
  test('the Admin never hands over to himself: received directly into the Vault', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await openAs(p, 'admin', theme, '/hold/custody'); await expect(p.getByRole('region', { name: 'Hand over', exact: true })).toHaveCount(0);
    const s = p.getByRole('region', { name: 'Not handed over' }); await expect(s.getByRole('button', { name: 'Receive directly to Vault' })).toBeDisabled(); await expect(p.getByRole('button', { name: /^Hand over/ })).toHaveCount(0);
    await s.getByRole('button', { name: 'Select all' }).click(); const go = s.getByRole('button', { name: 'Receive 7 pieces directly to Vault' });
    await s.getByLabel('Verified ct of the OK pieces').fill('8'); await s.getByLabel('Verified ct of the rejected pieces').fill('6.2'); await readable(p); await shot(p, 'hold-direct'); await go.click(); await pin(p);
    await expect.poll(() => lastSaved('hold.audit')).toMatchObject({ ok_ct: 8, reject_ct: 6.2, ok_box: 'ok', pieces: [1, 2, 3, 4, 5, 6, 7].map((i) => ({ cell_id: `hf${i}`, tag: i <= 4 ? 'OK' : 'REJECT' })) });
    expect(lastSaved('hold.handover')).toMatchObject({ ct: 14.2, handover_id: lastSaved('hold.audit').handover_id });
  });
  test('the shortcut from a batch arrives with its pieces ticked', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await openAs(p, 'admin', theme, '/hold/custody?pick=hf2,hf3'); const s = p.getByRole('region', { name: 'Not handed over' });
    await expect(s.getByRole('checkbox', { name: /^Hand over /, checked: true })).toHaveCount(2); await expect(s.getByRole('button', { name: 'Receive 2 pieces directly to Vault' })).toBeVisible(); await readable(p);
  });
  test('the hold list: two lines a piece under its run, filtered in one tap', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await openAs(p, 'admin', theme, '/hold'); const f = p.getByRole('group', { name: 'Show held pieces' }); await expect(f.getByRole('button', { name: 'All 5' })).toBeVisible(); await expect(p.locator('li[data-held]')).toHaveCount(5);
    expect((await p.locator('li[data-held]').first().boundingBox())!.height, 'two lines').toBeLessThanOrEqual(72); await readable(p); await shot(p, 'hold-list');
    await f.getByRole('button', { name: /^Reject/ }).click(); await expect(p.locator('li[data-held]')).toHaveCount(2); await f.getByRole('button', { name: /^Needs packet/ }).click(); await expect(p.locator('li[data-held="4"]')).toHaveCount(0);
  });
  test('stage 2: one REJECT becomes OK, both groups weighed, OK to the Loading Box', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await openAs(p, 'admin', theme, '/hold/custody'); const s = p.getByRole('region', { name: 'Incoming to verify', exact: true });
    await expect(s.locator('[data-held-after]')).toHaveText('PE27 · DEC 04 · Held after C3 at 2.25 mm'); await s.getByRole('button', { name: 'Receive and verify' }).click(); const go = s.getByRole('button', { name: 'Verify and make the packets' }); await expect(go).toBeDisabled();
    await s.getByRole('group', { name: /verified$/ }).nth(4).getByRole('button', { name: 'OK', exact: true }).click(); await expect(s.getByRole('list', { name: 'Changed pieces' }).getByRole('listitem')).toHaveCount(1); await expect(s.locator('li[data-changed]')).toHaveCount(1);
    // every OK piece has its height box, filled with the known height; an emptied one holds the save
    const hts = s.getByRole('textbox', { name: /height \(mm\)/ }); await expect(hts).toHaveCount(5); await expect(hts.first()).toHaveValue('2.25'); await hts.first().fill('');
    await s.getByLabel('Verified ct of the OK pieces').fill('10.1'); await s.getByLabel('Verified ct of the rejected pieces').fill('4'); await expect(go).toBeDisabled(); await hts.first().fill('2.31'); const d = s.getByRole('group', { name: 'Proposed and verified' });
    await expect(d).toContainText('4 OK · 3 REJECT'); await expect(d).toContainText('5 OK · 2 REJECT'); await expect(d).toContainText('−0.10');
    await s.getByRole('group', { name: 'Box for the OK pieces' }).getByRole('button', { name: /Loading/ }).click(); await readable(p); await shot(p, 'hold-stage2'); await go.click(); await pin(p);
    await expect.poll(() => lastSaved('hold.audit')).toMatchObject({ handover_id: 'ho1', ok_ct: 10.1, reject_ct: 4, ok_box: 'loading', pieces: [1, 2, 3, 4, 5, 6, 7].map((i) => ({ cell_id: `hh${i}`, tag: i <= 5 ? 'OK' : 'REJECT' })) });
    expect(lastSaved('hold.audit').pieces.map((x: { height?: number }) => x.height ?? null).filter(Boolean)).toHaveLength(5);
  });
  test('verified lot: the diff, and both packet labels print in one tap', async ({ page: p, baseURL }) => {
    await p.addInitScript(() => { window.print = () => { (window as unknown as { printed: number }).printed = ((window as unknown as { printed?: number }).printed ?? 0) + 1; }; });
    await mockServer(p, baseURL!); await openAs(p, 'admin', theme, '/hold/custody'); const s = p.getByRole('region', { name: 'Closed handovers' });
    await expect(s.getByRole('list', { name: 'Changed pieces' }).getByRole('listitem')).toHaveCount(1); await expect(s.locator('.label')).toHaveCount(2); await expect(s.locator('[data-held-after]')).toHaveCount(3);
    await expect(s.locator('.label').first()).toContainText('PE27 · DEC 04 · C3'); await expect(s.locator('.label').first()).toContainText(/OK · \d\d\/\d\d\/\d\d/); await expect(s.locator('.label').first()).toContainText('Reason: thin'); await expect(s.locator('.label').nth(1)).toContainText('Reason: crack');
    for (const q of await s.locator('.label svg[aria-label^="QR code"]').all()) expect(Math.round((await q.boundingBox())!.width), 'the QR keeps its size').toBeGreaterThanOrEqual(Math.floor(14.2 * 96 / 25.4 * 1.35) - 2);
    await readable(p); await shot(p, 'hold-verified');
    await s.getByRole('button', { name: 'Print packet labels · 2' }).click(); await expect.poll(() => p.evaluate(() => (window as unknown as { printed?: number }).printed)).toBe(1);
    await label(p, `hold-label-${theme}`, 'blocks', 2);
  });
});
test.describe('hold label, mixed runs and a long reason', () => {
  test.use(SIZES.phone);
  test('nothing leaves the safe area', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!);
    const ran = (machine: string, cycle: number) => ({ machine, first_machine: 'PE22', run: 'MAY03', cycle, trial: false });
    await p.route('**/rest/v1/rpc/hold_packet_tags', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      body: JSON.stringify([{ ran: ran('PE20', 3), height: 2.2, why: 'polycrystalline growth on the edge' }, { ran: ran('PE27', 2), height: 2.3, why: 'inclusion near the corner' }]) }));
    await openAs(p, 'admin', 'light', '/packet?no=PKT-30&print=label'); await expect(p.locator('.label')).toContainText('Mixed · max C3'); await expect(p.locator('.label')).toContainText('Reason: polycrystalline');
    await label(p, 'hold-label-mixed', 'blocks', 1);
  });
  // 0212 audit: the fullest REJECT label (mixed runs, both machines in the code, two long reasons) still fits the Brother roll
  test('the fullest REJECT label stays on the label', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!);
    const ran = (machine: string, cycle: number) => ({ machine, first_machine: 'PE22', run: 'NOV03-26', cycle, trial: false });
    await rpc(p, 'hold_packet_tags', [{ ran: ran('PE20', 12), height: 12.25, why: 'polycrystalline growth on the whole edge and corner' }, { ran: ran('PE27', 11), height: 12.35, why: 'deep inclusion near the corner, cracked underneath' }]);
    await openAs(p, 'admin', 'light', '/packet?no=PKT-22&print=label'); await expect(p.locator('.label')).toContainText('REJECT'); await expect(p.locator('.label')).toContainText('Reason: polycrystalline');
    await label(p, 'hold-label-reject', 'blocks', 1);
  });
});
test.describe('sends', () => {
  test.use(SIZES.phone);
  const open = async (page: Page, role: MockRole, path: string, base: string) => { await mockServer(page, base); await openAs(page, role, 'light', path); };
  test('laser: a part to polish', async ({ page: p, baseURL }) => {
    await open(p, 'laser', '/laser?job=lj1', baseURL!); await p.getByRole('button', { name: 'Only some now' }).click(); await p.getByRole('button', { name: 'Piece 2', exact: true }).click(); await p.getByRole('button', { name: /^Done \(1 of 26\)/ }).click(); await col(p, /^Piece \d+ post-facing height/, () => '3000');
    await p.getByLabel('Total ct of the blocks').fill('7'); await photo(p); await p.getByRole('button', { name: /Polish/ }).first().click(); await p.getByRole('button', { name: /^Test Incharge/ }).click(); await p.getByRole('button', { name: /Send for approval/ }).click(); await pin(p); await text(p, 'Sent to Polish'); await text(p, 'PKT-62-A');
    expect(lastSaved('laser.send')).toMatchObject({ dest: 'polish', approver: 'p-supervisor', to_polish: ['blocks'], work: [{ kind: 'lot', part: true, blocks_total: 7, rows: [{ cell_no: 2, height: 3 }] }] });
    if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/sent-laser.png`, fullPage: true });
  });
  // owner 29-12-2026: drag over the number tiles; heights of 1-5, then 1-10, then 10 go to polish and the rest keep theirs
  const at = async (p: Page, n: number) => { const b = (await p.getByRole('button', { name: `Piece ${n}`, exact: true }).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const grid = (p: Page) => p.getByRole('group', { name: 'Pieces that go now' });
  const swipe = async (p: Page, from: number, to: number) => {
    await grid(p).evaluate((e) => e.scrollIntoView({ block: 'center' })); const cdp = await p.context().newCDPSession(p); const a = await at(p, from), b = await at(p, to); const y = await p.evaluate(() => window.scrollY);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] });
    for (let i = 1; i <= 3; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + ((b.x - a.x) * i) / 3, y: a.y + ((b.y - a.y) * i) / 3 }] });   // fewer events than tiles
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await cdp.detach();
    expect(await p.evaluate(() => window.scrollY)).toBe(y);   // the page does not scroll under the finger
  };
  const picked = (p: Page) => grid(p).locator('button[aria-pressed=true]').allInnerTexts().then((t) => t.map(Number));
  const span = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const pre = (p: Page, n: number) => p.getByLabel(`Piece ${n} pre-facing height (µm)`); const post = (p: Page, n: number) => p.getByLabel(`Piece ${n} post-facing height (µm)`);
  test('laser: drag to pick; heights of 1-5 stay when 6-10 join; 10 go to polish, the rest keeps its own', async ({ page: p, baseURL }) => {
    const drafts: Record<string, { rows: object }>[] = []; p.on('request', (r) => { if (r.url().endsWith('/rpc/work_draft_save')) drafts.push(r.postDataJSON().p_data); });
    await open(p, 'laser', '/laser?job=lj1', baseURL!); await p.getByRole('button', { name: 'Only some now' }).click();
    await swipe(p, 1, 5); expect(await picked(p)).toEqual(span(1, 5));
    await swipe(p, 3, 4); expect(await picked(p)).toEqual([1, 2, 5]);   // started on a picked tile: takes off
    await swipe(p, 3, 4); expect(await picked(p)).toEqual(span(1, 5));
    await p.getByRole('button', { name: 'Piece 20', exact: true }).tap(); await post(p, 20).fill('2700'); await p.getByRole('button', { name: 'Piece 20', exact: true }).tap();
    for (const n of span(1, 5)) { await pre(p, n).fill(String(3200 + n)); await post(p, n).fill(String(3000 + n)); }
    await p.getByRole('button', { name: 'Save progress' }).click(); await text(p, /Progress saved/);   // 5 of 26: nothing else is asked
    await p.getByRole('button', { name: 'Piece 6', exact: true }).tap(); await swipe(p, 7, 10); expect(await picked(p)).toEqual(span(1, 10));
    for (const n of span(1, 5)) { await expect(pre(p, n)).toHaveValue(String(3200 + n)); await expect(post(p, n)).toHaveValue(String(3000 + n)); }
    await expect(grid(p).locator('[data-saved]')).toHaveCount(6); await text(p, 'Height entered: 6 of 26 pcs');
    if (process.env.E2E_SHOTS) await p.locator('[aria-label="Which pieces go now"]').screenshot({ path: `${process.env.E2E_SHOTS}/laser-grid.png` });
    await p.getByRole('button', { name: 'Save progress' }).click(); await text(p, /Progress saved/); await p.reload();
    await expect(post(p, 5)).toHaveValue('3005'); await expect(post(p, 1)).toHaveValue('3001');
    for (const n of span(6, 10)) await post(p, n).fill(String(3000 + n));
    if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/laser-drag.png`, fullPage: true });
    await p.getByLabel('Total ct of the blocks').fill('68'); await photo(p); await p.getByRole('button', { name: /Polish/ }).first().click(); await p.getByRole('button', { name: /^Test Incharge/ }).click(); await p.getByRole('button', { name: /Send for approval/ }).click(); await pin(p); await text(p, 'Sent to Polish');
    const rows = (lastSaved('laser.send') as { work: { rows: { cell_no: number; before: number; height: number }[] }[] }).work[0].rows;
    expect(rows.map((r) => r.cell_no)).toEqual(span(1, 10)); expect(rows.map((r) => r.height)).toEqual(span(1, 10).map((n) => (3000 + n) / 1000)); expect(rows[0].before).toBe(3.201);
    // what stays open on the job after the send: only piece 20, as typed (the made-up job does not turn into its rest, so the draft is read)
    await expect.poll(() => Object.values(drafts.at(-1) ?? {}).map((f) => f.rows)).toEqual([{ c20: { a: '2700' } }]);
  });
  test('polish: the same drag, with a mouse too', async ({ page: p, baseURL }) => {
    await open(p, 'polish', '/polish?job=pj1', baseURL!); await p.getByRole('button', { name: 'Only some now' }).click();
    await swipe(p, 1, 4); expect(await picked(p)).toEqual(span(1, 4));
    await grid(p).evaluate((e) => e.scrollIntoView({ block: 'center' })); const a = await at(p, 2), b = await at(p, 6);
    await p.mouse.move(a.x, a.y); await p.mouse.down(); await p.mouse.move(b.x, b.y); await p.mouse.up(); expect(await picked(p)).toEqual([1]);
    await p.getByRole('button', { name: 'First 5' }).click(); expect(await picked(p)).toEqual(span(1, 5));
    await p.getByRole('button', { name: 'Invert' }).click(); expect(await picked(p)).toEqual(span(6, 18));
    await p.getByRole('button', { name: 'Clear', exact: true }).click(); await p.getByLabel('Piece numbers to send').fill('1-5, 12'); await p.getByRole('button', { name: 'Pick', exact: true }).click(); expect(await picked(p)).toEqual([...span(1, 5), 12]);
    await p.getByRole('button', { name: 'Piece 12', exact: true }).press('Space'); expect(await picked(p)).toEqual(span(1, 5));   // keyboard
  });
  // PR #180: one card per block, an empty box holds no number, and one line on top takes the cursor to the next block
  test('laser: seed remove cards, the order of the boxes, the tick, Next, and a fill of empty boxes only', async ({ page: p, baseURL }) => {
    await open(p, 'laser', '/laser?job=lj2', baseURL!); const pre = (n: number) => p.getByLabel(`Piece ${n} pre-facing height (µm)`, { exact: true }), post = (n: number) => p.getByLabel(`Piece ${n} post-facing height (µm)`, { exact: true }), sb = (n: number) => p.getByLabel(`Seed of piece ${n} pre-facing height (µm)`), sa = (n: number) => p.getByLabel(`Seed of piece ${n} post-facing height (µm)`);
    await p.getByRole('button', { name: 'Only some now' }).click(); for (const n of [1, 2, 3]) await p.getByRole('button', { name: `Piece ${n}`, exact: true }).click(); await p.getByRole('button', { name: /^Done \(3 of 26\)/ }).click();
    for (const b of [pre(1), post(1), sb(1), sa(1)]) await expect(b, 'no number that nobody typed').not.toHaveAttribute('placeholder');
    await none(p, /Same as above|Fill below/); await expect(p.getByRole('img', { name: 'Piece 1 done' })).toHaveCount(0);
    await pre(1).fill('3200'); for (const b of [post(1), sb(1), sa(1), pre(2)]) { await p.locator(':focus').press('Enter'); await expect(b).toBeFocused(); }
    await post(1).fill('3100'); await sb(1).fill('700'); await sa(1).fill('500'); await expect(p.getByRole('img', { name: 'Piece 1 done' })).toBeVisible();
    await post(1).focus(); await p.getByRole('button', { name: /^1 of 3 done/ }).evaluate((b: HTMLButtonElement) => b.click()); await expect(pre(2)).toBeFocused();
    await post(2).fill('3050'); await p.getByText('Fill many at once').click(); await p.getByRole('button', { name: 'After = 500 µm for all seeds' }).click(); await expect(sa(2)).toHaveValue('500'); await expect(post(2), 'what was typed stays').toHaveValue('3050');
    await expect(sa(3)).toHaveValue('500'); await expect(sa(1)).toHaveValue('500'); await expect(pre(3), 'no measured height is copied').toHaveValue(''); await none(p, /Same height for all/);
    const plan = p.getByRole('img', { name: 'Cut plan: the seed of 500 µm comes off the block' }); await expect(plan).toHaveCount(1); await expect(plan).toContainText('Seed 500 µm');
  });
  test('laser: the cut plan of a slicing job follows the slice count and the main block', async ({ page: p, baseURL }) => {
    await open(p, 'laser', '/laser?job=lj6', baseURL!); const plan = p.getByRole('region', { name: 'Cut plan' });
    await expect(plan.getByRole('img', { name: 'Cut plan: each block into 4 slices of 700 µm' })).toBeVisible(); await expect(plan).toContainText('avg 4500 µm'); await expect(plan).not.toContainText('Main');
    await p.getByRole('checkbox', { name: 'Main block remains' }).first().check(); await expect(plan).toContainText('Main');
    expect((await plan.locator('svg').evaluate((e) => e.outerHTML)).length, 'under 1 KiB, main block and all').toBeLessThan(1024);
  });
  test('approval: the side, a held piece with its ct', async ({ page: p, baseURL }) => {
    await open(p, 'supervisor', '/receive', baseURL!); const c = p.getByRole('region', { name: 'Pieces to approve' }); if (!(await c.isVisible())) await p.getByText('PKT-61-A').first().click(); await p.getByRole('button', { name: 'Hold piece 4' }).click(); await p.getByRole('button', { name: 'REJECT', exact: true }).click(); await p.getByLabel('Why is it held').fill('crack'); await p.getByLabel('Held piece ct').fill('4.5');
    await p.getByRole('button', { name: /^Growth/ }).last().click(); await p.getByRole('button', { name: /^Approve 14 pcs/ }).click(); await pin(p); await expect.poll(() => lastSaved('handover.confirm')).toMatchObject({ id: 'gate1', side: 'growth', to_person: 'p-polish', holds: [{ id: 'gp3', weight: 4.5 }] });
  });
  test('polish: a wave that arrives voids the typed total and photo, never the heights or Die Nos.', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); DRAFTS.set('pj1', { version: 4, data: { ver: 0, pre: { '1': '3100' }, after: { '1': '3090' }, dia: { '1': 'D7' }, held: {}, total: '54', photos: [{ id: 'x', path: 'mock/a.jpg' }], some: null, for: '1,2,3,4,5,6,7,8,9,10,11' } }); await openAs(p, 'polish', 'light', '/polish?job=pj1');
    await text(p, /The pieces on this card changed/); await expect(p.getByLabel('Total ct')).toHaveValue(''); await expect(p.getByRole('button', { name: 'Remove photo' })).toHaveCount(0); await expect(p.getByLabel('Piece 1 height after polish (µm)')).toHaveValue('3090'); await expect(p.getByLabel('Piece 1 Die number')).toHaveValue('D7');
    await p.getByLabel('Total ct').fill('86'); await none(p, /The pieces on this card changed/); await expect.poll(() => DRAFTS.get('pj1')?.data).toMatchObject({ total: '86', photos: [], for: Array.from({ length: 18 }, (_, i) => i + 1).join(), dia: { '1': 'D7' } });
  });
  test('polish: wave tags, the new wave on its own, and what is still to come', async ({ page: p, baseURL }) => {
    await open(p, 'polish', '/polish?job=pj1', baseURL!); await text(p, '18 of 30 received (11 + 7) · 12 at Laser');
    await expect(p.getByRole('button', { name: 'Piece 1: hold or more' })).toContainText('W1'); await expect(p.getByRole('button', { name: 'Piece 12: hold or more' })).toContainText('W2');
    await expect(p.locator('[data-still-coming]')).toContainText('12 pcs still at Laser: this sends a partial packet. Sent now, the rest comes on a new card');
    await p.getByRole('button', { name: 'W2 new · 7' }).click(); await expect(p.getByLabel('Piece 1 height after polish (µm)')).toHaveCount(0); await p.getByLabel('Piece 12 height after polish (µm)').fill('3090');
    await p.getByRole('button', { name: 'All 18', exact: true }).click(); await expect(p.getByLabel('Piece 12 height after polish (µm)')).toHaveValue('3090');
    await p.getByRole('button', { name: 'Only some now' }).click(); await p.getByRole('button', { name: 'Piece 1', exact: true }).click(); await expect(p.locator('[data-still-coming]')).toContainText('this card stays open');
  });
  for (const theme of ['light', 'dark'] as const) test(`polish: the next wave is accepted from inside the open card (${theme}) @dark-mode`, async ({ page: p, baseURL }) => {
    const lot = { ...POLISH.open[1], id: 'pj8', job_no: 'PJ/26-8', joins: 'PJ/26-1', pieces: POLISH.open[1].pieces.slice(0, 11) };
    POLISH.open.push(lot); HANDS.pending.push({ ...HANDS.pending.at(-1)!, id: 'pj8', ref_no: 'PJ/26-8', count: 11 });
    try {
      await mockServer(p, baseURL!); await openAs(p, 'polish', theme, '/polish?job=pj1');
      const b = p.locator('[data-incoming-wave]'); await expect(b).toContainText('+11 pcs from Laser waiting to join');
      await b.getByRole('button', { name: 'Accept +11 · PIN' }).click(); await pin(p);
      await expect.poll(() => lastSaved('handover.confirm')).toMatchObject({ id: 'pj8' });
    } finally { POLISH.open.pop(); HANDS.pending.pop(); }
  });
  for (const theme of ['light', 'dark'] as const) test(`polish: a lot waiting for approval cannot be received, then turns ready by itself (${theme}) @dark-mode`, async ({ page: p, baseURL }) => {
    const gate = { ...HANDS.pending[0], mine: false, to_me: false, to: 'Deenanath' };
    await mockServer(p, baseURL!); await rpc(p, 'my_handovers', { me: 'p-polish', people: [], pending: [gate] }); await openAs(p, 'polish', theme, '/polish');
    const inc = p.getByRole('region', { name: 'Incoming — confirm receipt' });
    await expect(inc).toContainText('Pending approval from Deenanath / Shift In-Charge'); await expect(inc.getByRole('button', { name: 'Receive', exact: true })).toBeDisabled();
    await expect(inc.getByRole('button', { name: /^Accept with PIN/ })).toHaveCount(0);
    // approved on the Shift Incharge's phone: asked again every 10 s, no reload
    await rpc(p, 'my_handovers', { me: 'p-polish', people: [], pending: [{ ...HANDS.pending.find((h) => h.id === 'hp6')!, mine: true, to_me: true }] });
    await expect(inc).toContainText('Ready to receive', { timeout: 20_000 }); await expect(inc.getByRole('button', { name: /^Accept with PIN/ })).toBeEnabled();
    await expect(inc).not.toContainText('Pending approval');
  });
  test('polish: a Shift Incharge takes wave 2 off', async ({ page: p, baseURL }) => {
    await open(p, 'supervisor', '/polish?job=pj1', baseURL!); await p.getByRole('button', { name: /^Take off wave 2/ }).click(); await p.getByLabel('Cancel reason').fill('wrong pieces'); await p.getByRole('button', { name: /^Take off wave 2 · PIN/ }).click(); await pin(p);
    await expect.poll(() => lastSaved('polish.cancel')).toMatchObject({ job_id: 'pj1', wave: 2, reason: 'wrong pieces' });
  });
  test('polish: 2 of 18 back, the rest stays', async ({ page: p, baseURL }) => {
    await open(p, 'polish', '/polish?job=pj1', baseURL!); await p.getByRole('button', { name: 'Only some now' }).click(); for (const n of [1, 2]) await p.getByRole('button', { name: `Piece ${n}`, exact: true }).click(); await p.getByLabel('Piece 1 height after polish (µm)').fill('3090'); await p.getByLabel('Piece 2 height after polish (µm)').fill('31100'); await p.getByLabel('Total ct').fill('9.7'); await photo(p);
    const go = p.getByRole('button', { name: /^Send 2 of 18/ }); await go.click(); await text(p, /31100 µm after polish cannot be right/); await p.getByLabel('Piece 2 height after polish (µm)').fill('3110'); await go.click(); await pin(p); await text(p, 'PKT-51-A'); await text(p, '18 → 2 + 16'); await text(p, /16 pieces stay on PJ\/26-1/); await expect(p.getByRole('button', { name: /^Print packet label · 62/ })).toBeVisible();
    expect(lastSaved('polish.send')).toMatchObject({ total_weight: 9.7, cells: [1, 2], left: 16, rows: [{ cell_no: 1, before: 3.1, after: 3.09 }, { cell_no: 2, before: 3.12, after: 3.11 }] });
    if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/sent-polish.png`, fullPage: true });
  });
});

// a failed leak test (owner 28-12-2026): said at once, signed, the floor carries on showing it, and Admin / Owner see it
// several pieces on the holder are ticked by dragging across them (the gesture of PR 175), and the page does not scroll under the finger
// PEARL-CVD-T (30-12-2026): a phone that translates the page wraps every text in <font>; "Sign in device" then threw on insertBefore
test('sign in on a translated page', async ({ page: p, baseURL }) => {
  const broken: string[] = []; p.on('pageerror', (e) => broken.push(e.message)); await mockServer(p, baseURL!);
  await p.goto('/setup'); await p.getByLabel('Device user name or mobile number').fill('floor'); await p.getByLabel('Password', { exact: true }).fill('secret-password');
  let answer = () => {}; const held = new Promise<void>((ok) => { answer = ok; });
  await p.route('**/auth/v1/**', async (r) => { await held; await r.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"error":"invalid_grant","error_description":"Invalid login credentials"}' }); });
  await p.locator('main').evaluate((main) => { const w = document.createTreeWalker(main, NodeFilter.SHOW_TEXT), all: Node[] = []; while (w.nextNode()) all.push(w.currentNode);
    for (const t of all) { const f = document.createElement('font'); t.parentNode!.insertBefore(f, t); f.appendChild(t); } });
  const go = p.locator('form button:not([type="button"])'); await go.click();
  await expect(go.locator('.animate-spin')).toBeVisible(); answer(); await expect(go).toBeEnabled();
  expect(broken).toEqual([]); await expect(go).toBeVisible();
});

test.describe('holder drag', () => {
  test.use(SIZES.phone);
  test('defect report and pieces to watch: tap, drag on, drag off', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await openAs(p, 'operator', 'light', '/machine?code=PE02&do=reading');
    const swipe = async (holder: Locator, from: number, to: number) => {
      await holder.evaluate((e) => e.scrollIntoView({ block: 'center' })); const cdp = await p.context().newCDPSession(p);
      const at = async (n: number) => { const b = (await holder.locator(`[data-pick="${n}"] > rect`).first().boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
      const a = await at(from), b = await at(to); const y = await p.evaluate(() => window.scrollY);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] });
      for (let i = 1; i <= 3; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + ((b.x - a.x) * i) / 3, y: a.y + ((b.y - a.y) * i) / 3 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await cdp.detach();
      expect(await p.evaluate(() => window.scrollY)).toBe(y);
    };
    const picked = (holder: Locator) => holder.locator('[data-pick][aria-pressed=true]').evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-pick'))).sort((a, b) => a - b));
    await p.getByRole('button', { name: /Found a defect/ }).click(); await p.getByRole('button', { name: 'Dots', exact: true }).click();
    const holder = p.getByRole('group', { name: 'Holder', exact: true });
    await swipe(holder, 7, 10); expect(await picked(holder)).toEqual([7, 8, 9, 10]);
    await swipe(holder, 8, 9); expect(await picked(holder)).toEqual([7, 10]);   // started on a ticked piece: takes off
    await holder.locator('[data-pick="8"]').click(); expect(await picked(holder)).toEqual([7, 8, 10]);
    await holder.locator('[data-pick="8"]').press('Space'); expect(await picked(holder)).toEqual([7, 10]);   // keyboard
    await expect(p.getByText('Dots (2): 7, 10')).toBeVisible();
    await p.getByRole('button', { name: 'Watch pieces' }).click(); await p.getByRole('button', { name: /Which pieces/ }).click();
    const watch = p.getByRole('group', { name: 'Pieces to watch' }).last();
    await swipe(watch, 13, 15); expect(await picked(watch)).toEqual([13, 14, 15]);
    await expect(p.getByRole('button', { name: /^Pieces 13, 14, 15/ })).toBeVisible();
    if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/holder-drag.png`, fullPage: true });
  });
});

test.describe('failed leak test', () => {
  test.use(SIZES.phone);
  /** PE12 after its condition check: the leak tests on the floor are the ones this phone has saved */
  const sent = () => SAVED.filter((x) => x.kind === 'leak.test').map((x) => ({ id: x.payload.test_id, phase: x.payload.phase, result: x.payload.result, start_torr: x.payload.start_torr, end_torr: x.payload.end_torr ?? null, total_s: x.payload.total_s ?? null, laps: x.payload.laps, batch_id: x.payload.batch_id, at: new Date().toISOString(), by: 'Test Operator' }));
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) });
  const readable = async (p: Page) => expect(((await p.evaluate(CONTRAST)) as { k: number; t: string }[]).map((x) => `${x.k}:1 ${x.t}`), 'text under 3:1').toEqual([]);
  const open = async (p: Page, role: MockRole, path: string, base: string, theme: 'light' | 'dark' = 'light') => { await mockServer(p, base);
    await p.route('**/rpc/floor_snapshot', (r) => r.fulfill(json({ ...FLOOR, machines: FLOOR.machines.map((m: { code: string; prep?: { stages: unknown[] } }) => (m.code === 'PE12' ? { ...m, prep: { stages: m.prep?.stages, leak_tests: sent() } } : m)) })));
    await openAs(p, role, theme, path); };
  const shot = async (p: Page, name: string) => { if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png`, fullPage: true }); };

  for (const theme of ['light', 'dark'] as const) test(`timed: high rate fails by itself, is signed, the operator carries on ${theme === 'dark' ? '@dark-mode' : ''}`, async ({ page: p, baseURL }) => {
    await open(p, 'operator', '/machine?code=PE12&do=start', baseURL!, theme);
    await p.getByRole('tab', { name: 'Timed Δ' }).click(); await p.getByLabel('Start pressure').fill('0.0100'); await p.getByLabel('End pressure').fill('0.0358'); await p.getByRole('button', { name: 'Use these values' }).click();
    await text(p, 'Leak rate is high — failed'); await text(p, /0\.86 mTorr\/min/); await expect(p.getByRole('button', { name: 'PASS', exact: true })).toHaveCount(0); await none(p, 'Mark it failed instead'); await readable(p); await shot(p, `leak-decided-${theme}`);
    await p.getByRole('button', { name: 'Sign Pre-leak test with PIN' }).click(); await typePin(p);
    await expect.poll(() => lastSaved('leak.test')).toMatchObject({ phase: 'pre', result: 'fail', mode: 'timed', end_torr: 0.0358, total_s: 1800 });
    await text(p, 'Admin and Owner are alerted. You can carry on.'); await shot(p, 'leak-card'); await p.getByRole('button', { name: 'OK', exact: true }).click();
    await text(p, /Leak rate failed · Pre-leak · 0\.86 mTorr\/min/); await text(p, '✗ failed'); const o2 = p.getByRole('button', { name: 'Sign O₂ treatment · round 1 with PIN' }); await expect(o2).toBeEnabled(); await readable(p); await shot(p, `leak-carry-on-${theme}`);
    await o2.click(); await typePin(p); await expect.poll(() => lastSaved('cycle.stage')).toMatchObject({ stage: 'o2_treatment' });
  });

  test('3-lap: lap 1 under 2:30 fails at once', async ({ page: p, baseURL }) => {
    await open(p, 'operator', '/machine?code=PE12&do=start', baseURL!);
    await p.getByLabel('Starting pressure').fill('96'); await p.getByRole('button', { name: 'Start pre-leak test' }).click(); await p.getByRole('button', { name: /lock lap 1/ }).click();
    await text(p, '✗ Failed: under 2:30'); await text(p, /— failed/); await expect(p.getByRole('button', { name: /lock lap 2/ })).toHaveCount(0); await shot(p, 'leak-lap');
    await expect(p.getByRole('button', { name: 'Sign Pre-leak test with PIN' })).toBeEnabled();
  });

  test('the Admin desk lists it', async ({ page: p, baseURL }) => {
    await open(p, 'admin', '/', baseURL!);
    await p.route('**/rpc/leak_failures', (r) => r.fulfill(json([{ id: 'lf1', phase: 'post', result: 'fail', start_torr: 0.01, end_torr: 0.043, total_s: 1800, laps: [], at: new Date().toISOString(), machine: 'PE07', by: 'Test Operator' }])));
    await p.reload(); await todayTab(p, 'Plant'); await text(p, 'PE07 Leak rate failed · Post-leak'); await text(p, /1\.10 mTorr\/min · over limit .* Test Operator/); await shot(p, 'leak-admin');
  });
});

// the phone keyboard (27-12-2026): the box being filled and what is typed in it are always above it. The browser here has no keyboard: the visible part is
// made smaller as an iPhone does it (visualViewport only) or as an Android that shrinks the page does it (the window)
type KbWindow = { kb: (up: boolean) => void };
test.describe('keyboard', () => {
  const PHONES = [{ n: 'small', width: 375, height: 667, kb: 291 }, { n: 'large', width: 390, height: 844, kb: 336 }];
  for (const f of PHONES) for (const way of ['iphone', 'android'] as const) test.describe(`${f.n} ${way}`, () => {
    test.use({ viewport: { width: f.width, height: f.height }, isMobile: true, hasTouch: true });
    const open = async (p: Page, role: MockRole, path: string, base: string) => {
      if (way === 'iphone') await p.addInitScript((kb) => { const vv = Object.assign(new EventTarget(), { width: innerWidth, height: innerHeight, offsetTop: 0, offsetLeft: 0, scale: 1 }); Object.defineProperty(window, 'visualViewport', { value: vv }); (window as unknown as KbWindow).kb = (up: boolean) => { vv.height = innerHeight - (up ? kb : 0); vv.dispatchEvent(new Event('resize')); }; }, f.kb);
      await mockServer(p, base); await openAs(p, role, 'light', path); };
    const up = async (p: Page, on = true) => { if (way === 'iphone') await p.evaluate((x) => (window as unknown as KbWindow).kb(x), on); else await p.setViewportSize({ width: f.width, height: on ? f.height - f.kb : f.height }); await p.waitForTimeout(900); };
    /** the box stands in the free part with 80 px or more under it (Safari's address pill), holds what was typed, and nothing of ours floats over the keyboard */
    const seen = async (p: Page, box: ReturnType<Page['getByLabel']>, value: string) => {
      await expect(box).toHaveValue(value); await expect(p.getByRole('group', { name: 'Keyboard bar' })).toHaveCount(0);
      const top = await p.locator('[data-kb-top]').evaluateAll((l) => Math.max(0, ...l.map((x) => x.getBoundingClientRect().bottom))); const r = (await box.boundingBox())!; expect(r.y, 'under the top of the screen').toBeGreaterThanOrEqual(top); expect(r.y + r.height, 'too low').toBeLessThanOrEqual(f.height - f.kb - 80); };
    const shot = async (p: Page, name: string) => { if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/kb-${name}-${f.n}-${way}.png` }); };
    test('a long table: the first, the last and the box after it', async ({ page: p, baseURL }) => {
      await open(p, 'laser', '/laser?job=lj1', baseURL!); const a = p.getByLabel('Piece 1 post-facing height (µm)'); await a.focus(); await up(p); await p.keyboard.type('3100'); await seen(p, a, '3100'); await shot(p, 'table');
      const z = p.getByLabel('Piece 26 post-facing height (µm)'); await z.focus(); await p.keyboard.type('2950'); await p.waitForTimeout(900); await seen(p, z, '2950'); await z.press('Enter'); const t = p.getByLabel('Total ct of the blocks'); await expect(t).toBeFocused(); await p.keyboard.type('88.5'); await p.waitForTimeout(900); await seen(p, t, '88.5'); await shot(p, 'total');
    });
    test('make a batch: heights, the total and what stays in the packet', async ({ page: p, baseURL }) => {
      await open(p, 'supervisor', '/batches?make=1', baseURL!); const pieces = p.getByRole('region', { name: 'Pieces', exact: true }); await pieces.getByRole('searchbox').fill('PKT-36'); await pieces.getByRole('button', { name: 'Pieces', exact: true }).first().click(); for (let k = 0; k < 2; k++) await pieces.getByRole('button', { name: /^Add B/ }).first().click();
      let first = true; for (const [l, v] of [[/^Piece \d+ height \(mm\)$/, '3.12'], ['Total Starting Weight (ct)', '2.8'], [/ remaining weight \(ct\)$/, '9.4']] as const) { const b = p.getByLabel(l).last(); await b.focus(); if (first) await up(p); first = false; await b.fill(''); await p.keyboard.type(v); await p.waitForTimeout(900); await seen(p, b, v); }
      await shot(p, 'part-packet');
    });
    test('a sheet: its boxes, the map in it and its very last box stand clear of the keyboard and above Save', async ({ page: p, baseURL }) => {
      await open(p, 'admin', '/more', baseURL!); await p.route('**/rpc/batch_result', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify({ ...RESULT, cycles: RESULT.cycles.map((c) => ({ ...c, status: 'completed', locks: {} })) }) }));
      await p.goto('/result?q=P1062'); await p.getByRole('button', { name: 'Edit result (Admin)' }).click(); const d = p.getByRole('dialog', { name: /^Edit result/ }), save = d.getByRole('button', { name: /^Save correction/ }); await d.getByRole('button', { name: /^Final heights/ }).click();
      const box = d.locator('input[data-kb-center]'), map = d.getByLabel('Holder map'); await box.focus(); await up(p); await box.fill('3.5'); await p.waitForTimeout(700); await seen(p, box, '3.5'); const m = (await map.boundingBox())!; expect(m.y).toBeGreaterThanOrEqual(0); expect(m.y + m.height).toBeLessThanOrEqual((await d.locator('.kb-box').boundingBox())!.y + 0.5); await shot(p, 'sheet-map');
      const last = d.getByLabel(/^Reason/); await last.focus(); await last.fill('typed wrong'); await p.waitForTimeout(900); await seen(p, last, 'typed wrong'); const r = (await last.boundingBox())!, s = (await save.boundingBox())!; expect(r.y + r.height, 'under Save').toBeLessThanOrEqual(s.y); expect(s.y + s.height).toBeLessThanOrEqual(f.height - f.kb); await shot(p, 'sheet-last');
    });
    test('the number pad, the old value selected, and form buttons that keep the keyboard', async ({ page: p, baseURL }) => {
      await open(p, 'laser', '/laser?job=lj1', baseURL!); const a = p.getByLabel('Piece 1 post-facing height (µm)');
      await expect(a).toHaveAttribute('inputmode', 'decimal'); await expect(a).not.toHaveAttribute('type', 'number');   // the 3 × 4 pad, on an iPhone too
      await a.tap(); await up(p); await p.keyboard.type('4700'); await seen(p, a, '4700');
      await p.getByLabel('Piece 2 post-facing height (µm)').tap(); await a.tap({ position: { x: 8, y: 20 } }); await p.keyboard.type('3100'); await expect(a, 'typing replaces the old number').toHaveValue('3100');
      await p.waitForTimeout(900); const y = await p.evaluate(() => scrollY); await p.getByRole('button', { name: 'Piece 2: hold or more' }).tap(); await p.waitForTimeout(500);
      await expect(a).toBeFocused(); await expect(p.locator('html')).toHaveAttribute('data-kb'); expect(Math.abs((await p.evaluate(() => scrollY)) - y), 'the page stays').toBeLessThan(2);
    });
    test('block cards: the header leaves on the way down, comes back on the way up, and stays off while a box is filled', async ({ page: p, baseURL }) => {
      await open(p, 'laser', '/laser?job=lj2', baseURL!); const head = p.locator('.lot-head'); await expect(head).toContainText(/26 pcs · [\d.]+ ct · avg \d{4} µm/); await expect(head).toContainText('Seed 500 µm');
      const y = () => head.evaluate((e) => e.getBoundingClientRect().bottom); const by = async (d: number) => { await p.evaluate((x) => window.scrollBy(0, x), d); await p.waitForTimeout(500); };
      const place = () => head.evaluate((e) => Math.round(e.nextElementSibling!.getBoundingClientRect().top + scrollY));   // what stands under it never moves in the page
      const at = await place(); await expect(head).not.toHaveAttribute('data-gone');
      await by(1500); await expect(head).toHaveAttribute('data-gone'); expect(await y(), 'off the screen').toBeLessThanOrEqual(0); await shot(p, 'head-away');
      await by(-10); await expect(head, 'a twitch does not bring it').toHaveAttribute('data-gone');
      await by(-60); await expect(head).not.toHaveAttribute('data-gone'); expect(await y()).toBeGreaterThan(60); await shot(p, 'head-back');
      const a = p.getByLabel('Piece 12 post-facing height (µm)', { exact: true }); await a.focus(); await expect(head).toHaveAttribute('data-gone'); await up(p); await p.keyboard.type('3100'); await seen(p, a, '3100'); await shot(p, 'cards');
      await by(-200); await expect(head, 'not while the keyboard is up').toHaveAttribute('data-gone'); expect(await y()).toBeLessThanOrEqual(0);
      await a.blur(); await up(p, false); await expect(head, 'closing the keyboard does not pop it in').toHaveAttribute('data-gone');
      await by(-60); await expect(head).not.toHaveAttribute('data-gone');
      await p.getByRole('button', { name: /done: go to the next block/ }).tap(); const z = p.getByLabel('Piece 13 pre-facing height (µm)', { exact: true }); await expect(z, 'the block after the one last typed in').toBeFocused(); await expect(head).toHaveAttribute('data-gone');
      expect(await place()).toBe(at); expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll').toBe(true);
    });
    test('the page moves only as far as the next box needs', async ({ page: p, baseURL }) => {
      await open(p, 'laser', '/laser?job=lj1', baseURL!); const box = (n: number) => p.getByLabel(`Piece ${n} post-facing height (µm)`); await box(1).focus(); await up(p);
      for (let n = 2; n <= 12; n++) { const before = await p.evaluate(() => scrollY); await box(n).focus(); await p.waitForTimeout(500); const moved = (await p.evaluate(() => scrollY)) - before; expect(Math.abs(moved), `to piece ${n}`).toBeLessThanOrEqual(70); await seen(p, box(n), await box(n).inputValue()); }
    });
    test('cycle result: the holder map stays above the keyboard from cell to cell', async ({ page: p, baseURL }) => {
      await open(p, 'supervisor', '/machine?code=PE23', baseURL!); const go = p.getByRole('button', { name: /make (the )?result|enter result/i }).first(); await go.click(); if (!(await p.getByLabel('Holder map').isVisible().catch(() => false))) await go.click({ timeout: 3000 }).catch(() => {}); const map = p.getByLabel('Holder map'); await expect(map).toBeVisible(); const n = await map.getByRole('button').count(); const box = p.locator('input[data-kb-center]'); await box.focus(); await up(p);
      for (const k of [1, 2, n]) { if (k === n) await map.getByRole('button').last().click(); await expect(box).toBeFocused(); await p.keyboard.type(`3.${k}`); await p.waitForTimeout(700); await seen(p, box, `3.${k}`); await expect(map.locator('[aria-current]')).toHaveAccessibleName(new RegExp(` ${k}(,|$)`));
        const m = (await map.boundingBox())!, b = (await box.boundingBox())!; expect(m.y, 'map cut off at the top').toBeGreaterThanOrEqual(0); expect(m.y + m.height, 'map above its box').toBeLessThanOrEqual(b.y); await shot(p, `result-${k}`); expect(m.y, 'map at the top').toBeLessThanOrEqual(16); if (k !== n) await box.press('Enter'); }
      await map.getByRole('button').first().click(); await box.fill('3.6'); await p.locator('.kb-on').getByRole('button', { name: 'Next →' }).tap(); await expect(map.locator('[aria-current]')).toHaveAccessibleName(/ 3(,|$)/); await expect(box, 'the keyboard stays').toBeFocused();   // the iPhone pad has no Enter
      await map.getByRole('button').last().click(); await box.press('Enter'); await expect(box).not.toBeFocused(); await up(p, false); await expect(p.locator('html')).not.toHaveAttribute('data-kb');
    });
  });
});

// the iPhone's number pad has no minus key (owner 29-12-2026): a reading that can be below zero keeps a ± beside its box
test('a chiller reading below zero can still be typed', async ({ page: p, baseURL }) => {
  await mockServer(p, baseURL!); await openAs(p, 'admin', 'light', '/utilities'); await p.getByRole('button', { name: 'Chiller', exact: true }).click();
  const ea = p.getByLabel('EA', { exact: true }); await expect(ea).toHaveValue('-10.4'); await ea.tap(); await p.keyboard.type('4.8'); await expect(ea).toHaveValue('4.8');
  await p.getByRole('button', { name: 'EA: minus' }).tap(); await expect(ea).toHaveValue('-4.8');
  await expect(p.getByRole('button', { name: 'Amps: minus' })).toHaveCount(0);
});

// live data that arrives while a reading is typed (owner 29-12-2026): nothing folds away, nothing typed is replaced
test.describe('reading while the machine starts to send', () => {
  for (const typed of [true, false]) test(typed ? 'a typed value stays in its box' : 'a box with the cursor in it does not fold', async ({ page: p, baseURL }) => {
    await p.clock.install(); await mockServer(p, baseURL!); let send = false;
    await p.route('**/rest/v1/rpc/telemetry_live', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      body: JSON.stringify(send ? [{ ...TELEMETRY[0], sample_at: new Date(Date.now() + 61_000).toISOString(), received_at: new Date(Date.now() + 61_000).toISOString() }] : []) }));
    await openAs(p, 'operator', 'light', '/machine?code=PE01&do=reading'); const temp = p.getByLabel(/^Temp/).first(); await temp.focus(); if (typed) await temp.fill('941');
    const card = p.getByRole('region', { name: 'Live parameters' }); await expect(card).toHaveCount(0);
    send = true; const asked = p.waitForResponse('**/rpc/telemetry_live'); await p.clock.fastForward(61_000); await asked; await p.waitForTimeout(500);
    await expect(temp).toBeFocused(); await expect(card).toHaveCount(0); if (typed) await expect(temp).toHaveValue('941');
    await temp.blur(); await p.clock.fastForward(2000);
    if (typed) { await expect(card).toHaveCount(0); await expect(temp).toHaveValue('941'); await p.getByRole('button', { name: 'Use live values again' }).click(); }
    await expect(card).toBeVisible();
  });
});

// Run Feed for the floor (27-12-2026): any run, read only; one tap on a photo sends it (phone) or saves it (computer)
test.describe('run feed and its photos', () => {
  const go = async (p: Page, role: MockRole, path: string, base: string) => { await mockServer(p, base); await openAs(p, role, 'light', path); };
  for (const role of ['operator', 'supervisor'] as const) test(`${role}: found from the board and from a stopped machine, nothing to change on it`, async ({ page: p, baseURL }) => {
    await go(p, role, '/machines', baseURL!); await p.getByRole('link', { name: /^PE09/ }).first().click(); await p.getByRole('dialog').getByRole('link', { name: /^Run Feed/ }).click(); await expect(p.getByRole('tabpanel', { name: 'Run Feed' })).toBeVisible();
    for (const t of ['Work on this machine', 'Add reading', 'Shut down', 'Floor screen', 'Correct']) await none(p, t); await none(p, /₹/);
    await p.goto('/machine?code=PE12'); await p.getByRole('button', { name: /^Run Feed/ }).click(); await expect(p).toHaveURL(/code=PE12/); await none(p, 'Work on this machine');
  });
  test('laser cannot open it', async ({ page: p, baseURL }) => { await go(p, 'laser', '/machine?code=PE09&do=feed', baseURL!); await expect(p.getByRole('heading', { name: 'Laser', exact: true })).toBeVisible(); await expect(p.getByRole('tabpanel', { name: 'Run Feed' })).toHaveCount(0); });
  type Sent = { sent: string[] };
  const phone = async (browser: Browser, baseURL: string, share = 'ok') => { const c = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); const p = await c.newPage();
    await p.addInitScript((how) => { const w = window as unknown as Sent; w.sent = []; let late = how === 'late'; navigator.canShare = () => true;
      navigator.share = async (d) => { if (late) { late = false; throw new DOMException('x', 'NotAllowedError'); } w.sent.push((d?.files ?? []).map((f) => `${Object.keys(d ?? {})} ${f.name} ${f.type} ${f.size}`).join('|')); }; }, share);
    await go(p, 'operator', '/machine?code=PE09&do=feed', baseURL); await p.getByRole('button', { name: /^Open PE09 Reading/ }).first().scrollIntoViewIfNeeded(); return { c, p, sent: () => p.evaluate(() => (window as unknown as Sent).sent) }; };
  test('phone: no share button on a small photo; in the viewer the ticked photos go in one message', async ({ browser, baseURL }) => {
    const { c, p, sent } = await phone(browser, baseURL!); await expect(p.getByRole('button', { name: /^Share/ })).toHaveCount(0); if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/feed.png` });
    await p.getByRole('button', { name: /^Open PE09 Reading/ }).first().tap(); const v = p.getByRole('dialog'); await v.getByRole('button', { name: /^Share · / }).tap(); const tray = v.getByRole('group', { name: 'Photos to share' }); const box = tray.getByRole('checkbox');
    await expect(box).toHaveCount(2); await expect(box.nth(0)).toBeChecked(); await expect(box.nth(1)).not.toBeChecked(); expect(await sent()).toEqual([]);
    await tray.getByRole('button', { name: 'Select all' }).tap(); await expect(box.nth(1)).toBeChecked(); await expect(tray.getByText('Ready to send')).toBeVisible(); if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/tray.png` });
    await tray.getByRole('button', { name: /^Share \(2\)/ }).tap(); await expect.poll(async () => (await sent()).length).toBe(1); const files = (await sent())[0].split('|'); expect(files).toHaveLength(2); expect(new Set(files.map((x) => x.split(' ')[1])).size).toBe(2);
    for (const x of files) expect(x).toMatch(/^files PE09-Reading-[\w-]+\.png image\/png \d{4,}$/);
    await tray.getByRole('button', { name: 'Clear all' }).tap(); await expect(tray.getByRole('button', { name: /^Share \(0\)/ })).toBeDisabled(); await box.nth(1).tap(); await tray.getByRole('button', { name: /^Share \(1\)/ }).tap(); await expect.poll(async () => (await sent()).length).toBe(2);
    await tray.getByRole('button', { name: 'Back' }).tap(); await expect(tray).toHaveCount(0); await expect(v).toBeVisible(); await c.close();
  });
  test('phone: a share sheet that came too late asks for one more tap', async ({ browser, baseURL }) => {
    const { c, p, sent } = await phone(browser, baseURL!, 'late'); await p.getByRole('button', { name: /^Open PE09 Reading/ }).first().tap(); const v = p.getByRole('dialog'); await v.getByRole('button', { name: /^Share · / }).tap();
    await v.getByRole('button', { name: /^Share \(1\)/ }).tap(); await v.getByRole('button', { name: /^Ready: tap to send/ }).tap(); await expect.poll(async () => (await sent()).length).toBe(1); await c.close();
  });
  /** real fingers: each step is where every finger is now (Playwright's own touch is one tap) */
  type Fingers = { x: number; y: number }[];
  const touch = async (p: Page) => { const s = await p.context().newCDPSession(p); const send = (type: string, f: Fingers) => s.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: f.map((q, id) => ({ ...q, id })) });
    return { down: (f: Fingers) => send('touchStart', f), move: async (from: Fingers, to: Fingers, n = 6) => { for (let k = 1; k <= n; k++) { await send('touchMove', from.map((a, i) => ({ x: a.x + ((to[i].x - a.x) * k) / n, y: a.y + ((to[i].y - a.y) * k) / n }))); await p.waitForTimeout(16); } }, up: () => send('touchEnd', []) }; };
  test('phone: the viewer fills the screen; swipe, zoom, pan, one tap and a pull down', async ({ browser, baseURL }) => {
    const { c, p } = await phone(browser, baseURL!); const theme = () => p.evaluate(() => [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.getAttribute('content')));
    const was = await theme(); expect(was).not.toContain('#000000');
    await p.getByRole('button', { name: /^Open PE09 Reading/ }).first().tap(); expect(await theme()).toEqual(was.map(() => '#000000')); const v = p.getByRole('dialog'), t = await touch(p); const at = (x: number, y: number) => [{ x, y }]; const shot = async (n: string) => { if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/viewer-${n}.png` }); };
    expect(await v.boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 }); expect(await v.evaluate((x) => getComputedStyle(x).backgroundColor)).toBe('rgb(0, 0, 0)'); await expect(v.getByText('1 / 2')).toBeVisible(); await expect(v.getByRole('button', { name: /^Share/ })).toBeVisible(); await shot('open');
    const mid = v.locator('[data-photo-stage] div:not([aria-hidden]) > img'), box = async () => (await mid.boundingBox())!;
    // sideways: with the finger, back when short, on when past 20 %
    await t.down(at(300, 400)); await t.move(at(300, 400), at(250, 402)); expect((await box()).x).toBeCloseTo(-50, 0); await p.waitForTimeout(120); await t.up(); await p.waitForTimeout(600); await expect(v.getByText('1 / 2')).toBeVisible(); expect((await box()).x).toBe(0);
    await t.down(at(300, 400)); await t.move(at(300, 400), at(190, 402)); await shot('swipe'); await p.waitForTimeout(120); await t.up(); await expect(v.getByText('2 / 2')).toBeVisible(); expect((await box()).x).toBe(0);
    await t.down(at(100, 400)); await t.move(at(100, 400), at(170, 400), 3); await t.up(); await expect(v.getByText('1 / 2')).toBeVisible();   // a flick
    // on a touch screen no arrows lie over the photo
    await expect(v.getByRole('button', { name: /^(Next|Previous) photo$/ })).toHaveCount(0);
    // the first photo is an end: a long drag the other way gives a little and springs back
    await t.down(at(60, 400)); await t.move(at(60, 400), at(360, 400)); const held = (await box()).x; expect(held).toBeGreaterThan(40); expect(held).toBeLessThan(200); await t.up(); await expect.poll(async () => (await box()).x).toBe(0); await expect(v.getByText('1 / 2')).toBeVisible();
    // one tap hides the bars, one more shows them
    const bars = async () => Number(await v.getByRole('button', { name: 'Close photo' }).evaluate((x) => getComputedStyle(x.parentElement!).opacity)); await p.touchscreen.tap(195, 300); await expect.poll(bars).toBe(0); await shot('bare'); await p.waitForTimeout(300); await p.touchscreen.tap(195, 300); await expect.poll(bars).toBe(1); await p.waitForTimeout(300);
    // two taps: 2.5× there, arrows away; a drag pans to the photo's edge and no further, it does not change the photo; two taps: back
    await p.touchscreen.tap(195, 420); await p.touchscreen.tap(195, 420); await expect.poll(async () => Math.round((await box()).width)).toBe(975); await shot('zoomed');
    await t.down(at(20, 420)); await t.move(at(20, 420), at(380, 420)); expect((await box()).x, 'past the edge while held').toBeGreaterThan(5); await p.waitForTimeout(120); await t.up(); await expect.poll(async () => (await box()).x).toBeCloseTo(0, 0); await expect(v.getByText('1 / 2')).toBeVisible();
    // a flick goes on after the finger has left, and stops at the other edge
    await t.down(at(300, 420)); await t.move(at(300, 420), at(150, 420), 3); const left = (await box()).x; await t.up(); await p.waitForTimeout(100); expect((await box()).x).toBeLessThan(left - 20); await expect.poll(async () => (await box()).x + (await box()).width, { timeout: 4000 }).toBeCloseTo(390, 0);
    await v.getByRole('button', { name: 'Back to 1×' }).tap(); await expect.poll(async () => (await box()).width).toBe(390);
    // two fingers: 3× and at most 5×, around their middle
    const a = [{ x: 175, y: 422 }, { x: 215, y: 422 }]; await t.down(a); await t.move(a, [{ x: 135, y: 422 }, { x: 255, y: 422 }]); expect((await box()).width).toBeCloseTo(1170, -1); const b0 = await box(); expect(b0.x + b0.width / 2).toBeCloseTo(195, 0); await t.move([{ x: 135, y: 422 }, { x: 255, y: 422 }], [{ x: 5, y: 422 }, { x: 385, y: 422 }]); const past = (await box()).width; expect(past, 'a little past 5× while held').toBeGreaterThan(1960); expect(past).toBeLessThan(2540); await t.up(); await expect.poll(async () => Math.round((await box()).width)).toBe(1950);
    await v.getByRole('button', { name: 'Back to 1×' }).tap(); await expect.poll(async () => (await box()).width).toBe(390);
    await t.down([{ x: 100, y: 422 }, { x: 290, y: 422 }]); await t.move([{ x: 100, y: 422 }, { x: 290, y: 422 }], [{ x: 175, y: 422 }, { x: 215, y: 422 }]); expect((await box()).width, 'a little under 1× while held').toBeLessThan(380); expect((await box()).width).toBeGreaterThan(290); await t.up(); await expect.poll(async () => (await box()).width).toBe(390);
    // Info: swipe up, the panel comes and the photo moves up; a pull down on the photo, a tap or ✕ puts it away
    const info = v.getByRole('region', { name: 'Photo info' }), top = async () => (await info.boundingBox())?.y ?? 844, middle = async () => (await box()).y + (await box()).height / 2;
    await t.down(at(195, 500)); await t.move(at(195, 500), at(197, 200)); await t.up(); await expect.poll(async () => Math.round(await top())).toBe(371); await expect.poll(async () => Math.round(await middle())).toBeLessThan(200);
    await expect(info).toContainText('PE09'); await expect(info).toContainText(/Photo size|Preview size/); await expect(info.getByText('Taken')).toBeVisible(); await shot('info');
    await t.down(at(195, 150)); await t.move(at(195, 150), at(197, 420)); await t.up(); await expect.poll(async () => Math.round(await middle())).toBe(422); await expect(v).toBeVisible(); await expect(info).toHaveCount(0);
    const i = v.getByRole('button', { name: 'Photo details' }); await i.tap(); await expect.poll(async () => Math.round(await top())).toBe(371); await p.touchscreen.tap(195, 150); await expect.poll(async () => Math.round(await middle())).toBe(422);
    await i.tap(); await expect.poll(async () => Math.round(await top())).toBe(371); await t.down(at(195, 400)); await t.move(at(195, 400), at(195, 640)); await t.up(); await expect(info).toHaveCount(0); await expect(v).toBeVisible();
    await i.tap(); await info.getByRole('button', { name: 'Close info' }).tap(); await expect(info).toHaveCount(0); await p.waitForTimeout(600);
    // down: a short pull springs back, a long one closes
    await t.down(at(195, 300)); await t.move(at(195, 300), at(225, 370)); const pulled = await box(); expect(pulled.width).toBeLessThan(385); expect(pulled.x + pulled.width / 2).toBeCloseTo(225, 0); expect(pulled.y + pulled.height / 2).toBeCloseTo(492, 0); await p.waitForTimeout(120); await t.up(); await expect.poll(async () => (await box()).y).toBe(0); expect((await box()).width).toBe(390);
    await t.down(at(195, 300)); await t.move(at(195, 300), at(197, 520)); await shot('pull'); await t.up(); await expect(v).toHaveCount(0); expect(await theme(), 'the bar colour is back').toEqual(was); await c.close();
  });
  test('phone: the cropper zooms with two fingers and saves exactly what the box shows', async ({ browser, baseURL }) => {
    const c = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); const p = await c.newPage(); await go(p, 'supervisor', '/batches?make=1', baseURL!);
    const buffer = Buffer.from(await p.evaluate(() => { const k = document.createElement('canvas'); k.width = 1200; k.height = 900; const g = k.getContext('2d')!; g.fillStyle = '#446'; g.fillRect(0, 0, 1200, 900); g.fillStyle = '#c33'; g.fillRect(0, 0, 600, 450); return k.toDataURL('image/png').split(',')[1]; }), 'base64');
    const made = () => p.evaluate(() => (window as unknown as { made: string[] }).made); await p.evaluate(() => { const w = window as unknown as { made: string[] }; w.made = []; const was = HTMLCanvasElement.prototype.toBlob; HTMLCanvasElement.prototype.toBlob = function (...a) { w.made.push(`${this.width}x${this.height}`); return was.apply(this, a); }; });
    await p.locator('main input[type=file][accept^="image"]:not([capture])').first().setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer }); const d = p.getByRole('dialog', { name: 'Crop photo' }), im = d.getByAltText('Photo to crop'), rect = d.locator('[data-crop-rect]'); await expect(im).toBeVisible(); const t = await touch(p); const box = async (l = im) => (await l.boundingBox())!;
    const b = await box(), m = { x: b.x + b.width / 2, y: b.y + b.height / 2 }; const two = (r: number, dx = 0, dy = 0) => [{ x: m.x - r + dx, y: m.y + dy }, { x: m.x + r + dx, y: m.y + dy }]; await expect(d.getByRole('button', { name: 'Back to 1×' })).toHaveCount(0);
    // one finger on the photo, then the second: a pinch, and the crop box stays as it was; the fingers also carry the photo to its corner
    await t.down(two(40)); await t.move(two(40), two(80)); expect((await box()).width).toBeCloseTo(b.width * 2, 0); await t.move(two(80), two(80, 188, 170)); await t.up(); const z = await box(), r0 = await box(rect); expect(r0.width).toBeCloseTo(z.width, 0); expect(z.x).toBeGreaterThanOrEqual(19); await expect(d.getByRole('button', { name: 'Reset' })).toHaveCount(0);
    // the corner handle: 60 screen px at 2× is half as much of the photo
    const from = [{ x: z.x + 4, y: z.y + 4 }], to = [{ x: z.x + 64, y: z.y + 64 }]; await t.down(from); await t.move(from, to); await t.up(); const r1 = await box(rect); expect(r1.x - r0.x).toBeCloseTo(60, 0); expect(r1.y - r0.y).toBeCloseTo(60, 0); if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/crop-zoomed.png` });
    const want = { w: 1200 * (1 - 60 / z.width), h: 900 * (1 - 60 / z.height) }; await d.getByRole('button', { name: 'Back to 1×' }).tap(); expect((await box()).width).toBeCloseTo(b.width, 0); expect((await box(rect)).x - b.x).toBeCloseTo(30, 0);
    await d.getByRole('button', { name: 'Save photo' }).tap(); await expect(d).toHaveCount(0); const [w, h] = (await made())[0].split('x').map(Number); expect(Math.abs(w - want.w)).toBeLessThanOrEqual(3); expect(Math.abs(h - want.h)).toBeLessThanOrEqual(3); await c.close();
  });
  test('computer: arrows, ⓘ and the same button saves the files', async ({ browser, baseURL }) => {
    const c = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false, acceptDownloads: true }); const p = await c.newPage(); await go(p, 'admin', '/machine?code=PE09', baseURL!); await p.getByRole('button', { name: /^Open PE09 Reading/ }).first().click(); const v = p.getByRole('dialog'); await expect(v.getByRole('button', { name: 'Next photo' })).toBeVisible(); await expect(v.getByRole('button', { name: 'Previous photo' })).toHaveCount(0); await v.getByRole('button', { name: 'Photo details' }).click(); await expect(v.getByRole('region', { name: 'Photo info' })).toContainText('PE09'); await p.keyboard.press('Escape'); await expect(v.getByRole('region', { name: 'Photo info' })).toHaveCount(0); await expect(v).toBeVisible(); await v.getByRole('button', { name: /^Download · / }).click();
    await v.getByRole('button', { name: 'Select all' }).click(); const names: string[] = []; p.on('download', (d) => names.push(d.suggestedFilename())); await v.getByRole('button', { name: /^Download \(2\)/ }).click(); await expect.poll(() => names.length).toBe(2);
    expect(new Set(names).size).toBe(2); for (const n of names) expect(n).toMatch(/^PE09-Reading-.*\.png$/); await c.close();
  });
});

// one measurement standard (0184, 27-12-2026): heights filled in and checked, one compulsory total, a packet opened for a part of it
test.describe('make a batch from a part of a packet', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const pick = async (p: Page, base: string) => { await mockServer(p, base); await openAs(p, 'supervisor', 'light', '/batches?make=1'); const pieces = p.getByRole('region', { name: 'Pieces', exact: true }), q = pieces.getByRole('searchbox');
    await q.fill('PKT-36'); await pieces.getByRole('button', { name: 'Pieces', exact: true }).first().click(); for (let k = 0; k < 2; k++) await pieces.getByRole('button', { name: /^Add B/ }).first().click(); };
  test('height, total and what stays in the packet', async ({ page: p, baseURL }) => {
    await pick(p, baseURL!); const h = p.getByLabel(/^Piece \d+ height \(mm\)$/).first(); const save = p.getByRole('button', { name: /^Save batch \(2 pcs\)/ }); await expect(h).not.toHaveValue(''); await expect(p.getByLabel(/^Piece \d+ (length|width|weight)/)).toHaveCount(0); await photo(p); const alert = p.getByRole('alert');
    await h.fill(''); await save.click(); await expect(alert.filter({ hasText: 'Enter the height of piece' })).toBeVisible(); await h.fill('3240'); await save.click(); await expect(alert.filter({ hasText: 'cannot be right' })).toBeVisible(); await h.fill('3.11');
    await save.click(); await expect(alert.filter({ hasText: 'Weigh all the pieces together' })).toBeVisible(); await p.getByLabel('Total Starting Weight (ct)').fill('2.8');
    const left = p.getByRole('group', { name: /^Left in / }); await expect(left).toHaveCount(1); await expect(left).toContainText('6 stay'); const box = left.getByLabel(/ remaining weight \(ct\)$/); await box.fill('900'); await expect(left.getByRole('alert')).toContainText('the whole packet was'); await box.fill('9.4'); await expect(left).toContainText('Taken out:');
    if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/part-packet.png`, fullPage: true }); await save.click(); await pin(p); await expect.poll(() => lastSaved('batch.load')).toMatchObject({ heights_checked: true, total_weight: 2.8, packets: [{ box_no: 'PKT-36', left_ct: 9.4 }] });
    const x = lastSaved('batch.load'); expect(x.packets[0].left).toHaveLength(6); expect(x.cells.map((c: { start_height: number }) => c.start_height)).toContain(3.11);
  });
  test('one piece more: the reading is asked again; left empty nothing is sent', async ({ page: p, baseURL }) => {
    await pick(p, baseURL!); const left = p.getByRole('group', { name: /^Left in / }); await left.getByLabel(/ remaining weight \(ct\)$/).fill('9.4'); await p.getByRole('region', { name: 'Pieces', exact: true }).getByRole('button', { name: /^Add B/ }).first().click();
    await expect(left).toContainText('5 stay'); await expect(left.getByLabel(/ remaining weight \(ct\)$/)).toHaveValue(''); await expect(left).toContainText('weigh the packet again'); await photo(p); await p.getByLabel('Total Starting Weight (ct)').fill('4.2'); await p.getByRole('button', { name: /^Save batch/ }).click(); await pin(p); await expect.poll(() => lastSaved('batch.load')).toBeTruthy(); expect(lastSaved('batch.load').packets).toBeUndefined();
  });
});

// 0206: one Make a batch; more than half from one batch and cycle = its next cycle
for (const theme of ['light', 'dark'] as const) test.describe(`make a batch, next cycle ${theme}`, () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const open = async (p: Page, base: string) => { await mockServer(p, base); await openAs(p, 'supervisor', theme, '/batches?make=1'); return p.getByRole('region', { name: 'Pieces', exact: true }); };
  const shot = async (p: Page, name: string) => { if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/${name}-${theme}.png`, fullPage: true });
    await p.waitForFunction(() => document.getAnimations().every((x) => x.playState !== 'running' || x.effect?.getComputedTiming().endTime === Infinity));
    expect(((await p.evaluate(CONTRAST)) as { k: number; t: string }[]).map((x) => `${x.k}:1 ${x.t}`), 'text under 3:1').toEqual([]); expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0); };
  test('the polished batch is offered first; one tap continues it, one save', async ({ page: p, baseURL }) => {
    const r = await open(p, baseURL!); await expect(p.getByRole('tab')).toHaveCount(0); await expect(r.getByRole('article').first()).toContainText(/DEC|NOV|OCT/); await expect(r.getByRole('article').first()).toContainText('C2');
    await expect(r.getByRole('article')).toHaveCount(3); await r.getByRole('button', { name: /^Show more/ }).click(); await expect(r.getByRole('button', { name: 'Show less' })).toBeVisible(); await r.getByRole('button', { name: 'Show less' }).click(); await shot(p, 'make-next-list'); await r.getByRole('article').first().getByRole('button', { name: /^Add all 26/ }).click(); const banner = p.getByRole('region', { name: 'Continuation' });
    await expect(banner).toContainText(/Continues .*C2 → C3/); await expect(banner).toContainText('26 of 26 pcs from C2'); await expect(p.getByLabel('Total Starting Weight (ct)')).toHaveValue('224.4'); await photo(p); await shot(p, 'make-next-full');
    await p.getByRole('button', { name: /^Save cycle 3 \(26 pcs\)/ }).click(); await pin(p); await expect.poll(() => lastSaved('batch.next')).toMatchObject({ batch_id: 'b14', total_weight: 224.4, hold: [], add: [], holder_size: 80, layout: { size: 10 } }); expect(lastSaved('batch.next').cells).toHaveLength(26); expect(lastSaved('batch.next').layout.rows.length).toBeGreaterThan(0);   // sent even unchanged: old stock has no rows saved
  });
  test('a piece left back is asked OK or REJECT and its own ct', async ({ page: p, baseURL }) => {
    const r = await open(p, baseURL!); await r.getByRole('article').first().getByRole('button', { name: /^Add all 26/ }).click(); await photo(p);
    await p.getByRole('group', { name: 'Batch grid' }).getByRole('button', { name: /^Place 1:/ }).click(); await p.getByRole('button', { name: 'Take out', exact: true }).click();
    const left = p.getByRole('region', { name: 'Left back' }); await expect(left).toContainText('Left back from C2 · 1 pc'); await expect(p.getByRole('region', { name: 'Continuation' })).toContainText('25 of 25 pcs');
    const save = p.getByRole('button', { name: /^Save cycle 3 \(25 pcs\)/ }), alert = p.getByRole('alert'); await p.getByLabel('Total Starting Weight (ct)').fill('216');
    await save.click(); await expect(alert.filter({ hasText: 'tap OK or REJECT' })).toBeVisible(); await left.getByRole('button', { name: 'REJECT' }).click(); await left.getByLabel(/^Hold reason piece/).fill('crack');
    await save.click(); await expect(alert.filter({ hasText: 'weigh it on its own' })).toBeVisible(); await left.getByLabel(/^Held piece \d+ own weight/).fill('8.4'); await shot(p, 'make-next-left');
    await save.click(); await pin(p); await expect.poll(() => lastSaved('batch.next')).toMatchObject({ batch_id: 'b14', hold: [{ reason: 'REJECT · crack', weight: 8.4 }] });
  });
  test('a top-up from a packet: still the next cycle, the added piece is sent with every place', async ({ page: p, baseURL }) => {
    const r = await open(p, baseURL!); await r.getByRole('article').first().getByRole('button', { name: /^Add all 26/ }).click(); await photo(p);
    await expect(r.getByRole('article')).toHaveCount(0); await r.getByRole('button', { name: '+ Add / top up pieces' }).click(); await r.getByRole('searchbox').fill('PKT-36'); await expect(r.getByRole('article').first()).toContainText('PE02 · OCT 03 · C2'); await expect(r.getByRole('article').first()).toContainText('PKT-36'); await r.getByRole('button', { name: 'Pieces', exact: true }).first().click(); await r.getByRole('button', { name: /^Add B/ }).first().click();
    const banner = p.getByRole('region', { name: 'Continuation' }); await expect(banner).toContainText('26 of 27 pcs from C2 · +1 added'); await p.getByLabel('Total Starting Weight (ct)').fill('226'); await p.getByLabel(/^Piece \d+ height \(mm\)$/).first().fill('2.21');
    await p.getByRole('button', { name: /^Save cycle 3 \(27 pcs\)/ }).click(); await pin(p); await expect.poll(() => lastSaved('batch.next')).toBeTruthy(); const x = lastSaved('batch.next'); expect(x.add).toHaveLength(1); expect(x.cells).toHaveLength(27); expect(x.hold).toEqual([]);
  });
  test('“Start as new batch” and “Direct from cycle”', async ({ page: p, baseURL }) => {
    const r = await open(p, baseURL!); await r.getByRole('button', { name: /^Direct from cycle/ }).click(); await expect(r.getByRole('article').first()).toContainText('direct from cycle'); await shot(p, 'make-next-direct');
    await r.getByRole('article').first().getByRole('button', { name: /^Add all/ }).click(); const banner = p.getByRole('region', { name: 'Continuation' }); await expect(banner).toContainText('→ C3');
    await banner.getByRole('button', { name: 'Start as new batch' }).click(); await expect(banner).toContainText('New batch (C1)'); await expect(p.getByRole('button', { name: /^Save batch/ })).toBeVisible();
  });
});

// a set point of 0 (0198): flowing gas is an alert on the board and on the machine; nothing flowing shows nowhere
for (const [size, use] of Object.entries(SIZES)) test.describe(`${size} recipe`, () => {
  test.use(use);
  for (const theme of ['light', 'dark'] as const) for (const [name, gas_check, shown] of [
    ['leak', { h2: { diff: 0, status: 'ok' }, co2: { status: 'alert' }, ar: { status: 'off' } }, ['Recipe: k1', 'CO2 Alert, flowing']],
    ['healthy', { h2: { diff: 0, status: 'ok' }, ch4: { diff: 4.2, status: 'drift' }, co2: { status: 'off' }, ar: { status: 'off' } }, ['Recipe: k1']],
  ] as const) test(`recipe tile ${name} ${theme}`, async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!);
    await p.route('**/rest/v1/rpc/telemetry_live', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify([{ machine_id: FLOOR.machines[0].id, code: 'PE01', sample_at: new Date().toISOString(), received_at: new Date().toISOString(), alarms_now: [], detected_recipe: 'k1', gas_check }]) }));
    await openAs(p, 'supervisor', theme, '/machines'); await tileCheck(p.getByRole('link', { name: /^PE01,/ }), ...shown);
    if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/recipe-tile-${name}-${size}-${theme}.png` });
    await p.waitForFunction(() => document.getAnimations().every((x) => x.playState !== 'running' || x.effect?.getComputedTiming().endTime === Infinity));   // a card still fading in reads paler than it is
    expect(((await p.evaluate(CONTRAST)) as { k: number; t: string }[]).map((x) => `${x.k}:1 ${x.t}`), 'text under 3:1').toEqual([]);
  });
});

// heard from the PLC (passive capture): floor staff see the gas inlet pressures, out of limits in red, and the set pressures
for (const theme of ['light', 'dark'] as const) test.describe(`telemetry plc ${theme}`, () => {
  test.use(SIZES.phone);
  test('inlet pressures and set points on the machine card', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!);
    await p.route('**/rest/v1/rpc/telemetry_live', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify([{ machine_id: FLOOR.machines[0].id, code: 'PE01', sample_at: new Date().toISOString(), received_at: new Date().toISOString(), alarms_now: [], temperature_c: 982, fp_w: 7308, rp_w: 360, pres_chamber_torr: 95, pres_plenum_torr: 40,
        water: { pres_chamber_sp: 95, pres_plenum_sp: 40, h2_inlet_psia: 38.75, ch4_inlet_psia: 204, n2_inlet_psia: 48.75, co2_inlet_psia: 51.5, ar_inlet_psia: 70 } }]) }));
    await openAs(p, 'operator', theme, '/machine?code=PE01'); const c = p.getByRole('region', { name: 'Live telemetry' });
    await expect(c.getByText('Set 95 · Plenum set 40')).toBeVisible();
    const inlet = c.getByRole('list', { name: 'Gas inlet pressures' }); await expect(inlet).toContainText('CH4204 HI'); await expect(inlet.getByRole('listitem')).toHaveCount(5);
    if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/telemetry-plc-${theme}.png`, fullPage: true });
    await p.waitForFunction(() => document.getAnimations().every((x) => x.playState !== 'running' || x.effect?.getComputedTiming().endTime === Infinity));
    expect(((await p.evaluate(CONTRAST)) as { k: number; t: string }[]).map((x) => `${x.k}:1 ${x.t}`), 'text under 3:1').toEqual([]);
  });
});

// the gun on a computer (27-12-2026): the first pull lands in the field without a click, and one scan is one packet
test.describe('barcode gun', () => {
  test.use(SIZES.desktop);
  const gun = async (p: Page, code: string) => { await p.keyboard.type(code, { delay: 5 }); };
  test('scan page: at once, after a click elsewhere, and by the Scan button', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await openAs(p, 'supervisor', 'light', '/scan'); const f = p.getByLabel('Code', { exact: true }); await expect(f).toBeFocused();
    await p.evaluate(() => (document.activeElement as HTMLElement).blur()); await gun(p, 'PKT-43'); await expect(f).toHaveValue('PKT-43'); await p.evaluate(() => (document.activeElement as HTMLElement).blur()); await p.getByRole('banner').getByRole('link', { name: 'Scan', exact: true }).click(); await expect(f).toBeFocused(); await none(p, /No camera here/);
  });
  test('make a batch: a laser box is not offered, the Rejection Box only as a confirmed trial run (0190)', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await p.route('**/rest/v1/rpc/floor_pieces', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(picksWith(['PKT-2', 'PKT-21'])) }));
    await openAs(p, 'supervisor', 'light', '/batches?make=1'); const pieces = p.getByRole('region', { name: 'Pieces', exact: true }), f = pieces.getByRole('searchbox'); await text(p, /6 pieces are in a laser box and not offered/);
    await pieces.getByRole('button', { name: /Scan/ }).first().click(); await gun(p, 'PKT-21'); await p.keyboard.press('Enter'); await expect(f).toBeVisible(); await text(p, 'Trial run (from Rejection Box)');
    await pieces.getByRole('button', { name: /Add all/ }).first().click(); const ask = p.getByRole('alertdialog', { name: 'Trial run (from Rejection Box)' }); await ask.getByRole('button', { name: /for a trial run/ }).click(); await expect(p.getByRole('note').filter({ hasText: /^Trial run \(from Rejection Box\) · piece/ })).toBeVisible();
  });
  test('make a batch: the whole packet from one scan, short code or old long one', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await openAs(p, 'supervisor', 'light', '/batches?make=1'); const pieces = p.getByRole('region', { name: 'Pieces', exact: true }), f = pieces.getByRole('searchbox'); await expect(f).toBeVisible();
    await pieces.getByRole('button', { name: /Scan/ }).first().click(); await none(p, /No camera here/); await text(p, /Ready for (the )?barcode gun/); await expect(f).toBeFocused();
    await gun(p, 'https://pearllgd.com/scan?c=PEARLBOX%7CPKT-36%7CPKT-36'); await p.keyboard.press('Enter'); await pieces.getByRole('button', { name: /Add all/ }).first().click(); await text(p, /8 pcs/);
  });
});

test('daily sheet: a shut-down run is counted as shut down, not as running', async ({ page: p, baseURL }) => {
  await mockServer(p, baseURL!); await openAs(p, 'admin', 'light', '/machines/print');
  const shut = FLOOR.machines.filter((x) => x.state === 'operational' && x.cycle?.shutdown_at).length;
  const running = FLOOR.machines.filter((x) => x.state === 'operational' && x.cycle && !x.cycle.shutdown_at).length;
  expect(shut).toBeGreaterThan(0);
  await text(p, new RegExp(`Running ${running} · Shut down ${shut} · Startup/Prep`));
});

for (const [size, use] of Object.entries(SIZES)) test.describe(size, () => {
  test.use({ ...use, deviceScaleFactor: Number(process.env.E2E_SCALE ?? 1) });
  for (const theme of ['light', 'dark'] as const) for (const s of SCREENS) test(`${s.name} ${theme}${s.dm ? ' @dark-mode' : ''}`, async ({ page, baseURL }) => {
    const broken: string[] = []; page.on('pageerror', (e) => broken.push(e.message));
    await mockServer(page, baseURL!); Object.assign(LOCK, s.lock); await openAs(page, s.role, theme, s.path); await s.act?.(page); await page.waitForTimeout(400);
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${s.name}-${size}-${theme}.png`, fullPage: !s.here });
    expect(broken).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'the page is wider than the screen').toBeLessThanOrEqual(0);
    // a sheet that is still fading in reads paler than it is
    await page.waitForFunction(() => document.getAnimations().every((x) => x.playState !== 'running' || x.effect?.getComputedTiming().endTime === Infinity));
    expect(((await page.evaluate(CONTRAST)) as { k: number; t: string }[]).map((x) => `${x.k}:1 ${x.t}`), 'text under 3:1').toEqual([]);
  });
});

test.describe('issue to polish: a batch the laser gave back in part', () => {
  test.use(SIZES.phone);
  /** P1038: 21 of 30 back in PKT-53-A, 9 still at the laser in PKT-53 (31-12-2026) */
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) });
  const lot = (id: string, ct: number, pcs: number) => ({ id, ct, pcs, part: ct / pcs }); const nos = Array.from({ length: 30 }, (_, k) => k + 1);
  const pkt = (id: string, no: string, ns: number[], status: string, l: object) => ({ id, box_no: no, name: null, location: null, note: null, purpose: 'packet', in_box_no: null, seeds: [],
    items: ns.map((n) => ({ id: `x${n}`, type: 'block', cell: n, no: `B${20856 + n}`, code: null, weight: null, pcs: 1, height: 2.2, color: null, status, run: 'OCT01-26', machine: 'PE17', ended: null, hold: null, lot: l })) });
  const open = async (p: Page, base: string, theme: 'light' | 'dark', path: string) => { await mockServer(p, base);
    const b = { ...FLOOR.batches[1], id: 'b1038', batch_no: 'P1038', ident_machine: 'PE17', ident_run: 'OCT01-26', total_pieces: 30, weight_now: 97.3, now_heights: Object.fromEntries(nos.map((n) => [n, n > 21 ? 3.2 : 2.2])), cells: nos.map((n) => ({ id: `c${n}`, cell_no: n, row: 1, col: n, piece_type: 'block', piece_id: `x${n}`, piece_no: `B${20856 + n}` })),
      last_cycle: { ...FLOOR.batches[1].last_cycle, output: 'pieces', chocolate: null, final_heights: null }, route: { after_cycle: 2, at: 'laser', polish_job: null, steps: [{ dept: 'laser', what: 'Same Ht Facing · 30 pcs', job_no: 'LJ/0068', out_at: new Date().toISOString(), back_at: null, mode: 'pieces' }] } };
    await p.route('**/rpc/floor_snapshot', (r) => r.fulfill(json({ ...FLOOR, batches: [...FLOOR.batches, b] })));
    await p.route('**/rpc/laser_snapshot', (r) => r.fulfill(json({ server_time: new Date().toISOString(), operators: [], parties: [], chocolates: [], locations: [], alert_hours: 24, bands: [], colors: [], stress: [],
      pending: [{ id: 'lj68', job_no: 'LJ/0068', operation: 'facing', status: 'partly_received', issued_at: new Date().toISOString(), to: 'Test Laser', outside: false, challan_no: null, input_weight: null, inputs: nos.map((n) => ({ id: `i${n}`, piece_type: 'block', piece_id: `x${n}`, piece_no: `B${20856 + n}`, code: null, status: n > 21 ? 'pending' : 'received', weight: null, length: null, width: null, height: 3.2, has_seed: false, seed: null, batch_no: 'P1038', cells: null })) }] })));
    await p.route('**/rpc/box_board', (r) => r.fulfill(json([pkt('k53', 'PKT-53', nos.slice(21), 'at_laser', lot('a', 106.015, 30)), pkt('k53a', 'PKT-53-A', nos.slice(0, 21), 'in_batch', lot('b', 65.495, 21))])));
    await openAs(p, 'supervisor', theme, path); };
  const readable = async (p: Page) => expect(((await p.evaluate(CONTRAST)) as { k: number; t: string }[]).map((x) => `${x.k}:1 ${x.t}`), 'text under 3:1').toEqual([]);
  const shot = async (p: Page, name: string) => { if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png`, fullPage: true }); };

  for (const theme of ['light', 'dark'] as const) test(`by the packet and by the batch ${theme === 'dark' ? '@dark-mode' : ''}`, async ({ page: p, baseURL }) => {
    await open(p, baseURL!, theme, '/polish?issue'); const search = p.getByLabel('Search pieces'); const found = p.getByRole('list', { name: 'Packets found' });
    await search.fill('PKT-53'); await expect(found.getByText('Nothing to issue: 9 pieces are at laser.')).toBeVisible(); await expect(found.getByRole('button', { name: 'Pick all 21 pcs' })).toBeVisible(); await none(p, /in a batch on a machine/); await readable(p); await shot(p, `polish-part-packet-${theme}`);
    await found.getByRole('button', { name: 'Pick all 21 pcs' }).click(); await text(p, /^21 pcs · 65\.50 ct/); await expect(p.getByRole('list', { name: 'Pieces to polish' }).getByRole('listitem')).toHaveCount(21);
    await p.getByLabel('Given to').selectOption({ index: 1 }); await p.getByRole('button', { name: /^Send 21 pcs to polish/ }).click(); await typePin(p); await p.waitForTimeout(300); if (await p.locator('#pin-input').isVisible()) await typePin(p);
    await expect.poll(() => lastSaved('polish.issue')).toMatchObject({ batch_id: 'b1038', cells: nos.slice(0, 21), count: 21 });
  });
  test('the batch row and the packet page', async ({ page: p, baseURL }) => {
    await open(p, baseURL!, 'light', '/polish?issue'); const row = p.getByRole('button', { name: /21 pcs ready · 9 still at laser/ });
    const fold = p.getByRole('button', { name: /^Waiting for polish · add a whole batch/ }); if ((await fold.getAttribute('aria-expanded')) === 'false') await fold.click();
    await expect(row).toContainText('65.50 ct'); await shot(p, 'polish-part-row'); await row.click(); await text(p, /^21 pcs · 65\.50 ct/);
    await p.goto('/polish?packet=k53a'); await text(p, /21 pcs added/);
  });
});

// 01-01-2027, as live: PKT-3 wholly at an outside laser (126.73 ct on the scale, 128.58 on record), PKT-53 emptied by a split. Neither lies in BOX-1
test.describe('issued pieces are not in the Vault box', () => {
  test.use(SIZES.phone);
  const at = new Date(Date.now() - 20 * 3_600_000).toISOString();
  const piece = (i: number, o: object) => ({ id: `ob${i}`, type: 'block', cell: i, no: `B${20770 + i}`, code: null, weight: 21.429, pcs: 1, height: 4, length: 10, width: 10, color: null, status: 'available', run: 'JUN02', machine: 'PE01', ended: at, hold: null, ...o });
  const bx = (box_no: string, o: object) => ({ id: box_no, box_no, name: null, location: 'Lab Office', note: null, purpose: 'packet', auto_fill: false, in_box_id: 'BOX-1', in_box_no: 'BOX-1', created_at: at, items: [] as object[], seeds: [], ...o });
  const out = Array.from({ length: 6 }, (_, i) => piece(i + 2, { status: 'at_laser', weight: i === 5 ? 21.43 : 21.429 }));
  const boards = [bx('BOX-1', { name: 'Hold for Laser', role: 'hold_laser', purpose: 'laser', in_box_id: null, in_box_no: null }),
    bx('PKT-3', { name: 'PK · PE01-JUN02', items: out }), bx('PKT-4', { name: 'PK · PE01-JUN02', items: [piece(20, { status: 'finished' })] }),
    bx('PKT-53', { name: 'PE17 OCT01-26 (30 pcs)' }), bx('PKT-53-A', { in_box_id: null, in_box_no: null, items: [piece(30, { status: 'in_batch', run: 'OCT01', machine: 'PE17' })] })];
  const job = { id: 'lj72', job_no: 'LJ/0072', operation: 'pkt', status: 'issued', issued_at: at, to: 'Paresh Laser', outside: true, challan_no: null, input_weight: 126.73, processes: ['Slice'],
    inputs: out.map((b) => ({ id: `i${b.id}`, piece_type: 'block', piece_id: b.id, piece_no: b.no, code: null, status: 'pending', weight: b.weight, length: 10, width: 10, height: 4, has_seed: false, seed: null, batch_no: null, cells: null })) };
  const codes = Object.fromEntries(['PKT-3', 'PKT-4', 'PKT-53-A'].map((id) => [id, { box_no: id, split_seq: 0, name: null, machine: id === 'PKT-53-A' ? 'PE17' : 'PE01', run: id === 'PKT-53-A' ? 'OCT01' : 'JUN02', cycle: 1, trial: false, chocolate: null }]));
  const readable = async (p: Page) => { expect(((await p.evaluate(CONTRAST)) as { k: number; t: string }[]).map((x) => `${x.k}:1 ${x.t}`), 'text under 3:1').toEqual([]); expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'wider than the screen').toBeLessThanOrEqual(0); };
  const shot = async (p: Page, name: string) => { if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png`, fullPage: true }); };
  for (const theme of ['light', 'dark'] as const) test(`box, packet and search say where they are, ${theme}${theme === 'dark' ? ' @dark-mode' : ''}`, async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await rpc(p, 'box_board', boards); await rpc(p, 'laser_snapshot', { ...LASER, pending: [job], accepted: {} }); await rpc(p, 'packet_codes', codes);
    await openAs(p, 'supervisor', theme, '/boxes?box=BOX-1');
    const inside = p.getByRole('region', { name: 'In this box', exact: true }), gone = p.getByRole('region', { name: 'Out of this box' });
    await expect(inside.locator('[data-lot]')).toHaveCount(1); await expect(inside).not.toContainText('126.73'); await expect(inside.getByText('PK · PE01-JUN02', { exact: true })).toHaveCount(1);   // the headline only, no repeated subtitle
    await expect(gone).toContainText('6 pcs at the laser · Paresh Laser · LJ/0072 · 126.73 ct sent (on record 128.58 ct)'); await expect(gone).toContainText(/PE01/);
    await readable(p); await shot(p, `box-out-${theme}`);
    await p.goto('/packet?id=PKT-3'); await expect(p.getByRole('status', { name: 'Out now' })).toContainText('126.73 ct sent'); const totals = p.getByLabel('Packet totals'); await expect(totals).toContainText('Sent ct'); await expect(totals).toContainText('128.58'); await expect(p.getByRole('button', { name: 'Put in a box' })).toHaveCount(0); await readable(p); await shot(p, `packet-out-${theme}`);
    await p.goto('/packet?id=PKT-53'); await expect(p.getByRole('heading', { level: 1 })).toContainText(/PE17.*OCT01/); await expect(p.getByRole('region', { name: 'Split into' })).toContainText('1 pc'); await readable(p); await shot(p, `packet-split-${theme}`);
    await p.goto('/boxes'); await p.getByRole('searchbox', { name: 'Find in all boxes' }).fill('PKT-3'); await expect(p.getByRole('region', { name: 'Find in the boxes' })).toContainText('Not in a box · 6 pcs at the laser');
  });
});

// trial-run pieces are REJECT (0209): an Admin releases one by name with a reason and a PIN; the laser list does not offer them
for (const theme of ['light', 'dark'] as const) test.describe(`trial-run rejects ${theme}`, () => {
  test.use(SIZES.phone);
  const fine = async (p: Page, name: string) => {
    await p.waitForFunction(() => document.getAnimations().every((x) => x.playState !== 'running' || x.effect?.getComputedTiming().endTime === Infinity));
    if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/${name}-${theme}.png` });
    expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'the page is wider than the screen').toBeLessThanOrEqual(0);
    expect(((await p.evaluate(CONTRAST)) as { k: number; t: string }[]).map((x) => `${x.k}:1 ${x.t}`), 'text under 3:1').toEqual([]);
  };
  test('hold pieces: listed, released only with a reason @dark-mode', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await rpc(p, 'trial_reject_list', [{ id: 'tr1', type: 'block', no: 'B22601', status: 'available', height: 1.42, weight: 1.35 }]);
    await openAs(p, 'admin', theme, '/hold'); const card = p.getByRole('region', { name: 'Trial-run rejects' });
    await expect(card).toContainText('Trial-run pieces · REJECT (1)'); await card.getByRole('button', { name: 'Release' }).click();
    const ask = p.getByRole('alertdialog', { name: 'Release from REJECT' }), go = ask.getByRole('button', { name: /sign with PIN/ }); await expect(go).toBeDisabled();
    await ask.getByLabel('Reason').fill('Checked, good'); await fine(p, 'trial-release'); await go.click(); await typePin(p);
    await expect.poll(() => lastSaved('trial.release')?.piece_ids).toEqual(['tr1']); expect(lastSaved('trial.release')?.reason).toBe('Checked, good');
  });
  test('laser issue: trial-run pieces are not offered @dark-mode', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); const picks = picksWith(['PKT-2']); const first = picks.blocks[0];
    await rpc(p, 'floor_pieces', { ...picks, trial_reject: [first[0]] });
    await openAs(p, 'supervisor', theme, '/laser?issue=ch62'); await text(p, '1 trial-run piece is REJECT: not listed here. An Admin or the Owner releases it on Hold pieces.');
    const find = p.getByRole('region', { name: 'Find pieces' }); await find.getByPlaceholder(/^Scan, or type/).fill(String(first[1])); await expect(find.getByText(/No available piece/)).toBeVisible(); await expect(find.getByText('Pick all 8 pcs')).toHaveCount(0);
    await fine(p, 'laser-issue-trial');
  });
});

// 0210: the owner only looks
for (const theme of ['light', 'dark'] as const) test(`the owner gets no admin forms or department transfer · ${theme}`, async ({ page: p, baseURL }) => {
  await mockServer(p, baseURL!); await openAs(p, 'owner', theme, '/admin?tab=reasons');
  await expect(p.getByRole('note', { name: 'Only to look at' })).toBeVisible(); await expect(p.getByRole('button', { name: '+ Add reason' })).toHaveCount(0);
  await p.goto('/admin?tab=utilities'); await expect(p.getByRole('note', { name: 'Only to look at' })).toBeVisible(); await expect(p.getByRole('button', { name: '+ New reading form' })).toHaveCount(0);
  await p.goto('/laser?tab=transfer'); await expect(p.getByRole('heading', { name: 'Department transfer' })).toHaveCount(0);
});

// 01-01-2027: the dock leaves while scrolling down and comes back; Escape closes a sheet and gives the focus back
test('phone: the dock hides on scroll, and Escape closes the header menu', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext(SIZES.phone); const p = await ctx.newPage();
  await mockServer(p, baseURL!); await openAs(p, 'supervisor', 'light', '/stock');
  const dock = p.getByRole('navigation', { name: 'Main' }).first(); await expect(dock).toBeInViewport();
  await p.evaluate(() => { document.body.style.minHeight = '300vh'; }); await p.mouse.wheel(0, 900); await expect(dock).toHaveAttribute('data-dock-hidden', 'true'); await expect(dock).not.toBeInViewport();
  await p.mouse.wheel(0, -300); await expect(dock).toBeInViewport();
  const menu = p.getByRole('button', { name: /· Account$/ }); await menu.click(); const d = p.getByRole('dialog', { name: 'Sign out' }); await expect(d).toBeFocused();
  await p.keyboard.press('Escape'); await expect(d).toHaveCount(0); await expect(menu).toBeFocused();
  await ctx.close();
});

// "Send to Laser / Polish" for a whole vault box (0214): the server's list and totals, one PIN, never twice
for (const theme of ['light', 'dark'] as const) test.describe(`send a whole box ${theme}`, () => {
  test.use(SIZES.phone);
  const pieces = [{ id: 'sb1', type: 'block', no: 'B22401', ct: 3.1, height: 2.4 }, { id: 'sb2', type: 'block', no: 'B22402', ct: 3.3, height: 2.6 }];
  const plan = (more: object = {}) => ({ box_no: 'BOX-1', pieces, count: 2, chocolates: 0, blocks: 2, seeds: 0, ct: 6.4, about: false, blockers: [], running: [], on_batch: 0, sends: [], ...more });
  const sent = (dest: 'laser' | 'polish') => [{ id: 'j1', box_no: 'BOX-1', dest, job_no: dest === 'laser' ? 'LJ/26-27/7' : 'PJ/26-27/7', pcs: 2, ct: 6.4, sent_at: new Date().toISOString(), by: 'Test Incharge', to: 'Test Laser', status: 'issued', pieces }];
  const readable = async (p: Page) => { expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'wider than the screen').toBeLessThanOrEqual(0);
    await p.waitForFunction(() => document.getAnimations().every((x) => x.playState !== 'running' || x.effect?.getComputedTiming().endTime === Infinity));
    expect(((await p.evaluate(CONTRAST)) as { k: number; t: string }[]).map((x) => `${x.k}:1 ${x.t}`), 'text under 3:1').toEqual([]); };
  for (const dest of ['laser', 'polish'] as const) test(`to ${dest}: box, count, total ct, one PIN, then it shows as sent`, async ({ page: p, baseURL }) => {
    const Dest = dest === 'laser' ? 'Laser' : 'Polish';
    await mockServer(p, baseURL!); await rpc(p, 'box_send_preview', plan()); await rpc(p, 'box_send_history', []);
    await openAs(p, 'supervisor', theme, '/boxes?box=BOX-1'); await p.getByRole('button', { name: `Send to ${Dest}` }).click();
    const s = p.getByRole('dialog', { name: `Send BOX-1 to ${Dest}` }); await expect(s).toContainText('2 blocks'); await expect(s).toContainText('6.40');
    await s.getByLabel('Given to').selectOption({ index: 1 });
    if (dest === 'laser') await s.getByRole('group', { name: 'Processes' }).getByRole('button', { name: 'Side DLC' }).click();
    await readable(p); if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/box-send-${dest}-${theme}.png` });
    await rpc(p, 'box_send_history', sent(dest));
    await s.getByRole('button', { name: `Send 2 pcs to ${Dest} · PIN` }).click(); await typePin(p);
    await expect.poll(() => lastSaved('vault.send')).toMatchObject({ dest, box_id: 'BOX-1', box_no: 'BOX-1', expect: ['sb1', 'sb2'], total_ct: 6.4, count: 2, confirm_running: false });
    expect(SAVED.filter((x) => x.kind === 'vault.send'), 'one save').toHaveLength(1);
    await expect(s).toHaveCount(0); await expect(p.locator(`[data-box-sent=${dest}]`)).toContainText(dest === 'laser' ? 'LJ/26-27/7' : 'PJ/26-27/7'); await expect(p.locator(`[data-box-sent=${dest}]`)).toContainText('by Test Incharge');
  });
  test('a second send and an empty box are a message, not a save', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await rpc(p, 'box_send_preview', plan({ pieces: [], count: 0, blocks: 0, ct: null, sends: sent('laser') })); await rpc(p, 'box_send_history', sent('laser'));
    await openAs(p, 'admin', theme, '/boxes?box=BOX-1&send=laser'); const s = p.getByRole('dialog', { name: 'Send BOX-1 to Laser' });
    await expect(s).toContainText('already sent to Laser as LJ/26-27/7'); await expect(s.getByRole('button', { name: /· PIN$/ })).toBeDisabled(); await readable(p);
    await rpc(p, 'box_send_preview', plan({ pieces: [], count: 0, blocks: 0, ct: null })); await s.getByRole('button', { name: 'Close' }).click(); await p.getByRole('button', { name: 'Send to Polish' }).click();
    const empty = p.getByRole('dialog', { name: 'Send BOX-1 to Polish' }); await expect(empty).toContainText('There is nothing in BOX-1 to send.'); await expect(empty.getByRole('button', { name: /· PIN$/ })).toBeDisabled();
    expect(lastSaved('vault.send')).toBeUndefined();
  });
  test('two lots between cycles: a weight each, what stays is said, one save', async ({ page: p, baseURL }) => {
    const lots = [{ key: 'l1', batch_id: 'l1', batch_no: 'P1098', pcs: 1, ct: 3.1, about: false }, { key: 'l2', batch_id: 'l2', batch_no: 'P1043', pcs: 1, ct: 3.3, about: true }];
    await mockServer(p, baseURL!); await rpc(p, 'box_send_preview', plan({ lots, about: true, skipped: [{ no: 'B22409', why: 'out at the laser or polish already' }] })); await rpc(p, 'box_send_history', []);
    await openAs(p, 'admin', theme, '/boxes?box=BOX-1&send=laser'); const s = p.getByRole('dialog', { name: 'Send BOX-1 to Laser' });
    await expect(s.getByRole('status', { name: 'Not sent' })).toContainText('1 piece stays'); await s.getByLabel('Given to').selectOption({ index: 1 });
    await s.getByRole('group', { name: 'Processes' }).getByRole('button', { name: 'Side DLC' }).click();
    const boxes = s.getByRole('group', { name: 'Weight of each lot' }).getByRole('textbox'); await expect(boxes).toHaveCount(2); await expect(boxes.nth(1)).toHaveValue('');
    const go = s.getByRole('button', { name: 'Send 2 pcs to Laser · PIN' }); await go.click(); await expect(s.getByRole('alert')).toContainText('Enter the weight of'); expect(lastSaved('vault.send')).toBeUndefined();
    await boxes.nth(1).fill('3.25'); await readable(p); if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/box-send-lots-${theme}.png` });
    await go.click(); await typePin(p);
    await expect.poll(() => lastSaved('vault.send')).toMatchObject({ lot_ct: { l1: 3.1, l2: 3.25 }, total_ct: 6.35, count: 2, skipped_count: 1 });
  });
  test('a held piece stops the box; a growing run must be ticked', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await rpc(p, 'box_send_preview', plan({ blockers: [{ no: 'B22401', why: 'held' }] }));
    await openAs(p, 'admin', theme, '/boxes?box=BOX-1&send=polish'); const s = p.getByRole('dialog', { name: 'Send BOX-1 to Polish' });
    await expect(s.getByRole('alert')).toContainText('held'); await expect(s.getByRole('button', { name: /· PIN$/ })).toBeDisabled(); await readable(p);
    await s.getByRole('button', { name: 'Close' }).click(); await rpc(p, 'box_send_preview', plan({ running: ['P1017'] })); await p.getByRole('button', { name: 'Send to Polish' }).click();
    await s.getByLabel('Given to').selectOption({ index: 1 }); const go = s.getByRole('button', { name: /· PIN$/ }); await go.click(); await expect(s.getByRole('alert')).toContainText('Send anyway'); expect(lastSaved('vault.send')).toBeUndefined();
    await s.getByRole('checkbox', { name: /Send anyway/ }).check(); await readable(p); await go.click(); await typePin(p);
    await expect.poll(() => lastSaved('vault.send')).toMatchObject({ confirm_running: true, side: 'growth' });
  });
  for (const role of ['laser', 'owner'] as const) test(`${role} is not offered it, not even by the address`, async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await openAs(p, role, theme, '/boxes?box=BOX-1&send=laser');
    await expect(role === 'laser' ? p.getByText('Only an Admin or a Shift Incharge opens the boxes.') : p.getByRole('tab', { name: 'Ledger (IN / OUT)' })).toBeVisible(); await expect(p.getByRole('button', { name: /^Send to (Laser|Polish)$/ })).toHaveCount(0); await expect(p.getByRole('dialog')).toHaveCount(0);
  });
  test('from a batch: the boxes that hold its pieces, each with the send', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await rpc(p, 'box_send_preview', plan()); await rpc(p, 'box_send_boxes', [{ id: 'BOX-1', box_no: 'BOX-1', name: 'Hold for Laser', role: 'hold_laser', pcs: 2 }]);
    await openAs(p, 'admin', theme, '/batch?id=b6'); const s = p.getByRole('region', { name: 'In boxes' }); await expect(s).toContainText('2 pcs of this batch'); await s.scrollIntoViewIfNeeded(); await readable(p);
    await s.getByRole('link', { name: 'Send BOX-1 to Polish' }).click(); await expect(p.getByRole('dialog', { name: 'Send BOX-1 to Polish' })).toContainText('6.40 ct');
  });
});

// 0214: the next cycle in one tap, and a piece that is already in the run is said so, never "not available"
for (const theme of ['light', 'dark'] as const) test.describe(`same pieces again ${theme}`, () => {
  test.use(SIZES.phone);
  const b6 = () => (FLOOR.batches as unknown as { id: string; cells: { piece_no: string }[] }[]).find((b) => b.id === 'b6')!;
  test('one tap from the batch puts its pieces on the holder', async ({ page: p, baseURL }) => {
    // a waiting batch with a finished cycle, as the app itself decides
    const w = (FLOOR.batches as unknown as (Parameters<typeof canContinue>[0] & { id: string; continued?: unknown })[]).find((b) => canContinue(b) && !b.continued && (b.cells ?? []).length > 0 && (b.cells ?? []).every((c) => c.piece_id))!;
    const n = w.cells!.length;
    await mockServer(p, baseURL!); await openAs(p, 'admin', theme, `/batch?id=${w.id}`);
    await p.getByRole('link', { name: new RegExp(`^Cycle \\d+: same pieces \\(${n}\\)$`) }).click();
    await expect(p).toHaveURL(new RegExp(`continue=${w.id}`)); await expect(p.getByRole('textbox', { name: /^Piece \d+ .*height/i })).toHaveCount(n);
    await none(p, /not available|is not free/i); expect(lastSaved('batch.next'), 'nothing saved before the PIN').toBeUndefined();
  });
  test('a piece of the run asked for again: already in this run', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await openAs(p, 'admin', theme, '/batch?id=b6');
    await p.getByRole('button', { name: /^Empty place/ }).first().click(); const d = p.getByRole('dialog');
    await d.getByRole('button', { name: 'Type / Search' }).click(); await d.getByRole('searchbox', { name: 'Search pieces' }).fill(b6().cells[0].piece_no);
    await expect(d.getByRole('status').filter({ hasText: 'is already in this run: nothing to add' })).toBeVisible(); await expect(d.getByText('No available piece matches.')).toHaveCount(0);
    expect(((await p.evaluate(CONTRAST)) as { k: number; t: string }[]).map((x) => `${x.k}:1 ${x.t}`), 'text under 3:1').toEqual([]);
    expect(lastSaved('batch.pieces')).toBeUndefined();
  });
});

// 0216: hold workbench, the Admin's override at issue, waves of one packet, department / weight / last polish on a piece and a batch
for (const theme of ['light', 'dark'] as const) test.describe(`hold and polish waves ${theme}`, () => {
  test.use(SIZES.phone);
  const shot = async (p: Page, name: string) => { if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/${name}-${theme}.png`, fullPage: true }); };
  const readable = async (p: Page) => { expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'wider than the screen').toBeLessThanOrEqual(0);
    await p.waitForFunction(() => document.getAnimations().every((x) => x.playState !== 'running' || x.effect?.getComputedTiming().endTime === Infinity));
    expect(((await p.evaluate(CONTRAST)) as { k: number; t: string }[]).map((x) => `${x.k}:1 ${x.t}`), 'text under 3:1').toEqual([]); };
  const held = (cell: number, no: string, o: object = {}) => ({ cell_id: `hc${cell}`, batch_id: 'b8', batch_no: 'P1008', cell_no: cell, piece_type: 'block', piece_id: `bl${900 + cell}`, piece_no: no, code: null, reason: 'OK · dots', decision: 'OK',
    held_at_cycle: 2, held_at: new Date(Date.now() - 3 * 86_400_000).toISOString(), height: 2.25, weight: 1.4, length: 10, width: 10, batch_waiting: false, machine: 'PE03', held_by: 'Test Lab', dept: 'Lab', ...o });
  test('the workbench says machine and age, and releases an OK piece in one tap', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await rpc(p, 'hold_box', [held(4, 'B24001'), held(6, 'B24002', { decision: 'REJECT', reason: 'REJECT · crack' })]); await openAs(p, 'admin', theme, '/hold');
    const row = p.locator('li[data-held="4"]'); await expect(row).toContainText('PE03 · 3 d');
    await expect(p.locator('li[data-held="6"]').getByRole('button', { name: /^Release/ })).toHaveCount(0);   // a REJECT piece is not released
    await readable(p); await shot(p, 'hold-release');
    await row.getByRole('button', { name: /^Release/ }).click(); await typePin(p);
    await expect.poll(() => lastSaved('hold.release')).toMatchObject({ cell_id: 'hc4', to: 'stock' });
  });
  test('a polish job says which wave of its packet it is', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await rpc(p, 'polish_board', { ...POLISH, open: POLISH.open.map((j, i) => (i === 0 ? { ...j, packet_waves: [{ id: 'PKT-35', no: 'PKT-35', wave: 2, left: 3 }] } : j)) });
    await openAs(p, 'polish', theme, '/polish'); const w = p.locator('[data-packet-wave]').first(); await expect(w).toContainText('wave 2 · 3 still in it'); await w.scrollIntoViewIfNeeded(); await readable(p); await shot(p, 'polish-packet-wave');
  });
  test('issue says what is held and an Admin overrides with a reason', async ({ page: p, baseURL }) => {
    const piece = (BOXES as { box_no: string; items: { id: string; no: string }[] }[]).find((b) => b.box_no === 'PKT-35')!.items[0];
    await mockServer(p, baseURL!); await rpc(p, 'hold_box', [held(4, piece.no, { piece_id: piece.id })]); await openAs(p, 'admin', theme, '/polish?packet=PKT-35');
    const h = p.locator('[data-held-out]'); await expect(h).toContainText('Hold: 1 piece left out'); await h.scrollIntoViewIfNeeded(); await readable(p);
    await h.getByRole('button', { name: 'Override' }).click(); const d = p.getByRole('dialog', { name: 'Override hold' }); const go = d.getByRole('button', { name: 'Take out of hold to free stock' });
    await expect(go).toBeDisabled(); await d.getByLabel('Why the hold is overridden').fill('needed today'); await readable(p); await shot(p, 'hold-override'); await go.click(); await typePin(p);
    await expect.poll(() => lastSaved('hold.release')).toMatchObject({ cell_id: 'hc4', to: 'stock', override_reason: 'needed today' });
  });
  test('a batch shows department, packet, weight and the last polish', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await rpc(p, 'batch_facts', { initial_ct: 30, packets: [{ id: 'PKT-35', no: 'PKT-35', pcs: 5 }], polished: { at: '2027-01-01T06:00:00Z', pcs: 5, ct: 24.5 } });
    await openAs(p, 'admin', theme, '/batch?id=b6'); const f = p.locator('[data-facts]'); await expect(f).toContainText('Now in:'); await expect(f).toContainText('Last polished 01 Jan 2027 · 24.50 ct'); await expect(f).toContainText('First weight 30.00 ct');
    await expect(f.locator('[data-weight]')).not.toContainText('0.00 ct'); await f.scrollIntoViewIfNeeded(); await readable(p); await shot(p, 'batch-facts');
  });
});

// 02-01-2027: reflected power is a ceiling, the run's name opens its batch, no machine photos, and each piece says where it came from
const json = (body: unknown) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
for (const theme of ['light', 'dark'] as const) test.describe(`run page and origin ${theme}`, () => {
  test.use(SIZES.phone);
  for (const [w, high] of [[0, false], [80, true]] as const) test(`reflected power ${w} W`, async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!);
    await p.route('**/rest/v1/cycles?*', (r) => r.fulfill(json([
      { id: 'cy9', machine_id: 'm9', batch_id: 'b109', cycle_no: 3, run_no: 'PE09/MAY-01', status: 'running', start_at: new Date(Date.now() - 59 * 3_600_000).toISOString() },
      { id: 'cyold', machine_id: 'm9', batch_id: 'b109', cycle_no: 2, run_no: 'PE09/MAY-01', status: 'completed', start_at: new Date(Date.now() - 400 * 3_600_000).toISOString() }])));
    await p.route('**/rest/v1/rpc/readings_seen*', (r) => {
      const now = (r.request().postData() ?? '').includes('cy9');
      return r.fulfill(json(Array.from({ length: 8 }, (_, i) => ({ id: `${now ? 'n' : 'o'}${i}`, cycle_id: now ? 'cy9' : 'cyold', record_type: 'hourly', taken_at: new Date(Date.now() - (8 - i) * 3_600_000).toISOString(), temp: 900, power: 3400, ref_power: now ? w : 36 + (i % 3) / 2 }))));
    });
    await openAs(p, 'operator', theme, '/machine?code=PE09');
    await expect(p.getByRole('tab', { name: /Parameters/ })).toBeVisible();
    await p.getByRole('tab', { name: /Parameters/ }).click();
    await expect(p.getByText('Reflected power', { exact: true }).first()).toBeVisible();
    await expect(p.getByText(/Above this machine.s usual/)).toHaveCount(high ? 1 : 0, { timeout: 15000 });
    await expect(p.getByText(/Below this machine.s usual|is below this machine/)).toHaveCount(0);
  });
  test('the run name opens its batch; no machine photos', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await openAs(p, 'operator', theme, '/machine?code=PE09');
    const link = p.getByRole('link', { name: 'Open batch details' });
    await expect(link).toHaveAttribute('href', '/batch?id=b109');
    await expect(p.getByText(/Machine photos|Take a photo of the machine/)).toHaveCount(0);
    await p.waitForFunction(() => document.getAnimations().every((x) => x.playState !== 'running' || x.effect?.getComputedTiming().endTime === Infinity));
    expect(((await p.evaluate(CONTRAST)) as { k: number; t: string }[]).map((x) => `${x.k}:1 ${x.t}`), 'text under 3:1').toEqual([]);
    await link.click(); await expect(p).toHaveURL(/\/batch\?id=b109/);
  });
  test('where each piece came from', async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!);
    const ids = (url: string) => (new URL(url).searchParams.get('id') ?? '').replace(/^in\.\(|\)$/g, '').split(',').map((x) => x.replace(/"/g, '')).filter(Boolean);
    await p.route('**/rest/v1/blocks?*', (r) => {
      const url = r.request().url(); const sel = new URL(url).searchParams.get('select') ?? '';
      if (sel === 'id,block_no') return r.fulfill(json([{ id: 'parent', block_no: 'B22095' }]));
      if (sel.includes('parent_block_id')) return r.fulfill(json(ids(url).map((id, i) => ({ id, seed_id: null, parent_block_id: i ? 'parent' : null, chocolate_id: null, purchase_id: i ? null : 'pu1' }))));
      return r.fallback();
    });
    await p.route('**/rest/v1/seeds?*', (r) => {
      const url = r.request().url(); if (!(new URL(url).searchParams.get('select') ?? '').includes('from_block_id')) return r.fallback();
      return r.fulfill(json(ids(url).map((id) => ({ id, origin: 'slice', from_block_id: 'parent', purchase_id: null }))));
    });
    const piece = (n: number, type: string, no: string, piece_id: string) => ({ cell_no: n, type, no, piece_id, color: null, weight: 1.2, start_height: 1.1, height: 1.1, held: false });
    await p.route('**/rest/v1/rpc/batch_detail*', (r) => r.fulfill(json({ batch_no: 'P1006', status: 'waiting', machine: null, photos: [], pieces: [piece(1, 'block', 'B22000', 'k1'), piece(2, 'block', 'B22001', 'k2'), piece(3, 'seed', 'S20140', 's3')] })));
    await openAs(p, 'admin', theme, '/batch?id=b6');
    await p.locator('summary', { hasText: /^Pieces \(/ }).click();
    const o = p.getByLabel('Origin', { exact: true }); await expect(o.first()).toBeVisible();
    await expect(o.filter({ hasText: 'Purchase' }).first()).toBeVisible();
    for (const t of ['Cut from a block', 'From Slicing']) await expect(o.filter({ hasText: t }).first().getByRole('link')).toHaveAttribute('href', '/piece?q=B22095');
    await o.first().scrollIntoViewIfNeeded();
    expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'wider than the screen').toBeLessThanOrEqual(0);
    if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/piece-origin-${theme}.png`, fullPage: true });
    await p.waitForFunction(() => document.getAnimations().every((x) => x.playState !== 'running' || x.effect?.getComputedTiming().endTime === Infinity));
    expect(((await p.evaluate(CONTRAST)) as { k: number; t: string }[]).map((x) => `${x.k}:1 ${x.t}`), 'text under 3:1').toEqual([]);
  });
});

// 02-01-2027, as live: BOX-5 read "Box is empty" while its packets waited there between cycles
test.describe('packets between cycles are in their box', () => {
  test.use(SIZES.phone);
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  const piece = (id: string, status: string) => ({ id, type: 'block', cell: 1, no: `B2${id}`, code: null, weight: 2, pcs: 1, height: 4, color: null, status, run: 'SEP01', machine: 'PE19', ended: null, hold: null });
  const bx = (box_no: string, o: object) => ({ id: box_no, box_no, name: null, location: 'Lab Office', note: null, purpose: 'packet', auto_fill: false, in_box_id: 'BOX-5', in_box_no: 'BOX-5', items: [] as object[], seeds: [], ...o });
  const boards = [bx('BOX-5', { name: 'Lots for Loading', purpose: 'laser', in_box_id: null, in_box_no: null }), bx('PKT-55', { items: [piece('4001', 'in_batch'), piece('4002', 'in_batch')] }),
    bx('PKT-56', { items: [piece('4003', 'in_batch')] }), bx('PKT-64', { items: [piece('4004', 'at_laser')] })];
  for (const theme of ['light', 'dark'] as const) test(`in the box; on a machine or at the laser out of it, ${theme}${theme === 'dark' ? ' @dark-mode' : ''}`, async ({ page: p, baseURL }) => {
    await mockServer(p, baseURL!); await rpc(p, 'box_board', boards);
    await p.route('**/rest/v1/machine_state?*', (r) => r.fulfill(json([{ batch_id: 'on' }])));
    await p.route('**/rest/v1/cycles?*', (r) => r.fulfill(json([])));
    await p.route('**/rest/v1/polish_jobs?*', (r) => r.fulfill(json([])));
    await p.route('**/rest/v1/batches?*', (r) => r.fulfill(json([{ batch_cells: [{ block_id: '4003', seed_id: null, released_at: null, held_at_cycle: null, deleted_at: null }] }])));
    await openAs(p, 'supervisor', theme, '/boxes?box=BOX-5');
    const inside = p.getByRole('region', { name: 'In this box', exact: true }), gone = p.getByRole('region', { name: 'Out of this box' });
    await expect(inside.locator('[data-lot]')).toHaveCount(1); await expect(p.getByText('Box is empty.')).toHaveCount(0);
    await expect(gone).toContainText('1 pc in a batch'); await expect(gone).toContainText('1 pc at the laser'); await expect(gone).not.toContainText('2 pcs in a batch');
    if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/box-between-${theme}.png`, fullPage: true });
  });
});
