/* eslint-disable */
// Block cropper (owner 24-12-2026): finds every block on a plotting photo from the pieces per row. Plain image processing: no AI, no network,
// no library, no DOM, so it runs in a Web Worker (plateCrop.worker.ts) and in the unit tests. Types in plateDetect.d.ts.
// grey image resampled from a source rectangle, area averaged
function plane(img, x0, y0, sw, sh, w, h, ang, ch) { return grey(img, x0, y0, sw, sh, w, h, ang, ch); }
function grey(img, x0, y0, sw, sh, w, h, ang, ch) {
  const ca = Math.cos(ang || 0), sa = Math.sin(ang || 0), mx = img.width / 2, my = img.height / 2;
  const o = new Float32Array(w * h), d = img.data, W = img.width, H = img.height;
  const kx = sw / w, ky = sh / h, nx = Math.max(1, Math.min(4, Math.ceil(kx))), ny = Math.max(1, Math.min(4, Math.ceil(ky)));
  const at = (x, y) => { x = x < 0 ? 0 : x >= W ? W - 1 : x; y = y < 0 ? 0 : y >= H ? H - 1 : y; const i = (y * W + x) * 4; return ch >= 0 ? d[i + ch] : .3 * d[i] + .59 * d[i + 1] + .11 * d[i + 2]; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const ux = x0 + (x + (i + .5) / nx) * kx - mx, uy = y0 + (y + (j + .5) / ny) * ky - my, fx = mx + ux * ca - uy * sa - .5, fy = my + ux * sa + uy * ca - .5, ix = Math.floor(fx), iy = Math.floor(fy), a = fx - ix, b = fy - iy;
      s += (at(ix, iy) * (1 - a) + at(ix + 1, iy) * a) * (1 - b) + (at(ix, iy + 1) * (1 - a) + at(ix + 1, iy + 1) * a) * b;
    }
    o[y * w + x] = s / (nx * ny);
  }
  return o;
}
// edge strength across x (V) and across y (H), clipped so one glare spot cannot dominate
function edges(g, w, h, clip) {
  const V = new Float32Array(w * h), H = new Float32Array(w * h), K = clip || 30;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = (g[i + 1 - w] + 2 * g[i + 1] + g[i + 1 + w] - g[i - 1 - w] - 2 * g[i - 1] - g[i - 1 + w]) / 4;
    const gy = (g[i + w - 1] + 2 * g[i + w] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - w] - g[i - w + 1]) / 4;
    const m = Math.hypot(gx, gy) + K / 5;
    V[i] = Math.min(1, Math.abs(gx) / K) * Math.abs(gx) / m; H[i] = Math.min(1, Math.abs(gy) / K) * Math.abs(gy) / m;
  }
  return { V, H };
}
function maxf(p, r) { const o = new Float32Array(p.length); for (let i = 0; i < p.length; i++) { let m = 0; for (let k = -r; k <= r; k++) { const v = p[i + k] * (1 - .3 * Math.abs(k) / (r + 1)); if (v > m) m = v; } o[i] = m; } return o; }

// Stage 1: slide a brick-pattern template (known rows) over the photo to get size and position
function coarse(img, rows, ang, near, box, small) {
  const M = small || 280, k = Math.min(1, M / Math.max(img.width, img.height)), w = Math.round(img.width * k), h = Math.round(img.height * k);
  const { V, H } = edges(grey(img, 0, 0, img.width, img.height, w, h, ang), w, h);
  const cV = new Float32Array(w * (h + 1)), cH = new Float32Array((w + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { cV[(y + 1) * w + x] = cV[y * w + x] + V[y * w + x]; cH[y * (w + 1) + x + 1] = cH[y * (w + 1) + x] + H[y * w + x]; }
  const R = rows.length, N = Math.max(...rows); let best = { score: -1 };
  // near = refine closely round an earlier result; box = area the user drew round the blocks
  let s0 = small ? 9 * small / 280 : 9, s1 = Math.min(70, w / N, h / R), ds = small ? 1.1 : 1.075, dy = small ? 6 : 7;
  if (box) { const g = (box[3] - box[1]) / R * k; s0 = g * .84; s1 = Math.min(s1 * 1.2, g * 1.12); }
  if (near) { s0 = near.s * k * .95; s1 = near.s * k * 1.055; ds = 1.02; dy = 16; }
  for (let s = s0; s < s1; s *= ds) {
    const r = Math.max(1, Math.round(s * .07)), memo = {};
    // score of every x offset for a row of n pieces whose top is y
    const row = (y, n) => {
      const key = y * 32 + n; if (memo[key]) return memo[key];
      const y1 = Math.min(h, Math.round(y + s)), p = new Float32Array(w); for (let x = 0; x < w; x++) p[x] = (cV[y1 * w + x] - cV[y * w + x]) / s;
      const q = maxf(p, r), sc = new Float32Array(w).fill(-9); let v0 = -9, x0 = 0;
      for (let x = 1; x + n * s < w - 1; x++) {
        let t = 0, m = 0; for (let i = 0; i <= n; i++) t += q[Math.round(x + i * s)];
        for (let i = 0; i < n; i++) m += q[Math.round(x + (i + .5) * s)];
        const l = q[Math.round(x - s * .4)] || 0, rr = q[Math.round(x + n * s + s * .4)] || 0;
        t += .8 * (q[x] + q[Math.round(x + n * s)]); // the two outer sides matter most
        const v = t / (n + 2.6) - .6 * m / n - .3 * (l + rr); sc[x] = v; if (v > v0) { v0 = v; x0 = x; }
      }
      return memo[key] = { v: v0, x: x0, sc };
    };
    const hl = (y, x0, x1) => { let m = 0; x0 = Math.max(0, Math.round(x0)); x1 = Math.min(w, Math.round(x1)); for (let k = -r; k <= r; k++) { const yy = Math.round(y) + k; if (yy < 0 || yy >= h) continue; const v = (cH[yy * (w + 1) + x1] - cH[yy * (w + 1) + x0]) / (x1 - x0); if (v > m) m = v; } return m; };
    let ya = 1, yb = h - 1 - R * s;
    if (box) { ya = Math.max(ya, box[1] * k - s * .4); yb = Math.min(yb, box[3] * k - R * s + s * .4); }
    if (near) { ya = Math.max(ya, near.y * k - s * .3); yb = Math.min(yb, near.y * k + s * .3); }
    for (let y = ya; y < yb; y += Math.max(1, s / dy)) {
      // rows sit roughly centred on one another: choose one centre line that suits all rows
      const rr = rows.map((n, i) => row(Math.round(y + i * s), n)); if (rr.reduce((a, b) => a + b.v, 0) / R + 1 < best.score) continue; // the edges below add at most 1
      const cs = box ? [(box[0] + box[2]) / 2 * k - s * .4, (box[0] + box[2]) / 2 * k + s * .4] : rr.map((b, i) => b.x + rows[i] * s / 2); let bc = { v: -1e9 };
      for (let C = Math.min(...cs); C <= Math.max(...cs) + 1; C += s / 5) {
        if (box && Math.abs(C - (box[0] + box[2]) / 2 * k) > s * .45) continue;
        let v = 0; const xs = [];
        for (let i = 0; i < R; i++) { const x0 = C - rows[i] * s / 2; let bv = -9, bx = 0; for (let x = Math.max(1, Math.round(x0 - s * .7)); x < x0 + s * .7; x++) {
          const u = (x - x0) / s, z = rr[i].sc[x] - .5 * u * u; if (z > bv) { bv = z; bx = x; } } v += bv; xs.push(bx); }
        if (v > bc.v) bc = { v, xs };
      }
      let sc = bc.v; const xs = bc.xs; if (!xs) continue;
      for (let i = 0; i < R; i++) { const yy = Math.round(y + i * s), x = xs[i]; sc += .5 * (hl(yy, x, x + rows[i] * s) + hl(yy + s, x, x + rows[i] * s)) - .5 * hl(yy + s / 2, x, x + rows[i] * s); }
      sc /= R; if (sc > best.score) best = { score: sc, s, y, xs };
    }
  }
  // The plate rim can pass for a block edge and slide the grid one column. Real end blocks have
  // edges on top and bottom too, bare plate does not, so test the grid one step each way.
  if (!best.xs) return { score: -1, s: 1, y: 0, xs: rows.map(() => 0) };
  if (!box) {
    const { s, y, xs } = best, r = Math.max(1, Math.round(s * .1));
    const seg = (yy, x0, x1) => { let m = 0; x0 = Math.max(0, Math.round(x0)); x1 = Math.min(w, Math.round(x1)); if (x1 - x0 < s * .4) return 0; for (let k = -r; k <= r; k++) { const q = Math.round(yy) + k; if (q < 0 || q >= h) continue; const v = (cH[q * (w + 1) + x1] - cH[q * (w + 1) + x0]) / (x1 - x0); if (v > m) m = v; } return m; };
    let b = { v: -1, d: 0 };
    for (const d of [0, -1, 1, -2, 2]) { let v = 0; for (let i = 0; i < R; i++) for (const c of [0, rows[i] - 1]) { const x = xs[i] + (c + d) * s, yy = y + i * s; v += Math.min(seg(yy, x + s * .1, x + s * .9), seg(yy + s, x + s * .1, x + s * .9)); } if (v > b.v + .05) b = { v, d }; }
    best.xs = xs.map(x => x + b.d * s);
  }
  return { score: best.score, s: best.s / k, y: best.y / k, xs: best.xs.map(x => x / k) };
}

// Find the rows without being told them. total = number of blocks if known, else 0.
// Dynamic programming: best cuts inside each possible row, then best stack of rows.
function autoRows(img, total) {
  const M = 280, k = Math.min(1, M / Math.max(img.width, img.height)), w = Math.round(img.width * k), h = Math.round(img.height * k);
  const NM = 9, ST = 7, TAU = P.tau; let best = null;
  for (const deg of [0, -4, 4]) {
    const ang = deg * Math.PI / 180, { V, H } = edges(grey(img, 0, 0, img.width, img.height, w, h, ang), w, h, P.clip);
    const cV = new Float32Array(w * (h + 1)), cH = new Float32Array((w + 1) * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { cV[(y + 1) * w + x] = cV[y * w + x] + V[y * w + x]; cH[y * (w + 1) + x + 1] = cH[y * (w + 1) + x] + H[y * w + x]; }
    for (let s = 10; s < 62; s *= 1.06) {
      const J = Math.floor((h - 2) / s * ST), JR = J - ST; if (JR < 1) continue;
      const Cn = Math.ceil(w / (s / 5)), r = Math.max(1, Math.round(s * .07)), lo = Math.max(3, Math.round(s * .74)), hi = Math.round(s * 1.3), pen = new Float32Array(hi + 1);
      for (let d = lo; d <= hi; d++) pen[d] = P.pen * Math.pow((d - s) / (s * .25), 2);
      // horizontal edge near a line, averaged over one block width, for every x
      const hw = Math.max(2, Math.round(s * .8)), HL = [];
      for (let j = 0; j <= J; j++) { const o = new Float32Array(w), y = 1 + j * s / ST; for (let q = -r; q <= r; q++) { const yy = Math.round(y) + q; if (yy < 0 || yy >= h) continue; for (let x = 0; x < w; x++) { const a = Math.max(0, x - (hw >> 1)), b = Math.min(w, a + hw), v = (cH[yy * (w + 1) + b] - cH[yy * (w + 1) + a]) / hw; if (v > o[x]) o[x] = v; } } HL.push(o); }
      const F = []; // F[j][n*Cn+c] = {quality}, best row of n blocks at height j centred near c
      for (let j = 0; j <= JR; j++) {
        const y0 = Math.round(1 + j * s / ST), y1 = Math.min(h, Math.round(y0 + s)), p = new Float32Array(w); for (let x = 0; x < w; x++) p[x] = (cV[y1 * w + x] - cV[y0 * w + x]) / (y1 - y0);
        const q = maxf(p, r > 1 ? 1 : 0), T = HL[j], B = HL[j + ST], X = HL[j + 3], tb = new Float32Array(w);
        for (let x = 0; x < w; x++) tb[x] = .5 * (T[x] + B[x]) + .6 * Math.min(T[x], B[x]) - .5 * X[x] - .5 * q[x]; // how block-like is a cell centred here
        const f = new Float32Array((NM + 1) * Cn).fill(-1e9), g = new Int16Array((NM + 1) * Cn), g2 = new Int16Array((NM + 1) * Cn);
        let D = new Float32Array(w).fill(-1e9), S = new Int16Array(w); for (let x = 1; x < w - 1; x++) { D[x] = q[x] * .9 - P.out * Math.max(0, tb[Math.max(0, x - Math.round(s / 2))]); S[x] = x; }
        for (let n = 1; n <= NM; n++) {
          const E = new Float32Array(w).fill(-1e9), U = new Int16Array(w);
          for (let x = lo + 1; x < w - 1; x++) for (let d = lo; d <= hi && d < x; d++) { const v = D[x - d] + tb[x - (d >> 1)] - pen[d] + q[x]; if (v > E[x]) { E[x] = v; U[x] = S[x - d]; } }
          if (n > 1) for (let x = lo + 1; x < w - 1; x++) if (E[x] > -1e8) { const c = Math.min(Cn - 1, ((x + U[x]) / 2 / (s / 5)) | 0), v = E[x] - .1 * q[x] - P.out * Math.max(0, tb[Math.min(w - 1, x + Math.round(s / 2))]) - TAU * n; if (v > f[n * Cn + c]) { f[n * Cn + c] = v; g[n * Cn + c] = U[x]; g2[n * Cn + c] = x; } }
          D = E; S = U;
        }
        F.push({ f, g, g2 });
      }
      const NT = total || 0, W = NT + 1, area = total ? 1 : s * s;
      for (let C = 3; C < Cn - 3; C += 2) {
        // best option for every (j,n) near this centre line
        const val = new Float32Array((JR + 1) * (NM + 1)).fill(-1e9), wh = new Int16Array(val.length);
        for (let j = 0; j <= JR; j++) for (let n = 2; n <= NM; n++) for (let c = C - 3; c <= C + 3; c++) { const v = F[j].f[n * Cn + c] - .12 * Math.abs(c - C) / 5 * n; if (v > val[j * 10 + n]) { val[j * 10 + n] = v; wh[j * 10 + n] = c; } }
        const G = new Float32Array((JR + 1) * W).fill(-1e9), bj = new Int16Array(G.length), bn = new Int8Array(G.length);
        for (let j = 0; j <= JR; j++) for (let n = 2; n <= NM; n++) {
          const v = val[j * 10 + n]; if (v < -1e8) continue;
          for (let t = total ? n : 0; t < W; t++) {
            let b = total ? (t === n ? 0 : -1e9) : 0, from = -1;
            for (let d = ST - 1; d <= ST + 1; d++) { const jj = j - d; if (jj < 0) break; const u = G[jj * W + (total ? t - n : 0)] - (d === ST ? 0 : .15); if (u > b) { b = u; from = jj; } }
            const z = b + v; if (z > G[j * W + t]) { G[j * W + t] = z; bj[j * W + t] = from; bn[j * W + t] = n; }
          }
        }
        for (let j = 0; j <= JR; j++) { const z = G[j * W + NT] * area - .004 * Math.abs(deg) * (total || 0); if (z > -1e7 && (!best || z > best.z)) {
          const rows = [], ys = [], xs = [], xe = []; let a = j, t = NT; while (a >= 0) { const n = bn[a * W + t], c = wh[a * 10 + n]; rows.unshift(n); ys.unshift((1 + a * s / ST) / k); xs.unshift(F[a].g[n * Cn + c] / k); xe.unshift(F[a].g2[n * Cn + c] / k); const nx = bj[a * W + t]; if (total) t -= n; a = nx; }
          best = { z, rows, ys, xs, xe, s: s / k, ang, score: G[j * W + NT] / rows.reduce((p, q) => p + q, 0) + TAU };
        } }
      }
    }
  }
  return best;
}
const P = { slip: 1, quick: 170, angles: [-15, -12, -9, -6, -3, 0, 3, 6, 9, 12, 15], S: 112, sub: 1, cutEdge: .7, gapMin: 14, gapK: 1.2, tau: .9, pen: .3, out: .5, clip: 30, cutMin: .2, cutStep: 16, cutSame: 24, cutGap: 34 };

function detectIn(img, rows, box) {
  // rotation: 3 degree steps on a small copy, the best three in full, then a closer look at the winner (a finer angle step made rows slip)
  let c = null, ang = 0; const RAD = Math.PI / 180, tryAt = (d, near) => { const t = coarse(img, rows, d * RAD, near, box); t.v = t.score - .004 * Math.abs(d); if (t.score > 0 && (!c || t.v > c.v)) { c = t; ang = d * RAD; } };
  const order = P.quick ? P.angles.map(d => ({ d, v: coarse(img, rows, d * RAD, null, box, P.quick).score - .004 * Math.abs(d) })).sort((p, q) => q.v - p.v).slice(0, 3).map(z => z.d) : P.angles;
  for (const d of order) tryAt(d, null);
  if (!c) return null;
  const c0 = c, d0 = ang / RAD; for (const r of [0, -1, 1]) tryAt(d0, { ...c0, y: c0.y + r * c0.s }); // one row up and down too: the steps above can miss the right row on a sharp photo
  return fit(img, rows, c, ang);
}
// Fit the four sides of every block, starting from a rough grid
function fit(img, rows, c, ang) {
  const S = P.S, U = S / 72, k = S / c.s, R = rows.length;
  const ys = c.ys || rows.map((_, r) => c.y + r * c.s), xe = c.xe || c.xs.map((x, i) => x + rows[i] * c.s);
  const X0 = Math.min(...c.xs) - c.s * 1.2, X1 = Math.max(...xe) + c.s * 1.2, Y0 = ys[0] - c.s * 1.2, Y1 = ys[R - 1] + c.s * 2.2;
  const w = Math.round((X1 - X0) * k), h = Math.round((Y1 - Y0) * k), g = grey(img, X0, Y0, X1 - X0, Y1 - Y0, w, h, ang), { V, H } = edges(g, w, h);
  // evidence along a line; rewards long straight edges over ragged rim edges
  const samp = (E, x, y) => { const ix = x | 0, iy = y | 0; if (ix < 1 || iy < 1 || ix >= w - 2 || iy >= h - 2) return 0; const a = x - ix, b = y - iy, i = iy * w + ix; return (E[i] * (1 - a) + E[i + 1] * a) * (1 - b) + (E[i + w] * (1 - a) + E[i + w + 1] * a) * b; };
  const line = (E, xa, ya, xb, yb) => { let s = 0, hit = 0; const n = 26; for (let i = 0; i < n; i++) { const t = (i + .5) / n, v = samp(E, xa + (xb - xa) * t, ya + (yb - ya) * t); s += v; if (v > .25) hit++; } return .5 * s / n + .5 * hit / n; };
  // Moly plate colour: median and spread of a ring just outside the rough outline of all blocks
  const chan = [0, 1, 2].map(ch => plane(img, X0, Y0, X1 - X0, Y1 - Y0, w, h, ang, ch));
  const rgb = (x, y) => { const X = Math.max(0, Math.min(w - 1, Math.round(x))), Y = Math.max(0, Math.min(h - 1, Math.round(y))); return chan.map(p => p[Y * w + X]); };
  const med = a => a.sort((p, q) => p - q)[a.length >> 1], ring = [];
  for (let r = 0; r < R; r++) for (let q = .1; q < 1; q += .2) for (const o of [.35, .5, .65]) { const y = (ys[r] - Y0) * k + q * S; ring.push(rgb((c.xs[r] - X0) * k - o * S, y), rgb((xe[r] - X0) * k + o * S, y)); }
  const moly = [0, 1, 2].map(i => med(ring.map(p => p[i]))), spread = Math.max(6, med(ring.map(p => Math.hypot(p[0] - moly[0], p[1] - moly[1], p[2] - moly[2]))));
  const molyD = p => Math.hypot(p[0] - moly[0], p[1] - moly[1], p[2] - moly[2]) / spread;
  // Stage 2: per row, best set of vertical cuts allowing each piece its own width
  const quads = [], conf = [], cells = [], slips = [];
  const vcost = (x, y0, y1) => { let m = 0; for (let t = -4 * U; t <= 4 * U; t += 2 * U) { const v = line(V, x - t / 2, y0, x + t / 2, y1); if (v > m) m = v; } return m; };
  // row tops/bottoms first (whole row, small tilt), then cuts, then each side of each piece
  for (let r = 0; r < R; r++) {
    const n = rows[r], bx = (c.xs[r] - X0) * k, by = (ys[r] - Y0) * k;
    const p = new Float32Array(w); for (let x = 2; x < w - 2; x++) p[x] = vcost(x, by + S * .12, by + S * .88);
    const lo = Math.round(S * .78), hi = Math.round(S * 1.24);
    const cutsFrom = bx => { const F = [];

    let prev = new Float32Array(w).fill(-1e9); for (let x = Math.max(2, bx - S * .45 | 0); x < bx + S * .45; x++) prev[x] = p[x] * 1.15 - .3 * Math.abs(x - bx) / S;
    for (let i = 1; i <= n; i++) { const cur = new Float32Array(w).fill(-1e9), fr = new Int32Array(w); for (let x = lo; x < w - 2; x++) for (let d = lo; d <= hi && d <= x; d++) { const v = prev[x - d] + p[x] * (i === n ? 1.15 : 1) - 1.1 * Math.pow((d - S) / (S * .24), 2) * .25; if (v > cur[x]) { cur[x] = v; fr[x] = x - d; } } F.push(fr); prev = cur; }
    let x = 0; for (let i = 0; i < w; i++) if (prev[i] > prev[x]) x = i; const cut = [x]; for (let i = n - 1; i >= 0; i--) cut.unshift(x = F[i][x]);
      return cut; };
    let cut = cutsFrom(bx);
    // Slip check: the row moves one block only when its end box is bare moly and a real block is left uncovered at the other end
    if (P.slip) {
      const bare = (x0, x1) => { let m = 0, t = 0; for (let u = .15; u < .9; u += .1) for (let v = .2; v < .85; v += .1) { t++; if (molyD(rgb(x0 + (x1 - x0) * u, by + S * v)) < 1.6) m++; } return m / t; };
      const l = cut[0], z = cut[n], endL = bare(l, cut[1]), endR = bare(cut[n - 1], z), outL = bare(l - S * .95, l - S * .05), outR = bare(z + S * .05, z + S * .95), side = (x, d) => { let m = 0; for (let q = .75; q < 1.25; q += .02) m = Math.max(m, vcost(x + d * q * S, by + S * .12, by + S * .88)); return m; };
      const go = endR > .8 && outL < .35 && side(l, -1) > .4 ? -1 : endL > .8 && outR < .35 && side(z, 1) > .4 ? 1 : 0;
      if (go) { const c2 = cutsFrom((go < 0 ? l : cut[1]) + (go < 0 ? -S : 0)); if (go < 0 ? c2[0] < l - S * .5 : c2[0] > l + S * .5) { cut = c2; slips.push(r + 1); } }
    }
    // Stage 3: top and bottom of each piece with tilt, then re-fit its left and right sides
    for (let i = 0; i < n; i++) {
      let L = cut[i], Rr = cut[i + 1];
      // whole-pixel search, then a parabola through the best three positions for the fraction
      const best = (score, o0, o1, tm) => { let b = { v: -9 }; for (let o = Math.ceil(o0); o <= o1; o++) for (let t = -tm; t <= tm; t++) { const v = score(o, t); if (v > b.v) b = { v, o, t }; } if (P.sub) { const l = score(b.o - 1, b.t), r = score(b.o + 1, b.t), d = l - 2 * b.v + r; if (d < 0) b.o += Math.max(-.5, Math.min(.5, .5 * (l - r) / d)); } return b; };
      const fitH = (y, x0, x1, sgn) => { const m = S * .3, b = best((o, t) => line(H, x0 + 5 * U, y + o - t / 2, x1 - 5 * U, y + o + t / 2) - .35 * (o / m) ** 2 - .012 * Math.abs(t) / U + .1 * sgn * o / m, -m, m, Math.round(5 * U)); return { v: b.v, a: y + b.o - b.t / 2, b: y + b.o + b.t / 2 }; };
      const T = fitH(by, L, Rr, -1), Bm = fitH(by + S, L, Rr, 1);
      const fitV = (x, y0, y1, sgn, end) => { const m = 7 * U, b = best((o, t) => line(V, x + o - t / 2, y0 + 5 * U, x + o + t / 2, y1 - 5 * U) - (end && sgn * o > 0 ? 0 : .1) * Math.abs(o) / m - .012 * Math.abs(t) / U + (end ? .07 : .06) * sgn * o / m, end && sgn < 0 ? -16 * U : -m, end && sgn > 0 ? 16 * U : m, Math.round(6 * U)); return { v: b.v, a: x + b.o - b.t / 2, b: x + b.o + b.t / 2 }; };
      const Lf = fitV(L, (T.a + T.b) / 2, (Bm.a + Bm.b) / 2, -1, i === 0), Rt = fitV(Rr, (T.a + T.b) / 2, (Bm.a + Bm.b) / 2, 1, i === n - 1);
      cells.push({ r, i, T, B: Bm, L: Lf, R: Rt });
    }
  }
  // Stage 4: neighbours may touch but not overlap. Where two boxes overlap, both take the clearer edge.
  const mid = e => (e.a + e.b) / 2, share = (p, q, kp, kq) => { const e = p[kp].v >= q[kq].v ? p[kp] : q[kq]; p[kp] = { ...e, v: p[kp].v }; q[kq] = { ...e, v: q[kq].v }; };
  for (const p of cells) { const q = cells.find(z => z.r === p.r && z.i === p.i + 1); if (q && mid(p.R) - mid(q.L) > U) share(p, q, 'R', 'L'); }
  for (const p of cells) for (const q of cells) if (q.r === p.r + 1) {
    const x0 = Math.max(mid(p.L), mid(q.L)), x1 = Math.min(mid(p.R), mid(q.R)); if (x1 - x0 < S * .2) continue;
    const at = (e, z, x) => e.a + (e.b - e.a) * (x - mid(z.L)) / (mid(z.R) - mid(z.L)), xm = (x0 + x1) / 2, over = at(p.B, p, xm) - at(q.T, q, xm);
    if (over > 1.5 * U) { if (p.B.v >= q.T.v) { q.T.a += over; q.T.b += over; } else { p.B.a -= over; p.B.b -= over; } }
  }
  // Stage 5: outer corners. A corner is cut when, beyond a clear diagonal, the picture is plate and not block.
  const mean = pts => { const m = [0, 0, 0]; for (const p of pts) { const v = rgb(p[0], p[1]); for (let k = 0; k < 3; k++) m[k] += v[k] / pts.length; } return m; }, far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const lp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  const quad = z => [[z.L.a, z.T.a], [z.R.a, z.T.b], [z.R.b, z.B.b], [z.L.b, z.B.a]], all = cells.map(quad), cuts = [];
  const covered = (x, y, me) => all.some((q, j) => { if (j === me) return false; for (let i = 0; i < 4; i++) { const A = q[i], B = q[(i + 1) % 4]; if ((B[0] - A[0]) * (y - A[1]) - (B[1] - A[1]) * (x - A[0]) < 0) return false; } return true; });
  all.forEach((q, me) => {
    cuts.push(q.map((p, i) => {
      const pr = q[(i + 3) % 4], nx = q[(i + 1) % 4], op = q[(i + 2) % 4], out = t => lp(p, op, -t);
      const o1 = out(.12), o2 = out(.2); if (covered(...o1, me) || covered(...o2, me)) return 0;
      const plate = mean([o1, o2, lp(o1, pr, -.08), lp(o1, nx, -.08), out(.16)]); let best = null;
      for (let a = P.cutMin; a <= .95; a += .05) for (let b = P.cutMin; b <= .95; b += .05) {
        if (a / b > 2.6 || b / a > 2.6) continue;
        const A = lp(p, pr, a), B = lp(p, nx, b), inn = [], ot = []; let hit = 0;
        for (let t = .1; t < .95; t += .1) { const m = lp(A, B, t), u = lp(m, op, .07), v = lp(m, p, Math.min(.5, .07 * 1.4 / Math.max(.12, (a + b) / 2))); inn.push(u); ot.push(v); if (far(rgb(...u), plate) > far(rgb(...v), plate) + P.cutStep) hit++; }
        const tri = [[.15, .15], [.4, .15], [.15, .4], [.3, .3], [.6, .12], [.12, .6]].map(([x, y]) => [p[0] + (pr[0] - p[0]) * a * x + (nx[0] - p[0]) * b * y, p[1] + (pr[1] - p[1]) * a * x + (nx[1] - p[1]) * b * y]);
        const bad = Math.max(...tri.map(z => far(rgb(...z), plate))), dt = far(mean(tri), plate), di = far(mean(inn), plate);
        if (a + b > 1.7) continue;
        // rule 1: strong colour step across the diagonal
        const step = hit >= 8 && dt <= P.cutSame && bad <= P.cutSame * 1.8 && di >= dt + P.cutGap;
        // rule 2: weaker colour step, judged against how much the moly itself varies, plus a real edge along the diagonal
        let edge = false; const lim = Math.max(16, Math.min(30, spread * 2.2));
        if (!step && hit >= 6 && dt <= lim && bad <= lim * 1.8 && di >= dt + Math.max(P.gapMin, spread * P.gapK)) {
          const nm = [B[1] - A[1], A[0] - B[0]], nl = Math.hypot(...nm); let e = 0;
          for (let t = .08; t < .95; t += .06) { const m = lp(A, B, t); let g = 0; for (const o of [-1.5, 0, 1.5]) { const X = m[0] + nm[0] / nl * o * U, Y = m[1] + nm[1] / nl * o * U; g = Math.max(g, Math.hypot(samp(V, X, Y), samp(H, X, Y))); } if (g > .22) e++; }
          edge = e / 15 >= P.cutEdge;
        }
        if (!step && !edge) continue;
        const sc = hit / 9 + (di - dt) / 60 + (a + b) * .5; if (!best || sc > best.sc) best = { sc, c: [a, b] };
      }
      return best ? best.c : 0;
    }));
  });
  for (const c of cuts) for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; if (c[i] && c[j] && c[i][1] + c[j][0] > .9) { if (c[i][0] + c[i][1] < c[j][0] + c[j][1]) c[i] = 0; else c[j] = 0; } }
  const back = ([x, y]) => { const ux = x / k + X0 - img.width / 2, uy = y / k + Y0 - img.height / 2; return [img.width / 2 + ux * Math.cos(ang) - uy * Math.sin(ang), img.height / 2 + ux * Math.sin(ang) + uy * Math.cos(ang)]; };
  cells.forEach((z, j) => { quads.push(all[j].map(back)); conf.push(Math.min(z.T.v, z.B.v, z.L.v, z.R.v)); });
  return { quads, cuts, conf, slips, score: c.score, size: c.s, angle: ang * 180 / Math.PI, coarse: c };
}
// Only the number of blocks is known. Look twice, at normal and at low contrast.
// Same rows both times: trust it. Different rows: return both and let the person choose.
function detectAutoIn(img, total) {
  const found = [];
  for (const clip of [30, 12]) { P.clip = clip; const c = autoRows(img, total); if (c && !found.some(f => f.rows.join() === c.rows.join())) found.push(c); }
  P.clip = 30;
  const options = found.map(c => Object.assign(fit(img, c.rows, c, c.ang), { rows: c.rows }));
  return options.length ? { options, sure: options.length === 1 } : null;
}

// No photo bigger than this reaches the finder (PR 5B): a whole iPhone photo (12 to 48 MP) in here could take the tab down. The cropper
// already sends a small copy; anything larger is shrunk first and the answer is given back in the caller's own pixels.
export const MAX_INPUT = 1600;
export function shrink(img, max = MAX_INPUT) {
  const k = max / Math.max(img.width, img.height); if (!(k < 1)) return { img, k: 1 };
  const W = img.width, H = img.height, w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k)), s = img.data, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) { const y0 = Math.floor(y * H / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * H / h));
    for (let x = 0; x < w; x++) { const x0 = Math.floor(x * W / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * W / w)); let r = 0, g = 0, b = 0, n = 0;
      for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const p = (j * W + i) * 4; r += s[p]; g += s[p + 1]; b += s[p + 2]; n++; }
      const o = (y * w + x) * 4; data[o] = r / n; data[o + 1] = g / n; data[o + 2] = b / n; data[o + 3] = 255; } }
  return { img: { data, width: w, height: h }, k: w / W };
}
const up = (f, k) => (k === 1 ? f : { ...f, quads: f.quads.map((q) => q.map(([x, y]) => [x / k, y / k])), size: f.size / k });
export function detect(img, rows, box) {
  const s = shrink(img); const f = detectIn(s.img, rows, box && box.map((v) => v * s.k)); return f && up(f, s.k);
}
export function detectAuto(img, total) {
  const s = shrink(img); const r = detectAutoIn(s.img, total); return r && { ...r, options: r.options.map((f) => up(f, s.k)) };
}
