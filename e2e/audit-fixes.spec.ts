import { expect, test } from '@playwright/test';
import { expectAccessible, pickPerson, requireStaging } from './helpers';

requireStaging();

// The audit of 25-12-2026: what a person ran into on the floor. Nothing is saved here.
test('a slip or a result sheet opened without a number says what to do @audit', async ({ page }) => {
  await pickPerson(page);
  await page.goto('/issue'); await expect(page.getByText(/No slip chosen/)).toBeVisible();
  await page.goto('/result'); await expect(page.getByText(/No batch chosen/)).toBeVisible();
});

test('issue to laser reads a label as a Windows USB scanner types it @audit', async ({ page }) => {
  await pickPerson(page);
  await page.goto('/laser?issue=1');
  const box = page.getByPlaceholder(/^Scan, or type/);
  test.skip(!(await box.waitFor({ timeout: 15_000 }).then(() => true, () => false)), 'this person does not issue to the laser');
  await box.fill('CH Â· PE01-JAN01-26 Â· C99'); await box.press('Enter');
  const said = page.getByRole('status').or(page.getByRole('alert')).filter({ hasText: 'JAN01' }).first();   // no such chocolate: the answer names it, without the broken signs
  await expect(said).toBeVisible(); await expect(said).not.toContainText('Â');
  await expectAccessible(page);
});
