// Devices sign in with a user name or mobile (owner 09-12-2026: no email needed); the admin sees each device's id;
// More rows have icons. Local only: the test device is removed at the end.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import * as E from './engine.mjs';
const NAME = `test-tab-${Date.now() % 100000}`, PASS = 'testpass123';
const P = await E.floorPhone('devlogin', new Date()); const { page } = P;
await E.as(P, 'Jaivik'); await E.onlineSession(P, 'Jaivik');
await E.go(P, '/more'); await page.getByRole('heading', { name: 'More' }).waitFor({ timeout: 20000 });
const rows = page.locator('main li'); const n = await rows.count(); let withIcon = 0;
for (let i = 0; i < n; i++) if (await rows.nth(i).locator('svg').count()) withIcon++;
E.check('DEV', 'every More row has an icon', n > 3 && withIcon === n, `${withIcon}/${n}`);
await page.screenshot({ path: 'screenshots/MORE_icons.png', fullPage: true });
await E.go(P, '/admin?tab=devices'); await page.getByText('Add device (phone / PC)').waitFor({ timeout: 20000 });
E.check('DEV', 'no email box on Add device', await page.locator('input[type="email"]').count() === 0);
await page.getByPlaceholder('Label, e.g. "Masma floor phone 1"').fill('Test tablet');
await page.getByRole('combobox', { name: 'Used for' }).first().selectOption('laser');
await page.getByLabel('Device user name or mobile').fill(NAME);
await page.getByPlaceholder('Password (8+ characters)').fill(PASS);
await page.getByRole('button', { name: 'Create device' }).click();
await page.getByText('Test tablet').first().waitFor({ timeout: 20000 });
const shown = page.getByLabel(`Signs in with ${NAME}`);
E.check('DEV', 'device list shows its user name', await shown.waitFor({ timeout: 15000 }).then(() => true, () => false), NAME);
E.check('DEV', 'guide: how each device looks', await page.getByText('How each device looks to people').isVisible());
await page.getByText('Tap anywhere to close').click().catch(() => {}); await page.waitForTimeout(600);
await shown.scrollIntoViewIfNeeded().catch(() => {}); await page.screenshot({ path: 'screenshots/DEVICES_login.png' });
await page.getByText('How each device looks to people').locator('xpath=ancestor::details').screenshot({ path: 'screenshots/DEVICES_guide.png' });
// a fresh phone signs in with just the name
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const q = await ctx.newPage();
await q.goto(`${E.APP}/setup`);
await q.getByLabel('Device user name or mobile number').fill(NAME.toUpperCase().replace(/-/g, ' '));
await q.getByLabel('Password').fill(PASS); await q.getByRole('button', { name: 'Sign in device' }).click();
const ok = await q.waitForURL((u) => !u.pathname.startsWith('/setup'), { timeout: 20000 }).then(() => true, () => false);
E.check('DEV', 'fresh phone signs in with the user name (any case, spaces)', ok, q.url());
await b.close();
// clean up (local test DB)
E.exec(`update devices set deleted_at = now(), active = false where label = 'Test tablet' and deleted_at is null`);
await P.browser.close(); process.exit(0);
