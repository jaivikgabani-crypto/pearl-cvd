import { expect, test } from '@playwright/test';
import { env, expectAccessible, pickPerson, requireStaging, shows } from './helpers';

requireStaging();

// Run sheet = the machine screen: board → machine → its next action form (opened, checked, left without saving).
test('run sheet entry: machine board → machine → action form @run-sheet', async ({ page }) => {
  await pickPerson(page);
  await page.goto('/machines');
  await page.getByText(env.machine, { exact: true }).first().click();
  // a Running machine asks first: Add reading, or open the machine
  const whole = page.getByRole('dialog').locator(`a[href="/machine?code=${env.machine}"]`); if (await shows(whole, 3_000)) await whole.click();
  await expect(page.getByRole('heading', { level: 1, name: env.machine })).toBeVisible();
  await expectAccessible(page);
  const action = page.getByRole('button', { name: /Start cycle|Add reading|Make a new batch here|Cleaning checklist|Continue checklist/ }).first();
  const reading = page.getByLabel('Temp', { exact: true });   // a Running machine opens straight on the reading form
  await shows(action.or(reading).first());
  if (await reading.isVisible()) return;                          // already checked by expectAccessible above
  test.skip(!(await action.isVisible()), `${env.machine} has no run-sheet action for this person`);
  const label = (await action.textContent()) ?? '';
  await action.click();
  if (/Start cycle/.test(label)) await expect(page.getByText(/Start cycle \d|Which batch goes in|No batch waiting/).first()).toBeVisible();
  else if (/Add reading/.test(label)) await expect(page.getByLabel('Temp', { exact: true })).toBeVisible();
  else if (/new batch/.test(label)) await expect(page.locator('main')).toContainText(/height|batch/i);
  else await expect(page.locator('main')).toContainText(/step|checklist/i);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('heading', { level: 1, name: env.machine })).toBeVisible();
});
