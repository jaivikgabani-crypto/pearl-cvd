// Estimated Lot Height (owner 31-12-2026): start average height + growth hours × the growth rate of this machine's own last completed
// cycle. Growth hours only (no Treatment). Never a default rate: without a valid earlier cycle there is no estimate.
import { num, RATE_MAX } from './runInsight';

export type RateRun = { id: string; status?: string | null; start_at?: string | null; end_at?: string | null; cycle_no?: number | null; run_hours?: unknown; avg_growth_rate?: unknown; net_height?: unknown; avg_batch_height?: unknown };
/** the newest completed cycle before this one whose start and end heights and growth hours can be used (newest first in) */
export function lastRate<R extends RateRun>(runs: R[], cycle: { id: string; start_at?: string | null }): { rate: number; run: R } | null {
  for (const r of runs) {
    if (r.id === cycle.id || r.status !== 'completed' || (cycle.start_at && r.start_at && r.start_at >= cycle.start_at)) continue;
    const rate = num(r.avg_growth_rate), hours = num(r.run_hours), start = num(r.avg_batch_height), net = num(r.net_height);
    // over 40 µm an hour a height or an hour was written wrong
    if (rate !== null && rate > 0 && rate <= RATE_MAX && hours !== null && hours > 0 && start !== null && start > 0 && net !== null && net > 0) return { rate, run: r };
  }
  return null;
}
export type Estimate<R> = { mm: number; startMm: number; hours: number; rate: number; run: R };
export function estimateHeight<R extends RateRun>(o: { startMm: number | null; growthH: number | null; runs: R[]; cycle: { id: string; start_at?: string | null } }): Estimate<R> | null {
  const last = lastRate(o.runs, o.cycle);
  if (!last || o.startMm === null || o.startMm <= 0 || o.growthH === null || o.growthH < 0) return null;
  return { mm: o.startMm + (o.growthH * last.rate) / 1000, startMm: o.startMm, hours: o.growthH, rate: last.rate, run: last.run };
}
/** "62h 27m" */
export const hm = (h: number) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
