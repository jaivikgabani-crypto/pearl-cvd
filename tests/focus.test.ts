import { describe, expect, it } from 'vitest';
import { centreDelta, isHidden, KB_BAR, keyboardInset, placeDelta, typedNow } from '../src/lib/focus';

// the focus area (owner 23-12-2026): 390 × 844 phone, 300 px keyboard → 544 px visible, the slim bar on its lower edge
const view = { top: 0, height: 544 };
const after = (b: { top: number; bottom: number }, d: number) => ({ top: b.top - d, bottom: b.bottom - d });
describe('focus area above the phone keyboard', () => {
  it('a box behind the keyboard ends in the middle, clear of the bar', () => {
    const b = { top: 600, bottom: 690 }; const x = after(b, placeDelta(b, view));
    expect(x.top).toBeGreaterThan(100); expect(x.bottom).toBeLessThan(544 - KB_BAR - 64);
  });
  it('a box that already sits well does not move the page', () => { expect(placeDelta({ top: 200, bottom: 290 }, view)).toBe(0); });
  it('a box flush on the bar is moved up, one under the notch down', () => {
    expect(placeDelta({ top: 420, bottom: 490 }, view)).toBeGreaterThan(0); expect(placeDelta({ top: 10, bottom: 90 }, { top: 47, height: 497 })).toBeLessThan(0);
  });
  it('a tall block starts at the top instead of losing its label', () => {
    const b = { top: 300, bottom: 780 }; expect(after(b, centreDelta(b, view)).top).toBeGreaterThanOrEqual(8);
  });
  it('an iPhone that slid its visible part down: the strip moves with it', () => {
    const b = { top: 700, bottom: 760 }; expect(placeDelta(b, { top: 300, height: 544 })).toBeGreaterThan(0); expect(placeDelta({ top: 500, bottom: 560 }, { top: 300, height: 544 })).toBe(0);
    expect(keyboardInset(844, 544, 300)).toBe(0); expect(keyboardInset(844, 544, 150)).toBe(150);
  });
  it('any box, anywhere on the page, on small and large phones: above the bar and below what stays on top', () => {
    for (const [h, kb] of [[667, 291], [740, 320], [844, 336], [932, 346]]) for (const slid of [0, 180]) for (const stay of [0, 47, 95]) for (let top = -900; top < 2400; top += 37) for (const high of [48, 74, 150]) {
      const v = { top: slid + stay, height: h - kb - stay }, b = { top, bottom: top + high }; const x = after(b, placeDelta(b, v)); expect(isHidden(x, v), `${h} ${top} ${high}`).toBe(false);
    }
  });
  it('the bar says what is typed: a half number stays, of a long text the end', () => {
    expect(typedNow({ value: '4.52' })).toBe('4.52'); expect(typedNow({ value: '', validity: { badInput: true } }, '4')).toBe('4'); expect(typedNow({ value: '', validity: { badInput: false } }, '4')).toBe(''); expect(typedNow({ value: 'the corner piece has a crack on its left side' })).toMatch(/^….{25}$/);
  });
});
