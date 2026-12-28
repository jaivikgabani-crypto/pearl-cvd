import { describe, expect, it } from 'vitest';
import { cropDelta, moveRect, resizeEdge, resizeRect, toPixels } from '../src/lib/crop';
import { band, bandPan, clampPan, coast, DECAY, elasticScale, fitIn, frames, INFO_PART, infoLift, infoStays, ONE, pullCloses, pullFade, pullScale, rubber, spring, swipeTo, wheelScale, type Zoom, zoomAt } from '../src/lib/photoGesture';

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

describe('iOS Photos feel', () => {
  it('a rubber band follows less and less, both ways, and never past its size', () => {
    expect(rubber(0, 390)).toBe(0); expect(rubber(100, 390)).toBeGreaterThan(40); expect(rubber(100, 390)).toBeLessThan(55); expect(rubber(-100, 390)).toBeCloseTo(-rubber(100, 390)); expect(rubber(1e6, 390)).toBeLessThan(390);
    expect(band(30, 0, 100, 390)).toBe(30); expect(band(130, 0, 100, 390)).toBeCloseTo(100 + rubber(30, 390)); expect(band(-50, -Infinity, 0, 390)).toBe(-50); expect(band(50, -Infinity, 0, 390)).toBeCloseTo(rubber(50, 390));
  });
  it('a pinch may pass 1× and 5× a little, softly', () => {
    expect(elasticScale(1, 5)).toBe(1); expect(elasticScale(3, 5)).toBe(3); expect(elasticScale(5, 5)).toBe(5);
    expect(elasticScale(0.5, 5)).toBeGreaterThan(0.75); expect(elasticScale(0.5, 5)).toBeLessThan(0.85); expect(elasticScale(0.01, 5)).toBeGreaterThanOrEqual(0.75);
    expect(elasticScale(8, 5)).toBeGreaterThan(5); expect(elasticScale(100, 5)).toBeLessThanOrEqual(6.5);
    const at = { x: 90, y: -120 }; const z = zoomAt(ONE, 0.8, 5, at, at, true); expect(z.s).toBe(0.8); expect(drawn(z, under(ONE, at))).toEqual({ x: 90, y: -120 });
  });
  it('a panning finger is free inside the photo and held back past its edge', () => {
    const fit = { w: 390, h: 292.5 }; expect(bandPan({ s: 2, x: 100, y: 0 }, fit, view)).toEqual({ s: 2, x: 100, y: 0 }); const z = bandPan({ s: 2, x: 295, y: 60 }, fit, view);
    expect(z.x).toBeCloseTo(195 + rubber(100, 390)); expect(z.y).toBeCloseTo(rubber(60, 844));
  });
  it('a spring starts where the finger was, with its speed, and comes to rest', () => {
    expect(spring(100, 0, 0)).toBe(100); expect(spring(100, 0, 0.2)).toBeLessThan(20); expect(spring(100, 0, 1)).toBeCloseTo(0, 3); expect((spring(100, 900, 0.001) - 100) / 0.001).toBeCloseTo(900, -2); expect(spring(100, 0, 0.1), 'no wobble').toBeGreaterThan(0);
  });
  it('a flicked photo slows down; at the edge it overshoots softly and comes back', () => {
    const inside = coast(0, 1, 10_000); expect(inside(0)).toBe(0); expect(inside(1)).toBeCloseTo(1, 2); expect(inside(1e5)).toBeCloseTo(-1 / Math.log(DECAY), 0); expect(inside(400) - inside(300)).toBeLessThan(inside(100));
    const edge = coast(0, 2, 200); const way = Array.from({ length: 200 }, (_, k) => edge(k * 10)); const most = Math.max(...way);
    expect(most).toBeGreaterThan(200); expect(most).toBeLessThan(260); expect(way.at(-1)).toBeCloseTo(200, 1); for (let k = 1; k < way.length; k++) expect(Math.abs(way[k] - way[k - 1])).toBeLessThan(21);   // no jump
    const back = coast(-260, 0, 200); expect(back(0)).toBeCloseTo(-260); expect(back(2000)).toBeCloseTo(-200, 1);
    expect(coast(0, 0, 200)(500)).toBe(0); expect(coast(0, 3, 0)(3000), 'a side that fits stays centred').toBeCloseTo(0, 1);
  });
  it('the moments of a movement start at the start, end exactly at the end, and are not endless', () => {
    const way = frames<[number]>((ms) => [spring(100, 0, ms / 1000)], [0], [0.5]); expect(way[0]).toEqual([100]); expect(way.at(-1)).toEqual([0]); expect(way.length).toBeGreaterThan(20); expect(way.length).toBeLessThan(90);
    expect(frames(() => [1], [0], [0.5], 100).length).toBeLessThan(16);
  });
  it('pulled down the photo gets smaller, to 0.84', () => { expect(pullScale(0, 844)).toBe(1); expect(pullScale(-50, 844)).toBe(1); expect(pullScale(211, 844)).toBeCloseTo(0.92); expect(pullScale(2000, 844)).toBeCloseTo(0.84); });
  it('the Info panel lifts the photo into what stays free, and stays or goes on lift', () => {
    const free = view.h * (1 - INFO_PART);
    for (const fit of [{ w: 390, h: 292.5 }, { w: 390, h: 844 }]) { const l = infoLift(1, fit, view); expect(view.h / 2 + l.y).toBeCloseTo(free / 2); expect(fit.h * l.s).toBeLessThanOrEqual(free + 0.01); }
    expect(infoLift(1, { w: 390, h: 292.5 }, view).s).toBe(1); expect(infoLift(0, { w: 390, h: 844 }, view)).toEqual({ s: 1, y: 0 });
    expect(infoStays(0.5, 0)).toBe(true); expect(infoStays(0.2, 0)).toBe(false); expect(infoStays(0.1, -0.8), 'flicked up').toBe(true); expect(infoStays(0.9, 0.8), 'flicked down').toBe(false);
  });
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
