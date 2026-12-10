import { expect, test } from '@playwright/test';
import { expectAccessible, pickPerson, requireStaging } from './helpers';

requireStaging();

test('dashboard loads (right now, output, machines) @dashboard', async ({ page }) => {
  await pickPerson(page);
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  await expect(page.getByText('You do not have the right to see reports.')).toHaveCount(0);
  await expect(page.getByText('Right now').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Output').first()).toBeVisible();
  await expectAccessible(page);
});
