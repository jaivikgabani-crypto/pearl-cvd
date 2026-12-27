// Finger maths of the photo viewer and the cropper (owner 27-12-2026, PR 160): pure, so tests/photoGesture.test.ts can check it.
// A zoomed photo is `translate(x, y) scale(s)` around the middle of its view; points are measured from that middle.
export type Zoom = { s: number; x: number; y: number };
export type Pt = { x: number; y: number };
export type Size = { w: number; h: number };
export const ONE: Zoom = { s: 1, x: 0, y: 0 };
/** black gap between two photos of the carousel */
export const PHOTO_GAP = 16;
export const SLIDE = 'transform 240ms cubic-bezier(.25, 1, .5, 1)';
export const SLIDE_MS = 240;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v)) || 0;   // never -0

/** the photo as it is drawn at 1×: whole, inside the view */
export const fitIn = (photo: Size, view: Size): Size => { const k = Math.min(view.w / photo.w, view.h / photo.h); return k > 0 && Number.isFinite(k) ? { w: photo.w * k, h: photo.h * k } : view; };
/** a zoomed photo never leaves its edge inside the view; a side that still fits stays in the middle. `slack`: room past the edge (crop handles) */
export const clampPan = (z: Zoom, fit: Size, view: Size, slack = 0): Zoom => {
  const mx = Math.max(0, (fit.w * z.s - view.w) / 2 + slack), my = Math.max(0, (fit.h * z.s - view.h) / 2 + slack);
  return { s: z.s, x: clamp(z.x, -mx, mx), y: clamp(z.y, -my, my) };
};
/** zoom to `s` so that what was under `at` is now under `to` (a pinch whose middle moved; the same point for a tap or the wheel) */
export const zoomAt = (from: Zoom, s: number, max: number, at: Pt, to: Pt = at): Zoom => {
  const s2 = clamp(s, 1, max); if (s2 === 1) return ONE;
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
