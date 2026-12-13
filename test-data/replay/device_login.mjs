// Devices sign in with a user name or mobile (owner 09-12-2026: no email needed); the admin sees each device's id;
import fs from 'node:fs';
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
// a missing field is said under the button (owner 10-12-2026 "Create device not working")
await page.getByPlaceholder('Label, e.g. "Masma floor phone 1"').fill('Test tablet');
await page.getByRole('button', { name: 'Create device' }).click();
E.check('DEV', 'missing "used for" is said under the button', await page.getByRole('alert').filter({ hasText: 'Choose what the device is used for.' }).waitFor({ timeout: 5000 }).then(() => true, () => false));
await page.getByRole('combobox', { name: 'Used for' }).first().selectOption('laser');
await page.getByLabel('Device user name or mobile').fill(NAME); await page.getByPlaceholder('Password (8+ characters)').fill('short');
await page.getByRole('button', { name: 'Create device' }).click();
E.check('DEV', 'short password is said under the button', await page.getByRole('alert').filter({ hasText: 'at least 8 characters' }).isVisible().catch(() => false));
await page.screenshot({ path: 'screenshots/DEVICES_inline_error.png' });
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
const b = await chromium.launch(fs.existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {}); const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const q = await ctx.newPage();
await q.goto(`${E.APP}/setup`);
await q.getByLabel('Device user name or mobile number').fill(NAME.toUpperCase().replace(/-/g, ' '));
await q.getByLabel('Password').fill(PASS); await q.getByRole('button', { name: 'Sign in device' }).click();
const ok = await q.waitForURL((u) => !u.pathname.startsWith('/setup'), { timeout: 20000 }).then(() => true, () => false);
E.check('DEV', 'fresh phone signs in with the user name (any case, spaces)', ok, q.url());
// switch off / on / remove (owner 10-12-2026)
await page.reload(); await page.getByText('Add device (phone / PC)').waitFor({ timeout: 20000 });
page.on('dialog', (d) => void d.accept());
const row = () => page.locator('li', { has: page.getByLabel(`Signs in with ${NAME}`) });
await row().waitFor({ timeout: 20000 });
await row().getByRole('button', { name: 'Switch off' }).click(); await page.getByText('Tap anywhere to close').click().catch(() => {});
E.check('DEV', 'switched-off device moves to the Switched off list', await page.getByText(/^Switched off \(\d+\)/).last().waitFor({ timeout: 15000 }).then(() => true, () => false));
E.check('DEV', 'DB: device inactive', E.sql(`select active from devices where label = 'Test tablet' and deleted_at is null`)[0]?.active === false);
await q.reload(); await q.waitForTimeout(6000);
const qText = await q.locator('body').innerText();
E.check('DEV', 'the switched-off phone can no longer work (back to sign-in or blocked)', q.url().includes('/setup') || (/switched off by the admin/.test(qText) && !/Who are you/.test(qText)), `${q.url().replace(/.*:3000/, '')} · ${qText.slice(0, 120).replace(/\s+/g, ' ')}`);
await q.screenshot({ path: 'screenshots/DEVICES_off_phone.png' });
await page.getByText(/^Switched off \(\d+\)/).last().click();
await row().getByRole('button', { name: 'Switch on' }).click(); await page.getByText('Tap anywhere to close').click().catch(() => {});
await page.waitForTimeout(1500);
E.check('DEV', 'switch on again', E.sql(`select active from devices where label = 'Test tablet' and deleted_at is null`)[0]?.active === true);
// owner 10-12-2026 "remove does not remove": a refusal is said in red under that device; your own device has no Remove
const me = page.locator('li', { hasText: 'This device' }).first();
E.check('DEV', 'the device in use says "This device" and offers no Remove', await me.count() > 0 && await me.getByRole('button', { name: 'Remove' }).count() === 0);
await page.route('**/api/admin/devices', (r) => r.request().method() === 'PATCH' ? r.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"Not signed in"}' }) : r.continue(), { times: 1 });
await row().getByRole('button', { name: 'Remove' }).click();
const alert = row().getByRole('alert');
E.check('DEV', 'a refused remove is said under the device', await alert.waitFor({ timeout: 10000 }).then(() => alert.innerText(), () => '').then((t) => /sign-in on this screen has ended/.test(t)));
await row().screenshot({ path: 'screenshots/DEVICES_remove_refused.png' });
await row().getByRole('button', { name: 'Remove' }).click(); await page.getByText('Tap anywhere to close').click().catch(() => {});
await row().first().waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
E.check('DEV', 'removed device leaves the list', await row().count() === 0 && E.sql(`select count(*)::int n from devices where label = 'Test tablet' and deleted_at is null`)[0].n === 0);
// its user name is free again
await page.getByPlaceholder('Label, e.g. "Masma floor phone 1"').fill('Test tablet 2');
await page.getByRole('combobox', { name: 'Used for' }).first().selectOption('laser');
await page.getByLabel('Device user name or mobile').fill(NAME); await page.getByPlaceholder('Password (8+ characters)').fill(PASS);
await page.getByRole('button', { name: 'Create device' }).click(); await page.getByText('Tap anywhere to close').click().catch(() => {});
E.check('DEV', 'a removed device frees its user name', await page.getByLabel(`Signs in with ${NAME}`).waitFor({ timeout: 20000 }).then(() => true, () => false));
await b.close();
// people: remove a switched-off person
const PN = `Test Leaver ${Date.now() % 10000}`;
E.exec(`insert into people (name, role, home_site_id, active) select '${PN}', 'viewer', id, false from sites order by code limit 1`);
await E.go(P, '/admin'); await page.getByText(/^Switched off \(\d+\)/).first().click();
const prow = page.getByRole('list', { name: 'Switched off people' }).locator('li', { hasText: PN });
await prow.getByRole('button', { name: 'Remove' }).click(); await page.getByText('Tap anywhere to close').click().catch(() => {});
await page.waitForTimeout(1500);
E.check('DEV', 'switched-off person can be removed (history kept)', E.sql(`select deleted_at is not null gone from people where name = '${PN}'`)[0]?.gone === true && await prow.count() === 0);
// clean up (local test DB)
E.exec(`update devices set deleted_at = now(), active = false where label like 'Test tablet%' and deleted_at is null`);
await P.browser.close(); process.exit(0);
