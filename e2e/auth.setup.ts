import { expect, test as setup } from '@playwright/test';
import fs from 'node:fs';
import { configured, env } from './helpers';

const file = 'e2e/.auth/device.json';

// Sign the staging test device in once; specs reuse it (incl. IndexedDB, where the app keeps its boot data and outbox).
setup.skip(!configured, 'staging test device not configured');
setup('sign in staging test device', async ({ page }) => {
  fs.mkdirSync('e2e/.auth', { recursive: true });
  await page.goto('/');
  await page.waitForURL('**/setup');
  await page.getByLabel('Device user name or mobile number').fill(env.email);
  await page.getByLabel('Password', { exact: true }).fill(env.password);
  await page.getByRole('button', { name: 'Sign in device' }).click();
  await expect(page.getByText('Who are you?')).toBeVisible({ timeout: 30_000 });
  await page.context().storageState({ path: file, indexedDB: true });
});
