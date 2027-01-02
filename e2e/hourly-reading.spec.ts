import { expect, test } from '@playwright/test';
import { env, expectAccessible, openReading, requireStaging, saveReading } from './helpers';

requireStaging();

test('hourly reading entry: change a value, sign with PIN, saved @hourly-reading', async ({ page }) => {
  await openReading(page);
  await expectAccessible(page);
  await saveReading(page);
  await expect(page.getByRole('textbox', { name: 'PIN', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: env.machine })).toBeVisible();
  await expect(page.getByLabel('Sync status')).not.toContainText(/Offline|to review/, { timeout: 30_000 });
});
