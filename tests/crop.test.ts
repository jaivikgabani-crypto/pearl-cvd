import { describe, expect, it } from 'vitest';
import { FULL, initRect, isFull, moveRect, reaspect, resizeEdge, resizeRect, toPixels } from '../src/lib/crop';

const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe('crop maths', () => {
  it('starts centred at 80%', () => {
    const r = initRect(4000, 3000, null);
    near(r.x, 0.1); near(r.y, 0.1); near(r.w, 0.8); near(r.h, 0.8);
  });
  it('keeps 1:1 in pixels on a landscape photo', () => {
    const r = initRect(4000, 3000, 1);
    near(r.w * 4000, r.h * 3000); expect(r.h).toBeLessThanOrEqual(0.8); near(r.x + r.w / 2, 0.5);
  });
  it('keeps 4:3 on a portrait photo', () => {
    const r = initRect(3000, 4000, 4 / 3);
    near((r.w * 3000) / (r.h * 4000), 4 / 3);
  });
  it('moves inside the photo', () => {
    const r = moveRect({ x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, 0.9, -0.9);
    near(r.x, 0.5); near(r.y, 0);
  });
  it('resizes from a corner, opposite corner fixed, clamped to the edge', () => {
    const r = resizeRect({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, 'nw', -0.5, 0.1, 1000, 1000, null);
    near(r.x, 0); near(r.x + r.w, 0.7); near(r.y, 0.3); near(r.y + r.h, 0.7);
  });
  it('resize keeps the aspect and stays in bounds', () => {
    const r = resizeRect({ x: 0.1, y: 0.1, w: 0.4, h: 0.4 }, 'se', 0.9, 0, 1000, 1000, 1);
    near(r.w, r.h); expect(r.x + r.w).toBeLessThanOrEqual(1 + 1e-9); expect(r.y + r.h).toBeLessThanOrEqual(1 + 1e-9);
  });
  it('never shrinks below the minimum', () => {
    const r = resizeRect({ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }, 'se', -1, -1, 1000, 1000, null);
    near(r.w, 0.1); near(r.h, 0.1);
  });
  it('re-aspects around the centre', () => {
    const r = reaspect({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 }, 4000, 3000, 4 / 3);
    near((r.w * 4000) / (r.h * 3000), 4 / 3); expect(r.y).toBeGreaterThanOrEqual(0); expect(r.y + r.h).toBeLessThanOrEqual(1 + 1e-9);
  });
  it('gives whole pixels inside the photo', () => {
    expect(toPixels({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 }, 4000, 3000)).toEqual({ sx: 400, sy: 300, sw: 3200, sh: 2400 });
  });
  it('free crop starts at the full photo and drags one edge', () => {
    expect(isFull(FULL)).toBe(true);
    const r = resizeEdge(FULL, 'w', 0.2, 0); near(r.x, 0.2); near(r.w, 0.8); expect(isFull(r)).toBe(false);
    const s = resizeEdge(r, 's', 0, -0.5); near(s.h, 0.5); near(s.y, 0);
    const t = resizeEdge(s, 'n', 0, 0.9); near(t.y + t.h, 0.5); expect(t.h).toBeGreaterThanOrEqual(0.1 - 1e-9);
    near(resizeEdge(FULL, 'e', 0.3, 0).w, 1);
  });
});
