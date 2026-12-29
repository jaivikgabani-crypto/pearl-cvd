import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLEAR, clearOf, isHidden, keyboardInset, placeDelta, topDelta } from '../src/lib/focus';

// the focus area (owner 23-12-2026): 390 × 844 phone, 300 px keyboard → 544 px visible. PR 160: no bar of ours on it; the lowest CLEAR px stay free for Safari's address pill and its ∧ ∨ ✓ row
const view = { top: 0, height: 544 };
const after = (b: { top: number; bottom: number }, d: number) => ({ top: b.top - d, bottom: b.bottom - d });
describe('focus area above the phone keyboard', () => {
  it('a box behind the keyboard comes up only as far as needed, never to the middle', () => {
    const b = { top: 600, bottom: 690 }; const x = after(b, placeDelta(b, view));
    expect(x.bottom).toBe(544 - CLEAR); expect(placeDelta({ top: 440, bottom: 500 }, view)).toBe(500 - (544 - CLEAR));   // the next row of a table: one small step
  });
  it('a box that already sits well does not move the page', () => { expect(placeDelta({ top: 200, bottom: 290 }, view)).toBe(0); });
  it('a box flush on the keyboard is moved up, one under the notch down', () => {
    expect(placeDelta({ top: 420, bottom: 490 }, view)).toBeGreaterThan(0); expect(placeDelta({ top: 378, bottom: 448 }, view)).toBe(0); expect(placeDelta({ top: 10, bottom: 90 }, { top: 47, height: 497 })).toBeLessThan(0);
  });
  it('a tall block starts at the top instead of losing its label', () => {
    const b = { top: 300, bottom: 780 }; expect(after(b, placeDelta(b, view)).top).toBe(8);
  });
  it('an iPhone that slid its visible part down: the strip moves with it', () => {
    const b = { top: 700, bottom: 760 }; expect(placeDelta(b, { top: 300, height: 544 })).toBeGreaterThan(0); expect(placeDelta({ top: 500, bottom: 560 }, { top: 300, height: 544 })).toBe(0);
    expect(keyboardInset(844, 544, 300)).toBe(0); expect(keyboardInset(844, 544, 150)).toBe(150);
  });
  it('any box, anywhere on the page, on small and large phones: 80 to 100 px clear above the keyboard, and below what stays on top', () => {
    for (const [h, kb] of [[667, 291], [740, 320], [844, 336], [932, 346]]) for (const slid of [0, 180]) for (const stay of [0, 47, 95]) for (let top = -900; top < 2400; top += 37) for (const high of [48, 74, 150]) {
      const v = { top: slid + stay, height: h - kb - stay }, b = { top, bottom: top + high }; const x = after(b, placeDelta(b, v)); expect(isHidden(x, v), `${h} ${top} ${high}`).toBe(false); if (h - kb - stay >= 176) expect(slid + h - kb - x.bottom).toBeGreaterThanOrEqual(80);
    }
  });
  it('the holder map with its box starts at the top; a phone on its side keeps the box in sight with less room', () => {
    const b = { top: 500, bottom: 760 }; expect(after(b, topDelta(b, view))).toEqual({ top: 8, bottom: 268 }); expect(topDelta({ top: 308, bottom: 500 }, { top: 300, height: 544 })).toBe(0);
    expect(clearOf(544)).toBe(CLEAR); const low = { top: 0, height: 140 }, box = { top: 300, bottom: 348 }; expect(clearOf(140)).toBe(60); expect(isHidden(after(box, placeDelta(box, low)), low)).toBe(false);
  });
  it('no keyboard bar of our own anywhere, and the room it needs is in the page and the sheets', () => {
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
    expect(walk('src').filter((f) => /\.(tsx?|css)$/.test(f) && /FocusBar|KbBar|data-kb-bar|--kb-bar/.test(readFileSync(f, 'utf8')))).toEqual([]);
    const css = readFileSync('src/app/globals.css', 'utf8'); expect(css).toMatch(/html\[data-kb\] \.kb-room \{ padding-bottom: calc\(var\(--kb-h, 0px\) \+ 8rem\)/); expect(css).toMatch(/\.kb-scroll:has\(:is\(input, select, textarea\):focus\) \{ padding-bottom: 7rem/);
    expect(readFileSync('src/components/ui/Sheet.tsx', 'utf8')).toContain('kb-scroll'); expect(readFileSync('src/components/AppShell.tsx', 'utf8')).toMatch(/watchKeyboard\(\)[\s\S]*kb-room/);
  });
});
