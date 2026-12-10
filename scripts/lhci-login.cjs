// Lighthouse CI puppeteerScript: sign the staging test device in and pick the test person, so the
// run sheet page and dashboard are measured as an operator sees them (not the /setup redirect).
// Needs E2E_DEVICE_EMAIL, E2E_DEVICE_PASSWORD, E2E_PERSON, E2E_PIN (staging only). Without them it does nothing.
// Runs before every URL; it handles each state it can find: device not signed in, person picker, already signed in.
module.exports = async (browser, context) => {
  const { E2E_DEVICE_EMAIL: email, E2E_DEVICE_PASSWORD: password, E2E_PERSON: person, E2E_PIN: pin } = process.env;
  if (!email || !password || !person || !pin) return;
  const origin = new URL(context.url).origin;
  const page = await browser.newPage();
  const state = () => page.evaluate(() => (location.pathname === '/setup' && document.querySelector('input[autocomplete="username"]') ? 'setup'
    : document.body.innerText.includes('Who are you?') ? 'picker'
    : document.querySelector('[aria-label^="Sync status"]') ? 'in' : 'loading'));
  const until = async (ok, ms = 30000) => { const end = Date.now() + ms; let s; while (!ok(s = await state())) { if (Date.now() > end) throw new Error(`lhci-login stuck at ${s}`); await new Promise((r) => setTimeout(r, 300)); } return s; };
  await page.goto(`${origin}/`, { waitUntil: 'networkidle0' });
  let s = await until((x) => x !== 'loading');
  if (s === 'setup') {
    await page.locator('input[autocomplete="username"]').fill(email);
    await page.locator('input[type="password"]').fill(password);
    await page.locator('aria/Sign in device[role="button"]').click();
    s = await until((x) => x === 'picker' || x === 'in');
  }
  if (s === 'picker') {
    await page.locator(`::-p-text(${person})`).click();
    await page.locator('aria/PIN').fill(pin);
    await until((x) => x === 'in', 15000);
  }
  await page.close();
};
