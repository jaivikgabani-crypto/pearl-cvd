import { describe, expect, it } from 'vitest';
import { cropDelta, moveRect, resizeEdge, resizeRect, toPixels } from '../src/lib/crop';
import { clampPan, fitIn, ONE, pullCloses, pullFade, swipeTo, wheelScale, type Zoom, zoomAt } from '../src/lib/photoGesture';

const view = { w: 390, h: 844 };
/** where a point of the photo (measured from its middle at 1×) is drawn */
const drawn = (z: Zoom, p: { x: number; y: number }) => ({ x: z.x + p.x * z.s, y: z.y + p.y * z.s });
const under = (z: Zoom, q: { x: number; y: number }) => ({ x: (q.x - z.x) / z.s, y: (q.y - z.y) / z.s });

describe('photo viewer gestures', () => {
  it('a swipe past 20 % of the width, or a flick, goes on; else it springs back', () => {
    expect(swipeTo(-79, 0, 390)).toBe(1); expect(swipeTo(79, 0, 390)).toBe(-1); expect(swipeTo(-77, 0, 390)).toBe(0); expect(swipeTo(0, 0, 390)).toBe(0);
    expect(swipeTo(-30, -0.8, 390)).toBe(1); expect(swipeTo(30, 0.8, 390)).toBe(-1); expect(swipeTo(-10, -0.8, 390)).toBe(0); expect(swipeTo(-200, 0.8, 390), 'pulled back at the end').toBe(0);
  });
  it('zoom keeps the point under the fingers, also when they travel, between 1× and the most', () => {
    const at = { x: 90, y: -120 }; const p = under(ONE, at); const z = zoomAt(ONE, 2.5, 5, at); expect(z.s).toBe(2.5); expect(drawn(z, p).x).toBeCloseTo(90); expect(drawn(z, p).y).toBeCloseTo(-120);
    const to = { x: 40, y: 10 }, q = under(z, at), y = zoomAt(z, 4, 5, at, to); expect(drawn(y, q).x).toBeCloseTo(40); expect(drawn(y, q).y).toBeCloseTo(10);
    expect(zoomAt(z, 9, 5, at).s).toBe(5); expect(zoomAt(z, 0.4, 5, at)).toEqual(ONE);
  });
  it('a zoomed photo cannot be pulled off its own edges; a side that still fits stays centred', () => {
    const fit = fitIn({ w: 4000, h: 3000 }, view); expect(fit).toEqual({ w: 390, h: 292.5 });
    expect(clampPan({ s: 2, x: 999, y: 999 }, fit, view)).toEqual({ s: 2, x: 195, y: 0 }); const z = clampPan({ s: 5, x: -9999, y: -9999 }, fit, view); expect(z.x).toBe(-780); expect(z.y).toBeCloseTo(-(292.5 * 5 - 844) / 2);
    expect(clampPan({ s: 1, x: 50, y: 50 }, fit, view)).toEqual(ONE); expect(fitIn({ w: 0, h: 0 }, view)).toEqual(view);
  });
  it('a pull down fades the black and closes when it went far or was flicked, not when pushed back', () => {
    expect(pullFade(0, 844)).toBe(1); expect(pullFade(200, 844)).toBeLessThan(0.7); expect(pullFade(5000, 844)).toBe(0.15);
    expect(pullCloses(141, 0, 844)).toBe(true); expect(pullCloses(60, 0, 844)).toBe(false); expect(pullCloses(40, 0.9, 844)).toBe(true); expect(pullCloses(10, 0.9, 844)).toBe(false); expect(pullCloses(300, -0.6, 844)).toBe(false);
  });
  it('the wheel zooms in upwards, a trackpad pinch faster', () => { expect(wheelScale(1, -100, false)).toBeGreaterThan(1); expect(wheelScale(2, 100, false)).toBeLessThan(2); expect(wheelScale(1, -50, true)).toBeGreaterThan(wheelScale(1, -50, false)); });
});

describe('cropping while zoomed', () => {
  const W = 4032, H = 3024, fit = { w: 350, h: 262.5 };
  for (const s of [1, 1.7, 2.5, 4]) it(`${s}×: the crop edge follows the finger to the pixel`, () => {
    const stage = { width: fit.w * s, height: fit.h * s }; const r = { x: 0.2, y: 0.2, w: 0.6, h: 0.6 };
    const d = cropDelta(40, 30, stage); const px = toPixels(resizeRect(r, 'nw', d.dx, d.dy, 1, 1, null), W, H);   // 40 × 30 screen px
    expect(Math.abs(px.sx - (0.2 * W + (40 / stage.width) * W))).toBeLessThanOrEqual(0.5); expect(Math.abs(px.sy - (0.2 * H + (30 / stage.height) * H))).toBeLessThanOrEqual(0.5);
    expect(Math.abs(px.sx + px.sw - 0.8 * W)).toBeLessThanOrEqual(1);   // the opposite corner stays
    const e = resizeEdge(r, 'e', cropDelta(-40, 0, stage).dx, 0); expect(e.w * stage.width).toBeCloseTo(0.6 * stage.width - 40); const m = moveRect(r, d.dx, d.dy); expect((m.x - r.x) * stage.width).toBeCloseTo(40); expect(m.w).toBe(r.w);
  });
  it('the photo stays reachable: its handles come 20 px inside the area, never further', () => {
    const area = { w: 390, h: 500 }; const z = clampPan({ s: 4, x: 9999, y: 9999 }, fit, area, 20); expect((fit.w * 4) / 2 - z.x).toBeCloseTo(195 - 20); expect((fit.h * 4) / 2 - z.y).toBeCloseTo(250 - 20);
    expect(clampPan({ s: 1, x: 80, y: 80 }, fit, area, 20)).toEqual(ONE);
  });
});
