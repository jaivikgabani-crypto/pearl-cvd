import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';

export const env = {
  email: process.env.E2E_DEVICE_EMAIL ?? '',
  password: process.env.E2E_DEVICE_PASSWORD ?? '',
  person: process.env.E2E_PERSON ?? '',
  pin: process.env.E2E_PIN ?? '',
  machine: process.env.E2E_MACHINE ?? 'PE01',
};
export const configured = !!(env.email && env.password && env.person && env.pin);

/** Call at file level: skip the file when the staging test device is not configured (local runs without secrets, forks). */
export const requireStaging = () => test.skip(!configured, 'staging test device not configured (E2E_DEVICE_EMAIL / E2E_DEVICE_PASSWORD / E2E_PERSON / E2E_PIN)');

/** Type the 4-digit PIN in the PinPad (device keyboard, no on-screen keypad). */
export async function typePin(page: Page, pin = env.pin) {
  const box = page.getByRole('textbox', { name: 'PIN', exact: true }).last();
  // shared-phone signing (0148, allowOther): a "who signs?" sheet comes first; the signed-in person is the "(me)" chip
  const me = signerMe(page);
  await box.or(me).first().waitFor();
  if (!(await box.isVisible()) && (await me.isVisible())) await me.click();
  await box.waitFor();
  await box.fill(pin);
}
const signerMe = (page: Page) => page.getByRole('button', { name: /\(me\)/ }).first();

/** The test person's name on "Who are you?": the picker shows only the current shift, so open "Show all staff" when they are off shift. */
export async function personButton(page: Page) {
  const b = page.getByRole('button', { name: new RegExp(env.person) }).first();
  const all = page.getByRole('button', { name: /^Show all staff/ });
  if (!(await b.isVisible()) && (await all.isVisible())) await all.click();
  return b;
}
/** From the person picker: pick the test person and enter their PIN. */
export async function pickPerson(page: Page) {
  await page.goto('/');
  await expect(page.getByText('Who are you?')).toBeVisible();
  await personButton(page).then((b) => b.click());
  await typePin(page);
  await expect(page.getByRole('textbox', { name: 'PIN', exact: true })).toHaveCount(0);
}

/** axe check on the current page: fail on serious/critical issues only. */
export async function expectAccessible(page: Page) {
  // let fade-ins finish: mid-animation text is semi-transparent and axe reports false contrast failures
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'), null, { timeout: 5_000 }).catch(() => {});
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  // each failing element: its selector, text and axe's reason (e.g. colours and ratio), so a CI log is enough to fix it
  for (const v of bad) for (const n of v.nodes) console.log(`[axe] ${v.id} ${n.target.join(' ')} | ${n.html.slice(0, 160)} | ${n.failureSummary?.replace(/\s+/g, ' ').slice(0, 240)}`);
  expect(bad.map((v) => `${v.impact}: ${v.id} (${v.nodes.length}) ${v.help}`)).toEqual([]);
}

/** True once the element is visible (isVisible() does not wait, so it raced the page load and skipped specs). */
export const shows = (l: Locator, timeout = 15_000) => l.waitFor({ state: 'visible', timeout }).then(() => true, () => false);

/** Open the hourly reading form on the test machine (must be Running), bump Temp by 1 so the reading counts as changed. */
export async function openReading(page: Page) {
  await pickPerson(page);
  await page.goto(`/machine?code=${env.machine}&do=reading`);
  const temp = page.getByLabel('Temp', { exact: true });
  const running = await shows(temp);
  test.skip(!running, `${env.machine} is not Running on staging; start a cycle on it to test readings`);
  const now = Number((await temp.inputValue()) || '900');
  await temp.fill(String((Number.isFinite(now) ? now : 900) + 1));
}

/** Save (no "& next"), then sign with PIN. */
/** Tap save on the reading form, up to the PIN dialog. A reading saved on this machine in the last 15 min (an earlier run) asks first: confirm it. */
export async function tapSaveReading(page: Page) {
  // a reading needs 3 photos inside the machine (owner 14-12-2026): attach 3 small test images
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  // CI has no photo storage: answer the photo link requests and the uploads here, so the reading's photos count as
  // uploaded and the reading syncs (owner 14-12-2026 made 3 photos required). Tests only; the app is unchanged.
  await page.route('**/api/photos', async (route) => {
    const body = route.request().postDataJSON() as { op?: string; items?: unknown[] } | null;
    if (body?.op === 'put') await route.fulfill({ json: { links: (body.items ?? []).map((_, i) => ({ url: `https://photos.e2e.invalid/${Date.now()}-${i}`, headers: {} })) } });
    else await route.fulfill({ json: { urls: {} } });
  });
  await page.route('https://photos.e2e.invalid/**', (route) => route.fulfill({ status: 200, body: '' }));
  // the Gallery input (owner 19-12-2026: Camera and Gallery buttons); picked photos open the crop, ✓ keeps them as taken
  const file = page.locator('section[aria-label="Observation"] input[type="file"]:not([capture])');
  if (await file.count()) {
    await file.setInputFiles([1, 2, 3].map((i) => ({ name: `reading-${i}.png`, mimeType: 'image/png', buffer: png })));
    await page.getByRole('button', { name: 'Save photos' }).click();
    // photos are added async (compress + local DB); a Save tapped before that sees 0 photos and stops at "Take 3 more photos"
    // ^ : the add-photo button only, not each photo's own "Open …" button (15-12-2026)
    await expect(page.getByRole('button', { name: /^Photos inside the machine · 3 of 3.* · Camera$/ })).toBeVisible({ timeout: 15_000 });
  }
  // every value is needed for an hourly reading (owner 14-12-2026): fill any blank one (the staging machine may have no earlier reading)
  for (const label of ['Temp', 'Power', 'RP', 'Chamber Set', 'Chamber Act.', 'Plenum Set', 'Plenum Act.', 'H2']) {
    const box = page.locator(`input[aria-label="${label}"]`).first();   // a number box: not role textbox
    if ((await box.count()) && !(await box.inputValue())) await box.fill('100');
  }
  const only = page.getByRole('button', { name: 'Save only' });
  await ((await only.isVisible()) ? only : page.getByRole('button', { name: /Save reading|Save & next/ })).click();
  const pinBox = page.getByRole('textbox', { name: 'PIN', exact: true }).last().or(signerMe(page)), again = page.getByRole('button', { name: 'Save anyway' });
  // on a stop, say what the screen shows (alerts, highlighted boxes) instead of a bare timeout (15-12-2026)
  await pinBox.or(again).first().waitFor({ timeout: 20_000 }).catch(async (e) => {
    const alerts = await page.getByRole('alert').allInnerTexts().catch(() => []);
    const empty = await page.locator('input[aria-label]').evaluateAll((els) => els.filter((x) => !(x as HTMLInputElement).value).map((x) => x.getAttribute('aria-label'))).catch(() => []);
    const buttons = await page.getByRole('button').allInnerTexts().catch(() => []);
    throw new Error(`No PIN after Save. Alerts: ${JSON.stringify(alerts)} | empty inputs: ${JSON.stringify(empty)} | buttons: ${JSON.stringify(buttons.map((b) => b.trim()).filter(Boolean).slice(0, 25))} | ${e}`);
  });
  if (await again.isVisible()) await again.click();
}
export async function saveReading(page: Page, pin = env.pin) {
  await tapSaveReading(page);
  await typePin(page, pin);
}

// Light and dark mode (owner 12-12-2026: new UI must work in both; "a lot of text and elements not visible in dark mode"): every visible text's colour against the
// colour really behind it (canvas-resolved, so color-mix / oklab palette colours are read too; axe skips those). Fails under 3:1.
export const CONTRAST = `
// In-page: every visible text node's colour vs the colour actually behind it (WCAG ratio). Returns failing items.
(() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const [r, g, b, a] = cx.getImageData(0, 0, 1, 1).data; return [r, g, b, a / 255]; };
  // canvas premultiplies on read; fill on a cleared pixel gives straight rgb with alpha
  const over = (top, bot) => { const a = top[3]; return [top[0] * a + bot[0] * (1 - a), top[1] * a + bot[1] * (1 - a), top[2] * a + bot[2] * (1 - a), 1]; };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const pageBg = rgba(getComputedStyle(document.body).backgroundColor);
  const bgOf = (el) => { const stack = []; for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); const c = rgba(s.backgroundColor); if (c[3] > 0) stack.push(c); if (c[3] >= 0.99) break; }
    let col = document.documentElement.getAttribute('data-theme') === 'dark' ? [0, 0, 0, 1] : [255, 255, 255, 1]; for (let i = stack.length - 1; i >= 0; i--) col = over(stack[i], col); return col; };
  const opac = (el) => { let o = 1; for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o; };
  const out = []; const seen = new Set();
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const t = n.textContent.replace(/\s+/g, ' ').trim(); if (!t) continue;
    const el = n.parentElement; if (!el || seen.has(el)) continue; seen.add(el);
    if (el.closest('svg,[aria-hidden="true"],button[disabled],[inert]')) continue;
    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
    const s = getComputedStyle(el); if (s.visibility !== 'visible' || s.display === 'none') continue;
    const o = opac(el); if (o < 0.5) continue;   // deliberately faded (disabled)
    const bg = bgOf(el); let fg = rgba(s.color); fg = over([fg[0], fg[1], fg[2], fg[3] * o], bg);
    const k = ratio(fg, bg);
    if (k < 3) out.push({ k: Math.round(k * 100) / 100, t: t.slice(0, 50), cls: (el.className?.baseVal ?? el.className ?? '').toString().slice(0, 140), fg: s.color, bgc: getComputedStyle(el).backgroundColor, path: (() => { const p = []; for (let e = el; e && p.length < 3; e = e.parentElement) p.push(e.tagName.toLowerCase() + (e.getAttribute('aria-label') ? \`[\${e.getAttribute('aria-label').slice(0, 20)}]\` : '')); return p.join('<'); })() });
  }
  return out;
})()
`;
