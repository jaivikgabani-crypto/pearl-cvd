// Finger maths of the photo viewer and the cropper (owner 27-12-2026, PR 160): pure, so tests/photoGesture.test.ts can check it.
// A zoomed photo is `translate(x, y) scale(s)` around the middle of its view; points are measured from that middle.
export type Zoom = { s: number; x: number; y: number };
export type Pt = { x: number; y: number };
export type Size = { w: number; h: number };
export const ONE: Zoom = { s: 1, x: 0, y: 0 };
/** black gap between two photos of the carousel */
export const PHOTO_GAP = 16;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v)) || 0;   // never -0

/** the photo as it is drawn at 1×: whole, inside the view */
export const fitIn = (photo: Size, view: Size): Size => { const k = Math.min(view.w / photo.w, view.h / photo.h); return k > 0 && Number.isFinite(k) ? { w: photo.w * k, h: photo.h * k } : view; };
/** a zoomed photo never leaves its edge inside the view; a side that still fits stays in the middle. `slack`: room past the edge (crop handles) */
export const clampPan = (z: Zoom, fit: Size, view: Size, slack = 0): Zoom => {
  const mx = Math.max(0, (fit.w * z.s - view.w) / 2 + slack), my = Math.max(0, (fit.h * z.s - view.h) / 2 + slack);
  return { s: z.s, x: clamp(z.x, -mx, mx), y: clamp(z.y, -my, my) };
};
/** zoom to `s` so that what was under `at` is now under `to` (a pinch whose middle moved; the same point for a tap or the wheel).
 *  `free`: a pinch may pass 1× and the most (`elasticScale` says by how much) and springs back on lift */
export const zoomAt = (from: Zoom, s: number, max: number, at: Pt, to: Pt = at, free = false): Zoom => {
  const s2 = free ? s : clamp(s, 1, max); if (s2 === 1 && !free) return ONE;
  const k = s2 / from.s; return { s: s2, x: to.x - (at.x - from.x) * k, y: to.y - (at.y - from.y) * k };
};
/** let go of a sideways drag: 1 = next photo, -1 = the one before, 0 = spring back. `v` = speed at the end in px/ms */
export const swipeTo = (dx: number, v: number, width: number): -1 | 0 | 1 => {
  const way = dx < 0 ? 1 : -1; const flick = Math.abs(v) > 0.4;
  if (flick && Math.sign(v) !== Math.sign(dx)) return 0;   // pulled back
  return Math.abs(dx) > width * 0.2 || (flick && Math.abs(dx) > 16) ? way : 0;
};
/** how black the backdrop still is while the photo is pulled down */
export const pullFade = (dy: number, height: number) => clamp(1 - dy / (height * 0.6), 0.15, 1);
/** let go of a pull down: does the viewer close? */
export const pullCloses = (dy: number, v: number, height: number) => (v < -0.2 ? false : dy > Math.min(140, height * 0.18) || (v > 0.5 && dy > 32));
/** turning a mouse wheel or pinching a trackpad (ctrl) */
export const wheelScale = (s: number, deltaY: number, pinch: boolean) => s * Math.exp(-deltaY * (pinch ? 0.01 : 0.0015));

// ── iOS Photos feel (PR 161): rubber bands, springs and momentum, all pure ──
/** dragged `d` past an edge: the photo follows less and less, never further than `dim` (the iOS curve) */
export const rubber = (d: number, dim: number) => (dim > 0 ? (Math.sign(d) * dim * 0.55 * Math.abs(d)) / (dim + 0.55 * Math.abs(d)) : 0);
/** a value kept inside lo…hi, with the rubber band past it */
export const band = (v: number, lo: number, hi: number, dim: number) => (v < lo ? lo + rubber(v - lo, dim) : v > hi ? hi + rubber(v - hi, dim) : v);
/** what a pinch asking for `s` shows: below 1× it eases towards 0.75×, above `max` towards `max` + 1.5 */
export const elasticScale = (s: number, max: number) => (s < 1 ? 1 - 0.25 * (1 - Math.exp(-(1 - s) / 0.25)) : s > max ? max + 1.5 * (1 - Math.exp(-(s - max) / 3)) : s);
/** how far a zoomed photo may travel each way */
export const panRoom = (s: number, fit: Size, view: Size): Pt => ({ x: Math.max(0, (fit.w * s - view.w) / 2), y: Math.max(0, (fit.h * s - view.h) / 2) });
/** a finger panning a zoomed photo: free inside, rubber past the edge */
export const bandPan = (z: Zoom, fit: Size, view: Size): Zoom => { const m = panRoom(z.s, fit, view); return { s: z.s, x: band(z.x, -m.x, m.x, view.w), y: band(z.y, -m.y, m.y, view.h) }; };

/** stiffness of every spring (1/s): critically damped, at rest in about 0.4 s */
export const OMEGA = 18;
/** a spring that starts `x0` from rest at speed `v0` (units/s): the distance still to go after `t` seconds */
export const spring = (x0: number, v0: number, t: number, w = OMEGA) => (x0 + (v0 + w * x0) * t) * Math.exp(-w * t);
/** iOS "normal" deceleration: the part of its speed a flick keeps each millisecond */
export const DECAY = 0.998;
/** one axis of a flicked, zoomed photo: it slows down, and past the edge a spring takes its speed, overshoots a little and brings it back.
 *  `v0` px/ms, the edges are ±`max`; returns where it is after `ms` */
export const coast = (x0: number, v0: number, max: number) => {
  const k = -Math.log(DECAY); const free = (t: number) => x0 + (v0 * (1 - Math.exp(-k * t))) / k;
  const out = Math.abs(x0) > max; const end = x0 + v0 / k;
  if (!out && Math.abs(end) <= max) return free;
  const edge = (out ? Math.sign(x0) : Math.sign(end)) * max;
  const t0 = out ? 0 : -Math.log(1 - ((edge - x0) * k) / v0) / k; const v = v0 * Math.exp(-k * t0) * 1000; const from = out ? x0 - edge : 0;
  return (t: number) => (t < t0 ? free(t) : edge + spring(from, v, (t - t0) / 1000));
};
/** the moments of a movement, every STEP ms, until it stands still (the last one is its end): what the browser animates at the screen's own rate */
export const STEP = 1000 / 120;
export const frames = <T extends number[]>(at: (ms: number) => T, end: T, eps: number[], most = 1600): T[] => {
  const out: T[] = [at(0)]; let calm = 0;
  for (let ms = STEP; ms < most && calm < 6; ms += STEP) { const p = at(ms); calm = p.every((v, i) => Math.abs(v - end[i]) < eps[i]) ? calm + 1 : 0; out.push(p); }
  out.push(end); return out;
};

/** how small the photo is while pulled down: 1 at rest, 0.84 from half a screen on */
export const pullScale = (dy: number, height: number) => 1 - 0.16 * clamp(dy / (height * 0.5), 0, 1);

/** the Info panel takes this much of the screen */
export const INFO_PART = 0.56;
/** the stage (the photo, full screen) while the Info panel is `p` of the way in: the photo moves to the middle of what stays free and fits it */
export const infoLift = (p: number, fit: Size, view: Size) => {
  const free = view.h * (1 - INFO_PART); const k = fit.h > 0 ? Math.min(1, free / fit.h) : 1;
  return { s: 1 + (k - 1) * p, y: ((free - view.h) / 2) * p || 0 };
};
/** let go of the Info panel: does it stay open? `p` how far in (0…1), `v` px/ms, up is negative */
export const infoStays = (p: number, v: number) => (Math.abs(v) > 0.35 ? v < 0 : p > 0.35);
