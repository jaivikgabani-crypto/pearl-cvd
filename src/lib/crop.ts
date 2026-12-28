// Crop rectangle maths for PhotoCrop (owner 16-12-2026: crop at capture time). All in 0..1 of the photo's width/height.
export type Rect = { x: number; y: number; w: number; h: number };
export type Corner = 'nw' | 'ne' | 'sw' | 'se';
const MIN = 0.1;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Height (0..1) for a width (0..1) so the pixel ratio is `aspect` (w/h) on a W×H photo. */
const hFor = (w: number, aspect: number, W: number, H: number) => (w * W) / (aspect * H);

/** ~80% of the photo, centred; with an aspect, the largest such box that fits inside 80%. */
export function initRect(W: number, H: number, aspect: number | null, size = 0.8): Rect {
  let w = size, h = size;
  if (aspect) { h = hFor(w, aspect, W, H); if (h > size) { h = size; w = (h * aspect * H) / W; } }
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

/** A drag in screen pixels as a part of the photo: `stage` is the photo as it is drawn now, so at 3× the same finger moves the box a third as far. */
export const cropDelta = (px: number, py: number, stage: { width: number; height: number }) => ({ dx: px / stage.width, dy: py / stage.height });

/** Drag the whole box, kept inside the photo. */
export function moveRect(r: Rect, dx: number, dy: number): Rect {
  return { ...r, x: clamp(r.x + dx, 0, 1 - r.w), y: clamp(r.y + dy, 0, 1 - r.h) };
}

/** Drag one corner; the opposite corner stays put. With an aspect, the width leads and the height follows. */
export function resizeRect(r: Rect, c: Corner, dx: number, dy: number, W: number, H: number, aspect: number | null): Rect {
  const left = c === 'nw' || c === 'sw', top = c === 'nw' || c === 'ne';
  const ax = left ? r.x + r.w : r.x, ay = top ? r.y + r.h : r.y;          // the fixed corner
  const maxW = left ? ax : 1 - ax, maxH = top ? ay : 1 - ay;
  let w = clamp(r.w + (left ? -dx : dx), MIN, maxW);
  let h = clamp(r.h + (top ? -dy : dy), MIN, maxH);
  if (aspect) {
    h = hFor(w, aspect, W, H);
    if (h > maxH) { h = maxH; w = (h * aspect * H) / W; }
    if (h < MIN) { h = MIN; w = Math.min(maxW, (h * aspect * H) / W); }
  }
  return { x: left ? ax - w : ax, y: top ? ay - h : ay, w, h };
}

/** Switch the aspect: keep the centre, refit inside the photo. */
export function reaspect(r: Rect, W: number, H: number, aspect: number | null): Rect {
  if (!aspect) return r;
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  let w = r.w, h = hFor(w, aspect, W, H);
  if (h > 1) { h = 1; w = (h * aspect * H) / W; }
  if (w > 1) { w = 1; h = hFor(w, aspect, W, H); }
  return { x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h), w, h };
}

/** Whole pixels on the W×H photo. */
export function toPixels(r: Rect, W: number, H: number) {
  const sx = Math.round(r.x * W), sy = Math.round(r.y * H);
  return { sx, sy, sw: Math.max(1, Math.min(W - sx, Math.round(r.w * W))), sh: Math.max(1, Math.min(H - sy, Math.round(r.h * H))) };
}

export type Edge = 'n' | 's' | 'e' | 'w';
/** The whole photo: where the free crop starts (owner 19-12-2026, WhatsApp-style). */
export const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 };
export const isFull = (r: Rect) => r.x <= 0.001 && r.y <= 0.001 && r.w >= 0.999 && r.h >= 0.999;

/** Drag one edge; the opposite edge stays put (free crop). */
export function resizeEdge(r: Rect, e: Edge, dx: number, dy: number): Rect {
  if (e === 'w') { const x2 = r.x + r.w; const x = clamp(r.x + dx, 0, x2 - MIN); return { ...r, x, w: x2 - x }; }
  if (e === 'e') return { ...r, w: clamp(r.w + dx, MIN, 1 - r.x) };
  if (e === 'n') { const y2 = r.y + r.h; const y = clamp(r.y + dy, 0, y2 - MIN); return { ...r, y, h: y2 - y }; }
  return { ...r, h: clamp(r.h + dy, MIN, 1 - r.y) };
}
