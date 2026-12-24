// A made-up holder photo for the block cropper (no real plates in the repo): grey moly, dark uneven blocks with a pale edge, turned a little.
import type { Pixels, Pt } from '../../src/lib/plateDetect';
export function plate(rows: number[], { deg = 0, cut, w = 900, h = 900 }: { deg?: number; cut?: { block: number; size: number }; w?: number; h?: number } = {}): { img: Pixels; quads: Pt[][] } {
  let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const N = Math.max(...rows), s = Math.min(w, h) * 0.72 / Math.max(N, rows.length), a = (deg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const boxes: { x: number; y: number; r: number; g: number; b: number }[] = [];
  rows.forEach((n, r) => { for (let i = 0; i < n; i++) { const t = rnd() * 40; boxes.push({ x: (i - n / 2) * s, y: (r - rows.length / 2) * s, r: 40 + t, g: 45 + t, b: 50 + t * 1.2 }); } });
  const data = new Uint8ClampedArray(w * h * 4); const gap = s * 0.035;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x - w / 2, dy = y - h / 2, u = dx * ca + dy * sa, v = -dx * sa + dy * ca; const n = (rnd() - 0.5) * 10; let c = [168 + n, 166 + n, 160 + n];
    boxes.forEach((b, k) => { const p = u - b.x, q = v - b.y; if (p < gap || q < gap || p > s - gap || q > s - gap) return; if (cut && cut.block === k && p + q < cut.size * s) return;
      const e = Math.min(p, q, s - p, s - q) < gap * 2.2 ? 55 : 0; c = [b.r + e + n, b.g + e + n, b.b + e + n]; });
    const i = (y * w + x) * 4; data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
  }
  const at = (u: number, v: number): Pt => [w / 2 + u * ca - v * sa, h / 2 + u * sa + v * ca];
  return { img: { data, width: w, height: h }, quads: boxes.map((b) => [at(b.x + gap, b.y + gap), at(b.x + s - gap, b.y + gap), at(b.x + s - gap, b.y + s - gap), at(b.x + gap, b.y + s - gap)]) };
}
