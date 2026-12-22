/** Hours a machine was in use inside [from, to] (ms): each range clipped to the period and every hour counted once. Overlapping cycles on
 *  one machine (duplicated Kodllin rows, a cycle started before the last one was closed) gave PE01 172 % on the dashboard; same rule as
 *  dashboard() in 0149. A range with no end is still running. */
export function usedHours(ranges: { start: number | null; end: number | null }[], from: number, to: number): number {
  const r = ranges.filter((x): x is { start: number; end: number | null } => x.start != null && Number.isFinite(x.start))
    .map((x) => [Math.max(x.start, from), Math.min(x.end ?? to, to)] as const).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
  let h = 0, upTo = -Infinity;
  for (const [a, b] of r) { if (b <= upTo) continue; h += b - Math.max(a, upTo); upTo = b; }
  return h / 3_600_000;
}
export const usePct = (ranges: { start: number | null; end: number | null }[], from: number, to: number) => (to > from ? (usedHours(ranges, from, to) / ((to - from) / 3_600_000)) * 100 : 0);
