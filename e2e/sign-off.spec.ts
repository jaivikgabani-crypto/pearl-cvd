import { expect, test } from '@playwright/test';
import { env, expectAccessible, openReading, requireStaging, typePin } from './helpers';

requireStaging();

test('sign-off: PIN dialog refuses a wrong PIN and cancel saves nothing @sign-off', async ({ page }) => {
  await openReading(page);
  const only = page.getByRole('button', { name: 'Save only' });
  await ((await only.isVisible()) ? only : page.getByRole('button', { name: /Save reading|Save & next/ })).click();
  await expect(page.getByRole('heading', { name: new RegExp(`Save reading ${env.machine}`) })).toBeVisible();
  await expectAccessible(page);
  await typePin(page, env.pin === '0000' ? '1111' : '0000');
  await expect(page.getByRole('alert').filter({ hasText: /Wrong PIN/ })).toBeVisible();   // Next.js adds its own route-announcer alert
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('textbox', { name: 'PIN', exact: true })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Temp' })).toBeVisible();   // still on the form: nothing saved
});
