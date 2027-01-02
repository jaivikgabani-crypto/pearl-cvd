'use client';
// Pictures for the block cropper: open a camera photo without filling the phone's memory, straighten one block, encode it small.
// Memory (iPhone Safari): a canvas may hold at most 16.7 million pixels and a 48 MP photo decoded whole takes ~190 MB, so the photo is
// opened once, scaled to at most MAX_PX, and only that copy is kept. Every canvas is emptied as soon as it is used.
import type { Cut, Found, Pixels, Pt } from './plateDetect';
import type { FindJob } from './blockFind';
import { jpegComplete } from './photos';
import { imageSize } from './imageSize';

export const MAX_PX = 16_000_000; const FIND_PX = 1600; export const QUALITY = 0.92;
/** a photo beyond this is refused: even opening it shrunk decodes it whole first (a 48 MP iPhone photo passes) */
export const MAX_SOURCE_PX = 64_000_000; const MAX_UNKNOWN_BYTES = 25 * 1024 * 1024;
export const TOO_BIG = 'This photo is too large for this phone. Take it again at the normal camera size.';
export const NO_MEMORY = 'This phone is short of memory. Close other apps and try again.';
const context = (c: HTMLCanvasElement, o?: CanvasRenderingContext2DSettings) => { const g = c.getContext('2d', o); if (!g) throw new Error(NO_MEMORY); return g; };
export const freeCanvas = (c: HTMLCanvasElement | null | undefined) => { if (c) c.width = c.height = 0; };

/** the photo upright on a canvas of at most MAX_PX */
export async function openPhoto(blob: Blob): Promise<HTMLCanvasElement> {
  const s = await imageSize(blob).catch(() => null);
  // size not readable (HEIC and the like): the file's own weight is the only warning before it is decoded whole
  if (s ? s.w * s.h > MAX_SOURCE_PX : blob.size > MAX_UNKNOWN_BYTES) throw new Error(TOO_BIG);
  const k = s ? Math.min(1, Math.sqrt(MAX_PX / (s.w * s.h))) : 1;
  let src: ImageBitmap | HTMLImageElement; let url: string | null = null;
  try { src = k < 1 ? await createImageBitmap(blob, { resizeWidth: Math.floor(s!.w * k), resizeHeight: Math.floor(s!.h * k), resizeQuality: 'high' }) : await createImageBitmap(blob); }
  catch { url = URL.createObjectURL(blob); src = await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('This photo cannot be opened on this phone.')); i.src = url!; }); }
  const W = 'naturalWidth' in src ? src.naturalWidth : src.width, H = 'naturalHeight' in src ? src.naturalHeight : src.height;
  const f = Math.min(1, Math.sqrt(MAX_PX / (W * H))); const c = document.createElement('canvas'); c.width = Math.floor(W * f); c.height = Math.floor(H * f);
  const g = context(c); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height);
  if ('close' in src) src.close(); if (url) URL.revokeObjectURL(url);
  return c;
}
/** a quarter turn to the right; the old canvas is emptied */
export function turnPhoto(c: HTMLCanvasElement): HTMLCanvasElement {
  const o = document.createElement('canvas'); o.width = c.height; o.height = c.width; const g = context(o);
  g.translate(o.width, 0); g.rotate(Math.PI / 2); g.drawImage(c, 0, 0); freeCanvas(c); return o;
}
/** a small copy for the finder, and how much smaller it is */
export function findPixels(c: HTMLCanvasElement): { img: Pixels; k: number } {
  const k = Math.min(1, FIND_PX / Math.max(c.width, c.height)); const s = document.createElement('canvas'); s.width = Math.round(c.width * k); s.height = Math.round(c.height * k);
  const g = context(s, { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, s.width, s.height);
  const d = g.getImageData(0, 0, s.width, s.height); freeCanvas(s); return { img: { data: d.data, width: d.width, height: d.height }, k };
}

/** the finder in a worker, so the screen never freezes; on this thread only where a worker cannot start (an old copy of the app offline) */
export function findBlocks(job: FindJob, signal?: AbortSignal): Promise<Found[]> {
  const here = async () => { await new Promise((ok) => setTimeout(ok, 30)); return (await import('./blockFind')).find(job); };
  return new Promise<Found[]>((ok, no) => {
    let w: Worker; try { w = new Worker(new URL('./plateCrop.worker.ts', import.meta.url), { type: 'module' }); } catch { here().then(ok, no); return; }
    const end = () => w.terminate(); signal?.addEventListener('abort', () => { end(); ok([]); });
    w.onmessage = (e: MessageEvent<{ ok?: Found[]; err?: string }>) => { end(); if (e.data.ok) ok(e.data.ok); else no(new Error(e.data.err)); };
    w.onerror = () => { end(); if (!signal?.aborted) here().then(ok, no); };
    w.postMessage(job);
  });
}

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** unit square → the four corners */
function homography(q: Pt[]) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3, a = x1 - x2, b = x3 - x2, c = y1 - y2, d = y3 - y2, D = a * d - b * c;
  const g = (sx * d - b * sy) / D, h = (a * sy - sx * c) / D; return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h];
}
const cubic = (f: number) => [((-0.5 * f + 1) * f - 0.5) * f, (1.5 * f - 2.5) * f * f + 1, ((-1.5 * f + 2) * f + 0.5) * f, (0.5 * f - 0.5) * f * f];
export const MARGIN = 0.04;   // kept round every block: a dark rim is never cut off

/** Straighten one block (Catmull-Rom 4×4, keeps fine lines sharp). Cut corners are white. No sharpening: the picture is used for grading. */
export function straighten(src: Pixels, quad: Pt[], cuts: Cut[], margin = MARGIN): Pixels & { data: Uint8ClampedArray<ArrayBuffer> } {
  const span = 1 + 2 * margin, w = Math.max(8, Math.round((dist(quad[0], quad[1]) + dist(quad[3], quad[2])) / 2 * span)), h = Math.max(8, Math.round((dist(quad[0], quad[3]) + dist(quad[1], quad[2])) / 2 * span));
  const m = homography(quad), W = src.width, H = src.height, s = src.data, D = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = -margin + ((x + 0.5) / w) * span, v = -margin + ((y + 0.5) / h) * span, z = m[6] * u + m[7] * v + 1, X = (m[0] * u + m[1] * v + m[2]) / z - 0.5, Y = (m[3] * u + m[4] * v + m[5]) / z - 0.5, i = (y * w + x) * 4;
    const e = [[v, u], [1 - u, v], [1 - v, 1 - u], [u, 1 - v]];   // from each corner: along the side before it, along the side after it
    let out = X < -0.5 || Y < -0.5 || X > W - 0.5 || Y > H - 0.5;
    for (let k = 0; k < 4 && !out; k++) { const c = cuts[k]; if (c && e[k][0] / c[0] + e[k][1] / c[1] < 1 - margin * (1 / c[0] + 1 / c[1])) out = true; }
    D[i + 3] = 255; if (out) { D[i] = D[i + 1] = D[i + 2] = 255; continue; }
    const xi = Math.floor(X), yi = Math.floor(Y), A = cubic(X - xi), B = cubic(Y - yi); let r = 0, g = 0, b = 0;
    for (let n = 0; n < 4; n++) { const row = Math.max(0, Math.min(H - 1, yi - 1 + n)) * W; for (let k = 0; k < 4; k++) { const j = (row + Math.max(0, Math.min(W - 1, xi - 1 + k))) * 4, f = A[k] * B[n]; r += s[j] * f; g += s[j + 1] * f; b += s[j + 2] * f; } }
    D[i] = r; D[i + 1] = g; D[i + 2] = b;
  }
  return { data: D, width: w, height: h };
}
/** one block from the open photo onto its own canvas: only the pixels round it are read */
export function cropBlock(photo: HTMLCanvasElement, quad: Pt[], cuts: Cut[]): HTMLCanvasElement {
  const xs = quad.map((p) => p[0]), ys = quad.map((p) => p[1]), pad = Math.max(dist(quad[0], quad[1]), dist(quad[0], quad[3])) * 0.1 + 4;
  const x = Math.max(0, Math.floor(Math.min(...xs) - pad)), y = Math.max(0, Math.floor(Math.min(...ys) - pad)), w = Math.max(1, Math.min(photo.width, Math.ceil(Math.max(...xs) + pad)) - x), h = Math.max(1, Math.min(photo.height, Math.ceil(Math.max(...ys) + pad)) - y);
  const part = photo.getContext('2d')!.getImageData(x, y, w, h); const r = straighten({ data: part.data, width: w, height: h }, quad.map((p): Pt => [p[0] - x, p[1] - y]), cuts);
  const c = document.createElement('canvas'); c.width = r.width; c.height = r.height; c.getContext('2d')!.putImageData(new ImageData(r.data, r.width, r.height), 0, 0); return c;
}

type ToBlob = { toBlob(cb: (b: Blob | null) => void, type?: string, q?: number): void };
const encode = (c: ToBlob, type: string) => new Promise<Blob | null>((ok) => c.toBlob(ok, type, QUALITY));
/** WebP where the browser writes it. iPhone Safari cannot and silently hands back a big PNG: the type that came back decides, then JPEG. Never PNG. */
export async function encodeCrop(c: ToBlob): Promise<Blob> {
  const w = await encode(c, 'image/webp'); if (w && w.type === 'image/webp' && w.size > 0) return w;
  for (let i = 0; i < 2; i++) { const j = await encode(c, 'image/jpeg'); if (j && j.type === 'image/jpeg' && (await jpegComplete(j))) return j; }
  throw new Error('This phone could not save the block photos. Try again.');
}
