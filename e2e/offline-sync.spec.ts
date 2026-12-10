import { expect, test } from '@playwright/test';
import { expectAccessible, openReading, requireStaging, saveReading } from './helpers';

requireStaging();

test('offline: save a reading with no network, then it syncs when back online @offline-sync', async ({ page, context }) => {
  await openReading(page);
  await context.setOffline(true);
  await saveReading(page);                                   // PIN is checked offline against the cached hash
  await expect(page.getByLabel('Sync status')).toContainText(/Offline.*waiting|waiting/, { timeout: 15_000 });
  await expectAccessible(page);
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online'))).catch(() => {});   // the page may navigate after save; the browser fires 'online' itself
  await expect(page.getByLabel('Sync status')).toContainText('Synced', { timeout: 30_000 });
});
