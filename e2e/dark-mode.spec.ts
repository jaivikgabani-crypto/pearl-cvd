import { expect, test } from '@playwright/test';
import { CONTRAST, env, pickPerson, requireStaging } from './helpers';

requireStaging();

for (const theme of ['light', 'dark'] as const) {
  test(`${theme} mode: text readable on main screens @dark-mode`, async ({ page }) => {
    await page.addInitScript((t) => { try { localStorage.setItem('pearl-theme', t); } catch { /* private mode */ } }, theme);
    await pickPerson(page);
    const bad: string[] = [];
    const check = async (where: string) => {
      await page.waitForTimeout(800);
      const items = (await page.evaluate(CONTRAST)) as { k: number; t: string; cls: string }[];
      for (const x of items) bad.push(`${where} · ${x.k}:1 · "${x.t}" · ${x.cls}`);
    };
    for (const path of ['/', '/machines', `/machine?code=${env.machine}`, '/dashboard', '/batches', '/stock', '/laser', '/polish', '/purchase', '/more']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle').catch(() => {});
      await check(path);
    }
    // forms: end cycle with a result picked (selected option + live results), when the test machine is running
    await page.goto(`/machine?code=${env.machine}`);
    const end = page.getByRole('button', { name: /End cycle/ }).first();
    if (await end.isVisible({ timeout: 10_000 }).catch(() => false)) {
      await end.click();
      await page.getByRole('button', { name: /^Chocolate/ }).click();
      await check('end cycle · Chocolate');
    }
    for (const b of bad) console.log(`[${theme}]`, b);
    expect(bad).toEqual([]);
  });
}
