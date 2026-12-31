// The Run Timeline (owner 31-12-2026): the run from hour 0 to now as phases, days and numbers. Pure; drawn by components/floor/RunTimeline.tsx.
import type { SignalEvent } from './runSignal';

export type PhaseKind = 'pumpdown' | 'treatment' | 'growth' | 'idle';
export const PHASE_WORD: Record<PhaseKind, string> = { pumpdown: 'Pumpdown', treatment: 'Treatment', growth: 'Growth', idle: 'Trip / idle' };
export type Phase = { kind: PhaseKind; from: number; to: number };
export type Segment = { start_at: string; end_at: string | null };

/** where the run's clock starts: the chamber closing or plasma the log saw before the start, else the start itself */
export function hourZero(startAt: string, events: SignalEvent[]): number {
  const start = Date.parse(startAt);
  const before = events.filter((e) => (e.kind === 'chamber' && e.key === 'closed') || (e.kind === 'plasma' && e.key === 'on')).map((e) => Date.parse(e.at)).filter((t) => t <= start);
  return before.length ? Math.min(...before) : start;
}

/** the phases between two moments. With a log, from its plasma / growth events; without one, from the run's methane segments. */
export function phases(o: { from: number; to: number; events: SignalEvent[]; segments: Segment[]; startAt: string }): Phase[] {
  const out: Phase[] = [];
  const put = (kind: PhaseKind, a: number, b: number) => { const x = Math.max(a, o.from), y = Math.min(b, o.to); if (y <= x) return;
    const last = out.at(-1); if (last && last.kind === kind && x - last.to < 60_000) last.to = y; else out.push({ kind, from: x, to: y }); };
  const marks = o.events.filter((e) => e.kind === 'plasma' || e.kind === 'growth').sort((a, b) => a.at.localeCompare(b.at));
  if (marks.length) {
    // a run whose log begins with the plasma already on starts lit
    let lit = marks[0].kind === 'growth' || marks[0].key !== 'on', growth = marks[0].kind === 'growth' && marks[0].key === 'off', seen = lit, at = o.from;
    const kind = (): PhaseKind => (lit ? (growth ? 'growth' : 'treatment') : seen ? 'idle' : 'pumpdown');
    for (const e of marks) { const t = Date.parse(e.at); put(kind(), at, t); at = Math.max(at, t);
      if (e.kind === 'growth') growth = e.key === 'on'; else { lit = e.key === 'on'; seen ||= lit; if (!lit) growth = false; } }
    put(kind(), at, o.to);
    return out;
  }
  const segs = o.segments.length ? o.segments : [{ start_at: o.startAt, end_at: null }];
  let at = o.from;
  for (const [i, s] of segs.entries()) { const a = Date.parse(s.start_at), b = s.end_at ? Date.parse(s.end_at) : o.to;
    put(i ? 'idle' : 'pumpdown', at, a); put('growth', a, b); at = Math.max(at, b); }
  put('idle', at, o.to);
  return out;
}
/** hours per phase, and the share of the time the plasma was on */
export function uptime(list: Phase[]) {
  const h: Record<PhaseKind, number> = { pumpdown: 0, treatment: 0, growth: 0, idle: 0 };
  for (const p of list) h[p.kind] += (p.to - p.from) / 3_600_000;
  const all = h.pumpdown + h.treatment + h.growth + h.idle;
  return { ...h, total: all, pct: all ? Math.round(((h.growth + h.treatment) / all) * 100) : 0 };
}

const TZ_MS = 5.5 * 3_600_000; const DAY = 86_400_000;
export type RunDay = { key: string; from: number; to: number };
/** one per IST calendar date the run touches */
export function runDays(from: number, to: number): RunDay[] {
  const out: RunDay[] = [];
  for (let d = Math.floor((from + TZ_MS) / DAY); d <= Math.floor((Math.max(from, to - 1) + TZ_MS) / DAY); d++) {
    const a = d * DAY - TZ_MS; out.push({ key: new Date(d * DAY).toISOString().slice(0, 10), from: Math.max(from, a), to: Math.min(to, a + DAY) });
  }
  return out;
}

/** average, lowest, highest, and how far the values sit from their average (%) */
export function stats(values: number[]): { avg: number; lo: number; hi: number; spread: number } | null {
  if (!values.length) return null;
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  const sd = Math.sqrt(values.reduce((a, b) => a + (b - avg) ** 2, 0) / values.length);
  return { avg, lo: Math.min(...values), hi: Math.max(...values), spread: avg ? (sd / Math.abs(avg)) * 100 : 0 };
}
