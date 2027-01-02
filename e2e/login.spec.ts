import { expect, test } from '@playwright/test';
import { env, expectAccessible, personButton, requireStaging, typePin } from './helpers';

requireStaging();

test('login: person picker + 4-digit PIN (wrong PIN refused, right PIN lets in) @login', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Who are you?')).toBeVisible();
  await expectAccessible(page);
  await (await personButton(page)).click();
  const wrong = env.pin === '0000' ? '1111' : '0000';
  await typePin(page, wrong);
  await expect(page.getByRole('alert').filter({ hasText: /Wrong PIN/ })).toContainText(/Wrong PIN \(\d tries left\)/);   // Next.js adds its own route-announcer alert
  await typePin(page);
  await expect(page.getByRole('textbox', { name: 'PIN', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /· Account$/ })).toBeVisible();   // the header's initials: the profile sheet with Sign out
  await expect(page.getByLabel('Sync status')).toBeAttached();   // empty while all is well
  await expectAccessible(page);
});
