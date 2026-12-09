// Laser / polish issue search by carat or size; laser list without the long "older" list; search box stays on screen (owner 09-12-2026)
import * as E from './engine.mjs';
const P = await E.floorPhone('searchissue', new Date()); const { page } = P;
await E.as(P, 'Gopal'); await E.onlineSession(P, 'Gopal');
await E.go(P, '/laser'); await page.waitForTimeout(2500);
const older = page.getByRole('region', { name: 'Older chocolates' });
const olderTxt = (await older.count()) ? await older.innerText() : '';
E.check('ISSUE', 'laser: older chocolates are one short line (scan / search), not a long list', !olderTxt || (/older (or boxed )?chocolate/.test(olderTxt) && (await older.getByRole('listitem').count()) === 0), olderTxt.split('\n')[0]);
await E.shot(page, 'SEARCH_laser_list');
await page.getByRole('button', { name: 'Issue', exact: true }).first().click();
const box = page.getByLabel('Search pieces');
await box.fill('212.35'); await page.waitForTimeout(600);
const r1 = await page.locator('main').innerText();
E.check('ISSUE', 'laser issue: carat 212.35 finds C1066', r1.includes('C1066'), '');
await box.fill('4.6'); await page.waitForTimeout(600);
const r2 = await page.locator('main').innerText();
E.check('ISSUE', 'laser issue: size 4.6 finds C1066 (height 4.60)', r2.includes('C1066'));
await box.fill('200-250'); await page.waitForTimeout(600);
const r3 = await page.locator('main').innerText();
E.check('ISSUE', 'laser issue: range 200-250 ct finds C1066', r3.includes('C1066'));
await E.shot(page, 'SEARCH_laser_issue');
await E.go(P, '/polish'); await page.waitForTimeout(1500);
await page.getByRole('button', { name: /^Issue/ }).first().click();
const pb = page.getByLabel('Search pieces'); await pb.fill('0.95'); await page.waitForTimeout(600);
const r4 = await page.locator('main').innerText();
E.check('ISSUE', 'polish issue: height 0.95 finds block B20025', r4.includes('B20025'));
await E.shot(page, 'SEARCH_polish_issue');
// sticky search on Batches and Stock
for (const [url, label] of [['/batches', 'Search batches'], ['/stock', 'Search']]) {
  await E.go(P, url); await page.waitForTimeout(2500); if (url === '/stock') { await page.getByRole('tab', { name: /Chocolate/ }).click(); await page.waitForTimeout(2000); }
  await page.mouse.wheel(0, 2500); await page.waitForTimeout(800);
  const s = page.getByLabel(label, { exact: true }).first(); const bb = await s.boundingBox();
  E.check('ISSUE', `${url}: search box stays on screen after scrolling down`, !!bb && bb.y >= 0 && bb.y < 200, JSON.stringify(bb && Math.round(bb.y)));
  await page.screenshot({ path: 'screenshots/SEARCH_scrolled' + url.replace('/', '_') + '.png' }); await page.mouse.wheel(0, -300); await page.waitForTimeout(800);
  await E.shot(page, url === '/batches' ? 'SEARCH_batches_sticky' : 'SEARCH_stock_sticky');
}
await P.browser.close(); process.exit(0);
