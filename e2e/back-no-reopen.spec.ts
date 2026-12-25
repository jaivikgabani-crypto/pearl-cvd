import { expect, test } from '@playwright/test';
import { pickPerson, requireStaging, shows } from './helpers';

requireStaging();

// Owner 12-12-2026 video ("ghost touch"): open a seed from Stock, go back within 3 s, and the stuck-screen watch
// (SwRegister) saw the old address again and opened the piece by itself. Going back must stay back.
test('going back quickly does not reopen the screen @nav', async ({ page }) => {
  await pickPerson(page);
  // any list row behaves the same; machines are always there on staging (stock may be empty)
  await page.goto('/machines');
  const row = page.locator('main a[href^="/machine?code="]').first();
  await row.waitFor({ timeout: 20_000 });
  await row.click();
  // a Running machine asks first: Add reading, or open the machine
  const whole = page.getByRole('dialog').locator('a[href^="/machine?code="]:not([href*="do="])'); if (await shows(whole, 3_000)) await whole.click();
  await page.waitForURL(/\/machine\?/, { timeout: 10_000 });
  await page.goBack();
  await page.waitForURL(/\/machines$/, { timeout: 10_000 });
  await page.waitForTimeout(6000);   // past the 3 s watch and its probe
  expect(new URL(page.url()).pathname).toBe('/machines');
});
