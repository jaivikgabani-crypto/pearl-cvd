import { expect, type Page, test } from '@playwright/test';
import { CONTRAST, env, pickPerson, requireStaging } from './helpers';

requireStaging();

// One test per few screens (31-12-2026): all ten in one test shared one 60 s budget and ran just under it, so a slower staging day failed
// it. And "network quiet" had no limit of its own: one screen that never went quiet used the whole budget.
const GROUPS = { floor: ['/', '/machines', `/machine?code=${env.machine}`], office: ['/dashboard', '/batches', '/stock'], departments: ['/laser', '/polish', '/purchase', '/more'] };

async function check(page: Page, where: string, bad: string[]) {
  await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => {});
  await page.waitForTimeout(800);
  const items = (await page.evaluate(CONTRAST)) as { k: number; t: string; cls: string }[];
  for (const x of items) bad.push(`${where} · ${x.k}:1 · "${x.t}" · ${x.cls}`);
}

for (const theme of ['light', 'dark'] as const) for (const [group, paths] of Object.entries(GROUPS)) {
  test(`${theme} mode: text readable on ${group} screens @dark-mode`, async ({ page }) => {
    await page.addInitScript((t) => { try { localStorage.setItem('pearl-theme', t); } catch { /* private mode */ } }, theme);
    await pickPerson(page);
    const bad: string[] = [];
    for (const path of paths) {
      const from = Date.now();
      await page.goto(path);
      await check(page, path, bad);
      console.log(`[${theme}] ${path} ${Date.now() - from} ms`);   // the CI log says which screen is slow
    }
    // forms: end cycle with a result picked (selected option + live results), when the test machine is running
    if (group === 'floor') {
      const end = page.getByRole('button', { name: /End cycle/ }).first();   // still on the machine's screen
      if (await end.isVisible()) {
        await end.click();
        await page.getByRole('button', { name: /^Chocolate/ }).click({ timeout: 10_000 });
        await check(page, 'end cycle · Chocolate', bad);
      }
    }
    for (const b of bad) console.log(`[${theme}]`, b);
    expect(bad).toEqual([]);
  });
}
