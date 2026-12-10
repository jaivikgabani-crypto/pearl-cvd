// Lighthouse CI puppeteerScript: sign the staging test device in and pick the test person, so the
// run sheet page and dashboard are measured as an operator sees them (not the /setup redirect).
// Needs E2E_DEVICE_EMAIL, E2E_DEVICE_PASSWORD, E2E_PERSON, E2E_PIN (staging only). Without them it does nothing.
module.exports = async (browser, context) => {
  const { E2E_DEVICE_EMAIL: email, E2E_DEVICE_PASSWORD: password, E2E_PERSON: person, E2E_PIN: pin } = process.env;
  if (!email || !password || !person || !pin || context.__signedIn) return;
  const origin = new URL(context.url).origin;
  const page = await browser.newPage();
  await page.goto(`${origin}/setup`, { waitUntil: 'networkidle0' });
  if (await page.$('input[aria-label="PIN"], [aria-label="Sync status"]') === null) {
    await page.locator('input[autocomplete="username"]').fill(email);
    await page.locator('aria/Password').fill(password);
    await page.locator('aria/Sign in device[role="button"]').click();
  }
  await page.waitForFunction(() => document.body.innerText.includes('Who are you?'), { timeout: 30000 });
  await page.locator(`::-p-text(${person})`).click();
  await page.locator('aria/PIN').fill(pin);
  await page.waitForFunction(() => !document.querySelector('input[aria-label="PIN"]'), { timeout: 15000 });
  context.__signedIn = true;
  await page.close();
};
