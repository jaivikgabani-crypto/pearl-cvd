// Tray outlier check in Make Result (owner 20-12-2026): once 3 heights are in, each tile is coloured against the live average.
// green = within ±25 % (or ±0.25 mm) of the average · amber = lower than its start height, or 25–40 % off · red = over 40 % (or 0.50 mm) off,
// e.g. a 10× typo. The average leaves the red ones out (median first), so one typo does not pull every other tile off. Never blocks Save.
export type HeightTone = 'green' | 'amber' | 'red';

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
const far = (v: number, ref: number) => { const d = Math.abs(v - ref); return d > 0.5 || (ref > 0 && d / ref > 0.4); };

/** the reference average: the mean of the heights that are not far from the median; null below 3 heights */
export function trayAverage(values: number[]): number | null {
  const xs = values.filter((v) => v > 0); if (xs.length < 3) return null;
  const med = median(xs); const ok = xs.filter((v) => !far(v, med));
  return mean(ok.length ? ok : xs);
}

export function heightTone(v: number, start: number, avg: number | null): HeightTone | null {
  if (avg == null || !(v > 0)) return null;
  if (far(v, avg)) return 'red';
  const d = Math.abs(v - avg);
  if ((start > 0 && v < start) || (d > 0.25 && avg > 0 && d / avg > 0.25)) return 'amber';
  return 'green';
}
