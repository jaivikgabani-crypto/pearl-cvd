// Camera scanning check on a phone viewport with a fake camera that films a printed Pearl label (barcode drawn exactly like /labels prints it).
// The browser's own barcode reader is removed, as on an iPhone, so the bundled zxing reader is what is tested.
// 1) /scan reads the label and opens the piece; 2) Laser → Issue → 📷 Scan adds the piece to the list. Removes its test data afterwards.
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { sql } from './db_apply.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stamp = Date.now(); const email = `e2es-${stamp}@test.pearl.local`; const password = `T${stamp}x!`;
const results = []; const check = (name, ok, extra = '') => { results.push(ok); console.log(ok ? 'PASS' : 'FAIL', name, extra); };
const BC = '3999999983'; const tmp = process.env.TMPDIR || '/tmp'; const y4m = `${tmp}/pearl-scan-${stamp}.y4m`;
let userId, page; const t0 = new Date().toISOString();
const plain = await chromium.launch();
try {
  // film: a 50×25 mm label at ~10 px/mm (phone held a hand away), slightly turned and soft, on a grey bench
  const p0 = await plain.newPage({ viewport: { width: 1280, height: 720 } });
  await p0.setContent(`<body style="margin:0;background:#6b6f76;display:flex;align-items:center;justify-content:center;height:720px">
    <div style="width:500px;height:250px;background:#fff;transform:rotate(-4deg);filter:blur(${process.env.SCAN_BLUR || 0.7}px);padding:15px 20px;box-sizing:border-box;font-family:sans-serif;box-shadow:0 8px 30px #0006">
      <div style="font:900 44px sans-serif">B999999983</div><div style="font-size:20px">E2ES/P00001/B1 · 6.94 ct</div>
      <svg id="b" style="display:block;margin:6px auto 0;height:75px" preserveAspectRatio="none"></svg><div style="text-align:center;font-size:20px">${BC}</div></div>
    <script>${fs.readFileSync('node_modules/jsbarcode/dist/JsBarcode.all.min.js', 'utf8')}</script>
    <script>const el=document.getElementById('b');JsBarcode(el,'${BC}',{format:'CODE128',height:40,width:1,margin:10,displayValue:false,background:'#fff'});
      const w=parseFloat(el.getAttribute('width')),h=parseFloat(el.getAttribute('height'));el.setAttribute('viewBox','0 0 '+w+' '+h);el.removeAttribute('width');el.removeAttribute('height');el.style.width=(w*${process.env.SCAN_PX || 3.75})+'px';</script></body>`);
  await p0.screenshot({ path: `${tmp}/pearl-scan-${stamp}.png` });
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-loop', '1', '-i', `${tmp}/pearl-scan-${stamp}.png`, '-t', '2', '-r', '15', '-pix_fmt', 'yuv420p', y4m]);
  fs.copyFileSync(`${tmp}/pearl-scan-${stamp}.png`, 'scripts/.shots/scan-camera-frame.png');

  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (error) throw error; userId = u.user.id;
  await sql(`do $$ declare masma uuid := (select id from sites where code='MASMA'); begin
    insert into devices(auth_user_id, site_id, label) values ('${userId}', masma, 'E2ES phone');
    insert into people(name, role, home_site_id, pin_hash) values ('E2ES Laser', 'laser', masma, extensions.crypt('4444', extensions.gen_salt('bf', 6)));
    insert into blocks(block_no, barcode, site_id, weight, length, width, height, status) values ('E2ES/P00001/B1', '${BC}', masma, 6.94, 9.7, 9.3, 4.5, 'available');
  end $$;`);

  const browser = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${y4m}`] });
  const ctx = await browser.newContext({ ...devices['Pixel 7'], permissions: ['camera'] });
  await ctx.addInitScript(() => { delete window.BarcodeDetector;
    // record vibrations (owner 02-12-2026: the phone vibrates when a scan is read)
    window.__buzz = []; navigator.vibrate = (p) => { window.__buzz.push(p); sessionStorage.setItem('buzz', JSON.stringify(window.__buzz)); return true; }; });
  page = await ctx.newPage(); page.on('pageerror', (e) => console.log('pageerror', e.message));
  const pin = async (d) => { const box = page.getByRole('textbox', { name: 'PIN', exact: true }).last(); await box.waitFor(); await box.fill(d); await page.waitForTimeout(150); };   // device keyboard (no on-screen keypad)
  await page.goto('http://localhost:3000/setup');
  await page.getByLabel('Device email').fill(email); await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in device' }).click();
  await page.getByRole('button', { name: /E2ES Laser/ }).click(); await pin('4444');
  await page.getByRole('link', { name: 'Laser' }).click(); await page.getByText(/^Pending \(/).waitFor(); await page.waitForTimeout(2500);

  // 1. Scan page: no built-in reader → bundled reader reads the label and opens the piece
  await page.getByRole('link', { name: 'Scan' }).click();
  const t1 = Date.now();
  await page.waitForURL(/\/piece\?q=3999999983/, { timeout: 15000 });
  check('scan page reads the printed label (no built-in reader, like iPhone)', true, `${((Date.now() - t1) / 1000).toFixed(1)} s incl. camera start`);
  check('phone vibrates when the scan is read (one firm buzz)', JSON.parse(await page.evaluate(() => sessionStorage.getItem('buzz') ?? '[]'))[0] === 200);
  check('piece page opens the scanned block', await page.getByText('E2ES/P00001/B1').first().waitFor({ timeout: 15000 }).then(() => true, () => false));

  // 2. Laser → Issue → 📷 Scan: the piece is added as soon as it is read; scanning it again says already in list
  await page.getByRole('link', { name: 'Laser' }).click(); await page.getByText(/^Pending \(/).waitFor();
  await page.getByRole('button', { name: 'Issue', exact: true }).click();
  await page.getByRole('button', { name: 'Scan with camera' }).click();
  await page.getByText(/^Added B999999983 E2ES\/P00001\/B1/).waitFor({ timeout: 15000 });
  check('issue: camera scan adds the piece', true);
  await page.getByText('B999999983 is already in the list').waitFor({ timeout: 10000 });
  check('scan not accepted (already in list) → double buzz', JSON.parse(await page.evaluate(() => sessionStorage.getItem('buzz') ?? '[]')).some((b) => Array.isArray(b) && b.length === 3));
  check('issue: same piece again → already in the list (no double add)', true);
  await page.getByRole('button', { name: /^Done \(1\)/ }).click();
  check('issue: list shows 1 pc after scanning', await page.getByText(/^1 pcs · 6\.940 ct/).isVisible());

  // 2b. PC / desktop: no camera — the barcode gun types the code + Enter (owner 02-12-2026)
  // a PC with a touch screen still has a mouse → barcode gun mode
  const desk = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true });
  const dp = await desk.newPage();
  await dp.goto('http://localhost:3000/setup');
  await dp.getByLabel('Device email').fill(email); await dp.getByLabel('Password').fill(password);
  await dp.getByRole('button', { name: 'Sign in device' }).click();
  await dp.getByRole('button', { name: /E2ES Laser/ }).click(); await dp.getByRole('textbox', { name: 'PIN', exact: true }).fill('4444');
  await dp.getByRole('link', { name: 'Laser' }).click(); await dp.getByText(/^Pending \(/).waitFor(); await dp.waitForTimeout(2500);
  await dp.getByRole('button', { name: 'Issue', exact: true }).click();
  await dp.waitForTimeout(500);
  check('desktop: no camera button on Issue', !(await dp.getByRole('button', { name: 'Scan with camera' }).isVisible()));
  await dp.keyboard.type(BC); await dp.keyboard.press('Enter');
  check('desktop: barcode gun (code + Enter) adds the piece', await dp.getByText(/^1 pcs · 6\.940 ct/).waitFor({ timeout: 10000 }).then(() => true, () => false));
  await dp.getByRole('link', { name: 'Scan' }).click();
  await dp.getByRole('textbox', { name: 'Code' }).fill(`PEARL~${BC}~E2ES/P00001/B1~6.94ct~9.70x9.30x4.50mm`); await dp.keyboard.press('Enter');
  check('gun typing the label QR with ~ instead of | opens the piece', await dp.waitForURL(new RegExp(`/piece\\?q=${BC}(&|$)`), { timeout: 10000 }).then(() => true, () => false), dp.url());
  await dp.getByRole('link', { name: 'Scan' }).click();
  check('desktop: scan page asks for the barcode gun, no camera', await dp.getByText(/barcode gun/).waitFor({ timeout: 10000 }).then(() => true, () => false) && (await dp.locator('video').count()) === 0);
  await desk.close();

  // 3. label: only code + weight + barcode + digits, nothing cut off inside 50×25 mm
  await page.evaluate(() => sessionStorage.setItem('pearl-labels', JSON.stringify([{ no: '221126/10/10/1.21-2.00/SC01/PS274_24', barcode: '1000003678', code: 'S3678', line2: '3.11 ct', weight: 3.11, length: 11.05, width: 9.53, height: 1.46 }])));
  await page.goto('http://localhost:3000/labels'); const lab = page.locator('.label').first(); await lab.waitFor();
  await page.waitForTimeout(300);
  const fit = await lab.evaluate((el) => ({ fits: el.scrollHeight <= el.clientHeight + 1, text: el.textContent, bw: el.querySelector('[aria-label^="QR "]')?.getBoundingClientRect().width, bars: el.querySelectorAll('svg[aria-label^="barcode"]').length, w: el.getBoundingClientRect().width }));
  check('label: long piece number removed, everything fits', fit.fits && !fit.text.includes('221126') && fit.text.includes('S3678') && fit.text.includes('3.11 ct'), JSON.stringify(fit));
  check('label: one large QR only (~26 mm of 50 mm), no barcode', Math.abs(fit.bw / fit.w - 26 / 50) < 0.03 && fit.bars === 0, `${(fit.bw / fit.w * 50).toFixed(1)} mm`);
  await lab.screenshot({ path: 'scripts/.shots/label-preview.png', scale: 'device' });

  // 4. the 50 × 30 label's QR code (details inside) read by the camera → opens the same piece
  const QRCode = createRequire(import.meta.url)('qrcode');
  const qr = await QRCode.toDataURL(`PEARL|${BC}|E2ES/P00001/B1|6.94ct|9.70x9.30x4.50mm`, { errorCorrectionLevel: 'M', margin: 1, width: 400 });
  const p1 = await plain.newPage({ viewport: { width: 1280, height: 720 } });
  await p1.setContent(`<body style="margin:0;background:#6b6f76;display:flex;align-items:center;justify-content:center;height:720px">
    <div style="background:#fff;padding:16px;transform:rotate(-4deg);filter:blur(0.7px)"><img src="${qr}" style="width:190px;height:190px;display:block"></div></body>`);
  await p1.screenshot({ path: `${tmp}/pearl-qr-${stamp}.png` });
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-loop', '1', '-i', `${tmp}/pearl-qr-${stamp}.png`, '-t', '2', '-r', '15', '-pix_fmt', 'yuv420p', `${tmp}/pearl-qr-${stamp}.y4m`]);
  const b2 = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${tmp}/pearl-qr-${stamp}.y4m`] });
  // this read runs as an iPhone: no vibration API → the iOS 18 switch haptic is used (owner 02-12-2026)
  const c2 = await b2.newContext({ ...devices['iPhone 15'], permissions: ['camera'] });
  await c2.addInitScript(() => { delete window.BarcodeDetector; delete Navigator.prototype.vibrate;
    const click = HTMLElement.prototype.click;
    HTMLElement.prototype.click = function () { if (this.querySelector?.('input[switch]')) sessionStorage.setItem('taps', String(Number(sessionStorage.getItem('taps') ?? 0) + 1)); return click.call(this); }; });
  const q2 = await c2.newPage();
  await q2.goto('http://localhost:3000/setup'); await q2.getByLabel('Device email').fill(email); await q2.getByLabel('Password').fill(password);
  await q2.getByRole('button', { name: 'Sign in device' }).click(); await q2.getByRole('button', { name: /E2ES Laser/ }).click();
  await q2.getByRole('textbox', { name: 'PIN', exact: true }).fill('4444'); await q2.waitForTimeout(2000);
  const tq = Date.now(); await q2.getByRole('link', { name: 'Scan' }).click();
  check('label QR (with ct + size) read by the camera opens the piece', await q2.waitForURL(new RegExp(`/piece\\?q=${BC}(&|$)`), { timeout: 15000 }).then(() => true, () => false), `${q2.url()} · ${((Date.now() - tq) / 1000).toFixed(2)} s from tapping Scan`);
  check('QR read: piece number + carats shown at once from the label (before the server answers)', await q2.getByText('E2ES/P00001/B1').first().isVisible() && await q2.getByText(/6\.94 ct/).first().isVisible());
  check('iPhone: scan read gives the haptic tap (switch control)', Number(await q2.evaluate(() => sessionStorage.getItem('taps') ?? 0)) >= 1);
  await b2.close(); fs.rmSync(`${tmp}/pearl-qr-${stamp}.y4m`, { force: true });
  await browser.close();
} catch (e) { check('run', false, e.message.split('\n').slice(0, 3).join(' | ')); await page?.screenshot({ path: 'scripts/.shots/scan-fail.png' }).catch(() => {}); }
finally {
  await plain.close();
  try {
    await sql(`do $$ declare ppl uuid[] := array(select id from people where name like 'E2ES %'); begin
      delete from audit_log where at >= '${t0}'::timestamptz and (device_id in (select id from devices where label='E2ES phone') or person_id = any(ppl));
      delete from piece_events where piece_id in (select id from blocks where block_no like 'E2ES/%'); delete from blocks where block_no like 'E2ES/%';
      delete from sync_inbox where device_id in (select id from devices where label = 'E2ES phone');
      delete from person_sessions where person_id = any(ppl); delete from people where id = any(ppl); delete from devices where label = 'E2ES phone';
    end $$;`);
  } catch (e) { console.log('cleanup error', e.message); }
  if (userId) await admin.auth.admin.deleteUser(userId);
  fs.rmSync(y4m, { force: true });
  console.log(`\n${results.filter(Boolean).length} passed, ${results.filter((x) => !x).length} failed`); process.exit(results.every(Boolean) ? 0 : 1);
}
