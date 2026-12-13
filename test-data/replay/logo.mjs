// Pearl Exim logo: app bar, sign-in, labels (black, thermal), challan, issue slip, result sheet, icons (owner 09-12-2026)
import * as E from './engine.mjs';
const P = await E.floorPhone('logo', new Date()); const { page } = P;
await E.as(P, 'Gopal'); await E.onlineSession(P, 'Gopal');
await E.go(P, '/'); await page.waitForTimeout(1500);
const bar = page.locator('header img[src="/logo-mark.svg"]');
E.check('LOGO', 'app bar shows the P mark next to Pearl CVD', await bar.isVisible() && await bar.evaluate((i) => i.complete && i.naturalWidth > 0));
await page.screenshot({ path: 'screenshots/LOGO_bar.png', clip: { x: 0, y: 0, width: 412, height: 90 } });
// labels: thermal 50 × 30, black P + PEARL EXIM
await page.evaluate(() => sessionStorage.setItem('pearl-labels', JSON.stringify([{ no: 'S0412', barcode: 'S0412', code: 'S0412', weight: 0.42, length: 7.1, width: 7.0, height: 1.2 }, { no: 'B0099', barcode: 'B0099', code: 'B0099', weight: 1.85 }])));
await E.go(P, '/labels'); await page.locator('.label img[src="/logo-mark-print.svg"]').first().waitFor();
await page.emulateMedia({ media: 'print' }); await page.waitForTimeout(500);
const lab = page.locator('.label').first(); const box = await lab.boundingBox();
const imgOk = await page.locator('.label img').first().evaluate((i) => i.complete && i.naturalWidth > 0);
const fits = await lab.evaluate((el) => el.scrollHeight <= el.clientHeight + 1);
E.check('LOGO', 'label: black P + PEARL EXIM, nothing cut off at 50 × 30 mm', imgOk && fits && (await lab.innerText()).includes('PEARL EXIM'), JSON.stringify(box));
await lab.screenshot({ path: 'screenshots/LOGO_label.png', scale: 'device' });
await page.emulateMedia({ media: 'screen' });
// challan
await E.go(P, '/challan?type=cylinder&ids=57390b82-2f5c-4196-b508-7a77cb6d4984'); await page.getByText('Delivery challan', { exact: true }).waitFor({ timeout: 60000 });
E.check('LOGO', 'challan header shows the logo', await page.locator('.challan img[src="/logo.svg"]').evaluate((i) => i.complete && i.naturalWidth > 0));
await page.emulateMedia({ media: 'print' }); await page.setViewportSize({ width: 794, height: 1123 }); await E.shot(page, 'LOGO_challan_print');
await page.emulateMedia({ media: 'screen' }); await page.setViewportSize({ width: 412, height: 915 }); await E.shot(page, 'LOGO_challan_phone');
// result sheet print
await E.go(P, '/result?q=P1001'); await page.waitForTimeout(3000);
await page.emulateMedia({ media: 'print' }); await page.setViewportSize({ width: 1123, height: 794 }); await page.waitForTimeout(500);
E.check('LOGO', 'result sheet print shows the logo', await page.locator('img[src="/logo.svg"]').isVisible());
await E.shot(page, 'LOGO_result_print');
// sign-in screen (a fresh browser, not signed in) + icons served
const b = await P.browser.newContext(); await b.close(); const ctx = await P.browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 }); const p2 = await ctx.newPage();
await p2.route('**/sw.js', (r) => r.abort());
await p2.goto(`${E.APP}/setup`); await p2.getByRole('button', { name: 'Sign in device' }).waitFor();
E.check('LOGO', 'sign-in screen shows the full logo', await p2.locator('img[src="/logo.svg"]').evaluate((i) => i.complete && i.naturalWidth > 0));
await p2.screenshot({ path: 'screenshots/LOGO_setup.png' });
const icons = await Promise.all(['/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png', '/favicon.ico', '/manifest.webmanifest', '/logo-mark-print.svg'].map(async (u) => `${u} ${(await fetch(`${E.APP}${u}`)).status}`));
E.check('LOGO', 'icons, favicon and manifest served', icons.every((s) => s.endsWith('200')), icons.join(', '));
await ctx.close();
await P.browser.close(); process.exit(0);
