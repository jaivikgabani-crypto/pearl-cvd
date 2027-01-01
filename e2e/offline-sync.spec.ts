import { expect, test } from '@playwright/test';
import { expectAccessible, openReading, requireStaging, saveReading } from './helpers';

requireStaging();

// Online-only saves (owner 16-12-2026): an offline Save is refused on the spot, nothing is queued, the form stays filled;
// after reconnecting the same Save goes through.
test('offline: Save with no network is refused and the form stays; reconnect + Save works @offline-sync', async ({ page, context }) => {
  await openReading(page);
  const temp = await page.getByLabel('Temp', { exact: true }).inputValue();
  await context.setOffline(true);
  await expect(page.getByLabel('Sync status')).toContainText('Offline', { timeout: 15_000 });
  await saveReading(page);                                   // PIN is checked offline against the cached hash
  await expect(page.getByText(/No internet — not saved/).first()).toBeVisible({ timeout: 15_000 });
  await expectAccessible(page);
  await expect(page.getByLabel('Temp', { exact: true })).toHaveValue(temp);
  expect(await page.evaluate(() => new Promise<number>((ok) => {
    const r = indexedDB.open('pearl-cvd'); r.onsuccess = () => { const db = r.result;
      if (!db.objectStoreNames.contains('outbox')) return ok(0);
      const q = db.transaction('outbox').objectStore('outbox').getAll(); q.onsuccess = () => ok((q.result as { status: string; kind: string }[]).filter((x) => x.status === 'pending' && x.kind !== 'person_session.open_offline').length); };
  }))).toBe(0);
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online'))).catch(() => {});
  await page.getByRole('alertdialog', { name: 'Not saved' }).getByRole('button', { name: 'OK' }).click();
  await page.getByRole('button', { name: 'Cancel' }).first().click();
  const back = page.getByRole('button', { name: 'Go back' });
  if (await back.isVisible()) await back.click();
  await expect(page.getByLabel('Sync status')).not.toContainText(/Offline|to review/, { timeout: 15_000 });
  await saveReading(page);
  await expect(page.getByRole('alertdialog', { name: 'Not saved' })).toHaveCount(0);
  await expect(page.getByText(/Saved ✓/).first()).toBeVisible({ timeout: 20_000 });
});
