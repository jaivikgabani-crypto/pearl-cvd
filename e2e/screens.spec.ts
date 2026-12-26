// The changed screens with made-up data (e2e/mock/data.ts), phone and computer, light and dark: nothing cut off, text readable, a picture of each.
// No server and no secrets: build with a made-up address, start it, then run only this file:
//   NEXT_PUBLIC_SUPABASE_URL=https://mock.invalid NEXT_PUBLIC_SUPABASE_ANON_KEY=mock npm run build && npm start
//   E2E_MOCK=1 E2E_SHOTS=/tmp/shots npx playwright test screens --trace off
import fs from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { CONTRAST } from './helpers';
import { type MockRole, mockServer, openAs } from './mock/data';

test.skip(!process.env.E2E_MOCK, 'needs an app built for made-up data (E2E_MOCK=1)');
test.describe.configure({ mode: 'parallel' });
test.use({ storageState: { cookies: [], origins: [] }, serviceWorkers: 'block', bypassCSP: true });

const text = (page: Page, t: string | RegExp) => expect(page.getByText(t).filter({ visible: true }).first()).toBeVisible();
const none = (page: Page, t: string | RegExp) => expect(page.getByText(t).filter({ visible: true })).toHaveCount(0);
/** the page as a computer prints it: its number of pages (a label is one, never a blank second one); kept beside the pictures */
const printed = async (page: Page, name: string) => { const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true }); if (process.env.E2E_SHOTS) fs.writeFileSync(`${process.env.E2E_SHOTS}/${name}-print.pdf`, pdf); return pdf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g)?.length; };
/** the label itself: its kind, every word inside the safe 58 × 22 mm and none over another, a plain-letter QR, and as many pages as labels */
async function label(page: Page, name: string, lot: string, n = 1) {
  const el = page.locator('.label').first(); await expect(el).toHaveAttribute('data-lot', lot); await expect(page.locator('.label')).toHaveCount(n); await expect(el.locator('[aria-label^="QR code"] svg')).toBeVisible(); await page.waitForTimeout(300);
  expect(await el.locator('[aria-label^="QR code"]').getAttribute('aria-label')).toMatch(/^[\x20-\x7e]+$/);
  const out = () => el.evaluate((x) => { const r = x.getBoundingClientRect(), mm = r.width / 62, bad: string[] = [], rects: { t: Node; left: number; right: number; top: number; bottom: number }[] = []; const w = document.createTreeWalker(x, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) { const t = w.currentNode; if (!t.textContent?.trim()) continue; const g = document.createRange(); g.selectNodeContents(t);
      for (const q of g.getClientRects()) { const b = { left: q.left, right: q.right, top: q.top + q.height * 0.17, bottom: q.bottom - q.height * 0.17 }; /* the letters, not their line */ if (b.left < r.left + 1.8 * mm || b.right > r.right - 1.8 * mm || b.top < r.top + 3 * mm || b.bottom > r.bottom - 3 * mm) bad.push(t.textContent); else if (rects.some((o) => o.t !== t && Math.min(o.right, b.right) - Math.max(o.left, b.left) > 0.2 * mm && Math.min(o.bottom, b.bottom) - Math.max(o.top, b.top) > 0.25 * mm)) bad.push(`over another word: ${t.textContent}`); rects.push({ t, ...b }); } }
    return bad; });
  expect(await out(), 'words outside the safe area').toEqual([]);
  if (process.env.E2E_SHOTS) await el.screenshot({ path: `${process.env.E2E_SHOTS}/${name}-screen.png` });
  expect(await printed(page, name), 'printed pages').toBe(n); await page.emulateMedia({ media: 'print' }); expect(await out(), 'words outside the safe area on paper').toEqual([]); await page.emulateMedia({ media: null });
}
const SCREENS: { name: string; role: MockRole; path: string; /** a picture of the screen where it stands, not of the whole page */ here?: boolean; act?: (page: Page) => Promise<void> }[] = [
  { name: 'boxes', role: 'supervisor', path: '/boxes', act: async (p) => { await text(p, '5 chocolates + 2 packets'); await text(p, /3 packets · 22 blocks \+ 2 seeds/); await none(p, /0 chocolates/); await text(p, /Packets in no box/); } },
  { name: 'box-1', role: 'supervisor', path: '/boxes', act: async (p) => { await p.getByRole('link', { name: /^BOX-1/ }).click(); await text(p, 'PKT-2'); await expect(p.getByRole('searchbox').first()).toBeVisible(); } },
  { name: 'box-3', role: 'supervisor', path: '/boxes', act: async (p) => { await p.getByRole('link', { name: /^BOX-3/ }).click(); await text(p, 'PKT-21'); await none(p, /Put chocolates in this box/); } },
  { name: 'packet', role: 'supervisor', path: '/boxes', act: async (p) => { await p.getByRole('link', { name: /^BOX-3/ }).click(); await p.getByText('PKT-21').first().click(); await text(p, 'Take out'); } },
  // "To put in box" and seeds like blocks (0177)
  { name: 'box-waiting', role: 'admin', path: '/boxes', act: async (p) => { const w = p.locator('[data-box-waiting]'); await text(p, 'To put in box (6)'); await w.getByRole('button', { name: 'Show all 6' }).click(); await text(p, 'Make packet + label'); await text(p, 'Mark OK / REJECT');
    await expect(w.getByLabel(/^Box for CH/).first().locator('option')).toHaveText(['BOX-1', 'BOX-2']); await w.getByRole('button', { name: 'Select all' }).click(); await text(p, 'Confirm 4 in box · Admin PIN'); } },
  { name: 'box-waiting-owner', role: 'owner', path: '/', act: async (p) => { await p.getByRole('button', { name: 'Lab', exact: true }).or(p.getByRole('tab', { name: 'Lab', exact: true })).click(); await text(p, 'To put in box (6)'); await expect(p.locator('[data-box-waiting] input')).toHaveCount(0); await none(p, /Admin PIN/); } },
  { name: 'box-waiting-today', role: 'admin', path: '/', act: async (p) => text(p, 'To put in box (6)') },
  { name: 'box-waiting-pin', role: 'supervisor', path: '/boxes', act: async (p) => { await p.locator('[data-box-waiting] input').first().check(); await p.getByRole('button', { name: /Confirm 1 in box/ }).click(); await text(p, 'Test Admin'); await none(p, 'Test Owner'); } },
  { name: 'packet-label-box', role: 'supervisor', path: '/boxes?box=PKT-22&print=label', act: async (p) => { await text(p, 'Put in box'); await text(p, 'In BOX-3 · Admin PIN'); } },
  { name: 'cycle-label-box', role: 'supervisor', path: '/labels/packet?cycle=cy62', act: async (p) => text(p, 'In BOX-1 · Admin PIN') },
  { name: 'box-1-not-in', role: 'supervisor', path: '/boxes?box=BOX-1', act: async (p) => text(p, 'Not in the box yet') },
  { name: 'seed-put-in', role: 'supervisor', path: '/boxes?box=PKT-21', act: async (p) => { await expect(p.locator('[data-piece="S20117"]').getByRole('button', { name: 'Take out' })).toBeVisible(); await p.getByLabel('Scan or type block or seed').fill('S20140'); await p.getByRole('button', { name: 'Add', exact: true }).click(); await text(p, /Put 1 seed in/); } },
  { name: 'seed-box-4', role: 'supervisor', path: '/boxes?box=BOX-4', act: async (p) => { await p.getByLabel('Scan or type block or seed').fill('S20140'); await p.getByRole('button', { name: 'Add', exact: true }).click(); await text(p, 'Put 1 seed in BOX-4'); } },
  { name: 'laser', role: 'supervisor', path: '/laser', act: async (p) => { await text(p, 'At the laser'); await text(p, 'Waiting to accept'); await text(p, 'Accepted · Test Laser'); await text(p, 'SR 500 µm'); await none(p, /Accepted by/); const c = p.locator('[data-lot]').filter({ hasText: 'Accepted · Test Laser' }).filter({ hasNotText: 'Night' }).first(); expect((await c.innerText()).match(/Test Laser/g)).toHaveLength(1); await text(p, 'Accepted · Test Laser Night'); } },
  { name: 'batch-at-laser', role: 'supervisor', path: '/batch?id=b10', act: async (p) => { const c = p.getByLabel('Open laser job'); for (const x of ['LJ/0123', 'Accepted · Test Laser', 'L03 Gravitas', 'Separate', '500 µm (0.50 mm)', '0.70 mm · 700 µm', 'by Test Incharge']) await expect(c.getByText(x).first()).toBeVisible(); await expect(c.getByRole('link', { name: 'Open LJ/0123 →' })).toHaveAttribute('href', '/laser?job=lj1'); expect(await p.locator('a[href="/laser"]').filter({ hasText: 'Open the laser job' }).count()).toBe(0); } },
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
  { name: 'run-feed', role: 'owner', path: '/machine?code=PE09', here: true, act: async (p) => { const bar = p.getByRole('group', { name: 'Run story: tap a moment' }); await expect(bar).toBeVisible(); await expect(bar.getByText(/^\d+:\d\d [AP]M$/).first()).toBeVisible(); await expect(bar.locator('button').last().locator('[data-day]')).toHaveText(/^\d+ \w+$/); await none(p, /steady reading/i); expect(await p.getByLabel('All values').count()).toBeGreaterThan(5);
    const cut = await bar.evaluate((b) => { const box = b.getBoundingClientRect(); const cols = [...b.querySelectorAll('button')].map((x) => [...x.querySelectorAll('span')].map((y) => y.getBoundingClientRect()).filter((r) => r.width)); const ends = cols.map((c) => [Math.min(...c.map((r) => r.left)), Math.max(...c.map((r) => r.right))]); b.scrollLeft = 0; const first = b.querySelector('button')!.getBoundingClientRect(); const left = first.left - box.left; b.scrollLeft = b.scrollWidth; return { over: ends.some((e, i) => i > 0 && e[0] < ends[i - 1][1]), left }; }); expect(cut.over, 'two moments over each other').toBe(false); expect(cut.left).toBeGreaterThanOrEqual(15);
    await expect(bar.getByText('Changed')).toHaveCount(2); await bar.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 160)); } },
  // the form follows the address: it opens from this very screen, and Back closes it
  { name: 'maintenance', role: 'supervisor', path: '/maintenance', act: async (p) => { const down = p.getByRole('article', { name: 'PE07 in maintenance' }); const at = (t: string) => expect(p.getByRole('heading', { name: t, exact: true })).toBeVisible();
    await down.getByRole('link', { name: 'Change part' }).click(); await at('Log part / change'); await expect(p.getByLabel('Machine', { exact: true })).toHaveValue('m7'); await p.getByRole('button', { name: 'Close' }).click(); await at('Maintenance');
    await down.getByRole('link', { name: 'To repair' }).click(); await at('Send for repair'); await p.goBack(); await at('Maintenance'); await p.getByRole('link', { name: 'Send for repair' }).click(); await at('Send for repair'); await p.getByRole('button', { name: 'Close' }).click(); await at('Maintenance'); } },
  { name: 'maintenance-part', role: 'supervisor', path: '/maintenance?machine=PE07&part=PE07', act: async (p) => { await expect(p.getByLabel('Machine', { exact: true })).toHaveValue('m7'); await p.getByRole('button', { name: 'Close' }).click(); await text(p, 'Maintenance · PE07'); } },
  { name: 'maintenance-report', role: 'supervisor', path: '/maintenance/report?day=2026-12-24&pdf=1', act: async (p) => { await text(p, 'Repairs'); const [file] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Print / PDF' }).click()]);
    const pdf = fs.readFileSync(await file.path(), 'latin1'); expect(Number(/\/Count (\d+)/.exec(pdf)?.[1]), 'pages of the iPhone PDF').toBeGreaterThan(1); if (process.env.E2E_SHOTS) await file.saveAs(`${process.env.E2E_SHOTS}/maintenance-report-iphone.pdf`); expect(await printed(p, 'maintenance-report')).toBeGreaterThan(1); } },
  // the 62 × 28.9 mm labels (owner 26-12-2026): each kind, one label on one page, nothing cut
  ...([['chocolate', '/labels/packet?cycle=cy62', 'chocolate'], ['pieces', '/labels/packet?cycle=cy8', 'blocks'], ['chocolate-long', '/labels/packet?cycle=long', 'chocolate'], ['pieces-long', '/labels/packet?cycle=longpieces', 'blocks'],
    ['blocks', '/boxes?box=PKT-30&print=label', 'blocks'], ['seeds', '/boxes?box=PKT-43&print=label', 'seeds'], ['mixed', '/boxes?box=PKT-21&print=label', 'mixed'], ['box', '/boxes?box=BOX-3&print=label', 'box']] as const).map(([k, path, lot]) => ({ name: `label-${k}`, role: 'supervisor' as const, path, act: (p: Page) => label(p, `label-${k}`, lot) })),
  ...([['chocolate', '/labels/packet?cycle=long&pdf=1'], ['seeds', '/boxes?box=PKT-43&print=label&pdf=1']] as const).map(([k, path]) => ({ name: `iphone-label-${k}`, role: 'supervisor' as const, path, act: async (p: Page) => { await expect(p.locator('.label [aria-label^="QR code"] svg')).toBeVisible(); await p.waitForTimeout(300);
    const [file] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Print', exact: true }).click()]); expect(fs.readFileSync(await file.path(), 'latin1')).toContain('/Count 1 '); if (process.env.E2E_SHOTS) await file.saveAs(`${process.env.E2E_SHOTS}/iphone-label-${k}.pdf`); } })),
  { name: 'label-issued', role: 'supervisor', path: '/pktlabel', act: async (p) => { await p.evaluate(() => sessionStorage.setItem('pearl-pktlabels', JSON.stringify(['A', 'B'].map((x) => ({ code: `PK · PE12-TR01 · C1-${x}`, qr: `PEARLBOX|x|PKT-7-${x}`, machine: 'PE12', run: 'TR01-26', pcs: 12, ct: 48.6, avgH: 3.6, tag: x === 'A' ? 'Issued · -A' : 'Stays in packet · -B', no: x === 'A' ? 'from PKT-7' : 'PKT-7' }))))); await p.reload(); await label(p, 'label-issued', 'blocks', 2); } },
  { name: 'result', role: 'supervisor', path: '/result?q=P1062', act: async (p) => { await expect(p.getByLabel('Avg height')).toContainText('3.60'); await text(p, 'Avg 3.60 mm'); } },
  { name: 'economics', role: 'admin', path: '/economics', act: async (p) => { await text(p, 'µm/h (median)'); } },
];
const SIZES = { phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, desktop: { viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false } };

for (const [size, use] of Object.entries(SIZES)) test.describe(size, () => {
  test.use({ ...use, deviceScaleFactor: Number(process.env.E2E_SCALE ?? 1) });
  for (const theme of ['light', 'dark'] as const) for (const s of SCREENS) test(`${s.name} ${theme}`, async ({ page, baseURL }) => {
    const broken: string[] = []; page.on('pageerror', (e) => broken.push(e.message));
    await mockServer(page, baseURL!); await openAs(page, s.role, theme, s.path); await s.act?.(page); await page.waitForTimeout(400);
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${s.name}-${size}-${theme}.png`, fullPage: !s.here });
    expect(broken).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'the page is wider than the screen').toBeLessThanOrEqual(0);
    expect(((await page.evaluate(CONTRAST)) as { k: number; t: string }[]).map((x) => `${x.k}:1 ${x.t}`), 'text under 3:1').toEqual([]);
  });
});
