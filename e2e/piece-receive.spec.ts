import { expect, test } from '@playwright/test';
import { expectAccessible, pickPerson, requireStaging } from './helpers';

requireStaging();

// Opens the first job at the laser and checks it; does not submit (staging pieces stay put). Only the laser enters its work (0157): others see "With the laser" and no Receive button.
test('piece receive: laser job → enter work & send @piece-receive', async ({ page }) => {
  await pickPerson(page);
  await page.goto('/laser');
  await expect(page.getByRole('heading', { level: 1, name: 'Laser' })).toBeVisible();
  await expectAccessible(page);
  const atLaser = page.getByRole('heading', { name: /At the laser \((\d+)\)/ });
  const n = Number((await atLaser.textContent().catch(() => ''))?.match(/\((\d+)\)/)?.[1] ?? 0);
  test.skip(n === 0, 'no jobs at the laser on staging');
  await atLaser.locator('xpath=following-sibling::ul[1]').getByRole('button').first().click();
  await expect(page.getByRole('heading', { level: 1, name: /^(?!Laser$)/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Send.* · PIN$/ }).or(page.getByText('With the laser.')).or(page.getByText(/The work can be entered after that/)).or(page.getByText(/Its own group photo/)).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Receive\b/ })).toHaveCount(0);
  await expectAccessible(page);
});
