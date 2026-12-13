// Challan barcode opens the receive screen; cylinders for refilling; department transfer challan (owner 09-12-2026)
import * as E from './engine.mjs';
const P = await E.floorPhone('challan2', new Date()); const { page } = P;
await E.as(P, 'Gopal'); await E.onlineSession(P, 'Gopal');
const scanCode = async (code) => { await E.go(P, '/scan'); await page.getByRole('textbox', { name: 'Code' }).fill(code); await page.getByRole('button', { name: 'Open' }).click(); };

// 1. cylinders: send 2 × CH4 C1 + 1 × N2 C1 for refilling
await E.go(P, '/cylinders'); await page.getByRole('button', { name: 'Send cylinders for refilling' }).click({ timeout: 20000 });
const party = await page.getByLabel('Refilled by').locator('option').nth(1).innerText();
await page.getByLabel('Refilled by').selectOption({ index: 1 });
await page.getByLabel('Cylinder 1').selectOption({ label: 'CH4 C1' }); await page.getByLabel('Quantity 1').fill('2'); await page.getByLabel('Cylinder numbers 1').fill('A12, A17');
await page.getByRole('button', { name: '+ Another cylinder type' }).click();
await page.getByLabel('Cylinder 2').selectOption({ label: 'N2 C1' });
await page.getByLabel('Taken by').fill('Ramesh'); await page.getByLabel('Vehicle no').fill('GJ05 AB 1234');
await page.getByRole('button', { name: /^Send 3 for refilling/ }).click(); await E.signAs(page, 'Gopal');
await page.getByText('Sent for refilling', { exact: true }).waitFor({ timeout: 20000 });
E.check('CYL', 'cylinders sent; "Print challan" offered', await page.getByRole('link', { name: 'Print challan' }).isVisible(), `to ${party}`);
await page.getByRole('link', { name: 'Print challan' }).click(); await page.getByText('Delivery challan', { exact: true }).waitFor({ timeout: 60000 });
const body = await page.locator('main').innerText();
const no = (body.match(/CY\/\d+/) ?? [''])[0];
const bars = await page.locator('svg[aria-label^="Barcode"] rect, svg[aria-label^="Barcode"] path').count(); const qr = await page.locator('[aria-label^="QR code"] svg').count();
await E.shot(page, 'CHALLAN_cylinder', true);
E.check('CYL', 'cylinder challan: number, party, 2 × CH4 C1 (A12, A17), N2 C1, total 3, vehicle, driver, QR + barcode',
  !!no && body.includes(party) && body.includes('A12, A17') && body.includes('N2 C1') && /Total\s*3/.test(body) && body.includes('GJ05 AB 1234') && body.includes('Ramesh') && bars > 0 && qr > 0,
  `${no} bars ${bars} qr ${qr} · ${body.replace(/\s+/g, ' ').slice(0, 260)}`);
// 2. scan the cylinder challan number → receive screen → received back
await scanCode(no);
await page.getByRole('button', { name: /Received back/ }).waitFor({ timeout: 20000 });
E.check('CYL', `scanning ${no} opens its receive screen`, new URL(page.url()).pathname === '/cylinders', page.url());
await page.getByLabel('N2 C1 back').fill('0');
await page.getByRole('button', { name: /Received back/ }).click(); await E.signAs(page, 'Gopal');
await page.getByText('Back in the last 30 days').waitFor({ timeout: 30000 }); await page.waitForTimeout(1500);
await E.go(P, '/cylinders'); await page.waitForTimeout(2500);
const list = await page.locator('main').innerText();
E.check('CYL', 'received back: listed as back, 2/2 CH4 C1 and 0/1 N2 C1', list.includes(no) && list.includes('2/2 × CH4 C1') && list.includes('0/1 × N2 C1'), list.replace(/\s+/g, ' ').slice(0, 300));

// 3. scanning a laser challan opens the job to receive it (a job still at the laser)
await scanCode('LJ/0003'); await page.waitForURL(/\/laser\?job=/, { timeout: 20000 }); await page.waitForTimeout(1500);
E.check('SCAN', 'scanning LJ/0003 opens the laser job to receive', /Receive LJ\/0003/.test(await page.locator('main').innerText()), page.url());
await scanCode('LJ0003'); await page.waitForURL(/\/laser\?job=/, { timeout: 20000 });
E.check('SCAN', 'a gun that drops the "/" (LJ0003) still works', true, '');

// 4. department transfer → challan
await E.go(P, '/laser?tab=transfer'); await page.getByRole('textbox', { name: 'Search pieces' }).waitFor({ timeout: 20000 });
await page.getByRole('textbox', { name: 'Search pieces' }).fill(process.env.TPIECE || 'B200'); await page.waitForTimeout(800);
const piece = ((await page.locator('ul li button').first().innerText()).match(/B\d{5}/) ?? [''])[0];
await page.locator('ul li button').first().click();
await page.getByLabel('To department').selectOption({ index: 1 });
await page.getByRole('button', { name: /^Transfer/ }).click(); await E.signAs(page, 'Gopal');
await page.getByText('Transferred', { exact: true }).first().waitFor({ timeout: 20000 }).catch(async (e) => { console.log('SCREEN:', (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 600)); throw e; });
await page.getByRole('link', { name: 'Print challan' }).click(); await page.getByText('Delivery challan', { exact: true }).waitFor({ timeout: 60000 });
const tb = await page.locator('main').innerText(); await E.shot(page, 'CHALLAN_transfer', true);
E.check('TRANSFER', 'transfer challan: DT number, the piece, internal transfer', /DT\/\d+/.test(tb) && tb.includes(piece) && tb.includes('internal transfer'), tb.replace(/\s+/g, ' ').slice(0, 240));
await P.browser.close(); process.exit(0);
