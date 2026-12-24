// Time lock (owner 24-12-2026): start, resume and shut down save the minute the box was ticked, not the minute the PIN went in.
// A tick is good for 9 minutes (the server marks a start older than 15 min as late); then it must be ticked again.
import { depositionHours, type Cycle } from './floor';

export const LOCK_MS = 9 * 60_000;
export const LOCK_OLD = 'The locked time is older than 9 min: tick the box again.';
export const lockFresh = (at: number | null, now = Date.now()) => at != null && now - at <= LOCK_MS;

const IST = { timeZone: 'Asia/Kolkata' } as const;
/** 10:45 PM */
export const istTime = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { ...IST, hour: 'numeric', minute: '2-digit' });
/** 19 Dec 2026 */
export const istDay = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { ...IST, day: 'numeric', month: 'short', year: 'numeric' });
/** 19 Dec 22:45, for a line that must stay short */
export const istShort = (ms: number) => new Date(ms).toLocaleString('en-GB', { ...IST, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', '');
/** 10:45 PM · 19 Dec 2026 (factory time) */
export const clock = (ms: number) => `${istTime(ms)} · ${istDay(ms)}`;

export interface Receipt { start: number; end: number; /** methane on */ total: number; /** each stretch of methane, in order, with the stop after it */ parts: { from: number; to: number; h: number; stopH: number | null; note: string | null }[] }
/** Running hours of a cycle shut down at `at`: every stretch of methane, what lay between them, and the total (the same total as everywhere else) */
export function hoursReceipt(c: Pick<Cycle, 'start_at' | 'shutdown_at' | 'segments'>, at: number): Receipt {
  const segs = c.segments?.length ? c.segments : [{ start_at: c.start_at, end_at: null, note: null }];
  const parts = segs.map((g, i) => {
    const from = Date.parse(g.start_at); const to = Math.max(from, Math.min(g.end_at ? Date.parse(g.end_at) : at, at)); const next = segs[i + 1];
    return { from, to, h: (to - from) / 3_600_000, stopH: next ? Math.max(0, Date.parse(next.start_at) - to) / 3_600_000 : null, note: g.note ?? null };
  });
  return { start: Date.parse(c.start_at), end: at, total: depositionHours({ ...c, shutdown_at: null }, at) ?? 0, parts };
}
