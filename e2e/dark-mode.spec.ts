import { expect, test } from '@playwright/test';
import { env, pickPerson, requireStaging } from './helpers';

requireStaging();

// Dark mode (owner 12-12-2026: "a lot of text and elements not visible in dark mode"): every visible text's colour against the
// colour really behind it (canvas-resolved, so color-mix / oklab palette colours are read too; axe skips those). Fails under 3:1.
const CHECK = `
// In-page: every visible text node's colour vs the colour actually behind it (WCAG ratio). Returns failing items.
(() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const [r, g, b, a] = cx.getImageData(0, 0, 1, 1).data; return [r, g, b, a / 255]; };
  // canvas premultiplies on read; fill on a cleared pixel gives straight rgb with alpha
  const over = (top, bot) => { const a = top[3]; return [top[0] * a + bot[0] * (1 - a), top[1] * a + bot[1] * (1 - a), top[2] * a + bot[2] * (1 - a), 1]; };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const pageBg = rgba(getComputedStyle(document.body).backgroundColor);
  const bgOf = (el) => { const stack = []; for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); const c = rgba(s.backgroundColor); if (c[3] > 0) stack.push(c); if (c[3] >= 0.99) break; }
    let col = document.documentElement.getAttribute('data-theme') === 'dark' ? [0, 0, 0, 1] : [255, 255, 255, 1]; for (let i = stack.length - 1; i >= 0; i--) col = over(stack[i], col); return col; };
  const opac = (el) => { let o = 1; for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o; };
  const out = []; const seen = new Set();
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const t = n.textContent.replace(/\s+/g, ' ').trim(); if (!t) continue;
    const el = n.parentElement; if (!el || seen.has(el)) continue; seen.add(el);
    if (el.closest('svg,[aria-hidden="true"],button[disabled],[inert]')) continue;
    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
    const s = getComputedStyle(el); if (s.visibility !== 'visible' || s.display === 'none') continue;
    const o = opac(el); if (o < 0.5) continue;   // deliberately faded (disabled)
    const bg = bgOf(el); let fg = rgba(s.color); fg = over([fg[0], fg[1], fg[2], fg[3] * o], bg);
    const k = ratio(fg, bg);
    if (k < 3) out.push({ k: Math.round(k * 100) / 100, t: t.slice(0, 50), cls: (el.className?.baseVal ?? el.className ?? '').toString().slice(0, 140), fg: s.color, bgc: getComputedStyle(el).backgroundColor, path: (() => { const p = []; for (let e = el; e && p.length < 3; e = e.parentElement) p.push(e.tagName.toLowerCase() + (e.getAttribute('aria-label') ? \`[\${e.getAttribute('aria-label').slice(0, 20)}]\` : '')); return p.join('<'); })() });
  }
  return out;
})()
`;

test('dark mode: text readable on main screens @dark-mode', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('pearl-theme', 'dark'); } catch { /* private mode */ } });
  await pickPerson(page);
  const bad: string[] = [];
  for (const path of ['/', '/machines', `/machine?code=${env.machine}`, '/dashboard', '/batches', '/stock', '/laser', '/more']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(800);
    const items = (await page.evaluate(CHECK)) as { k: number; t: string; cls: string }[];
    for (const x of items) bad.push(`${path} · ${x.k}:1 · "${x.t}" · ${x.cls}`);
  }
  for (const b of bad) console.log('[dark]', b);
  expect(bad).toEqual([]);
});
