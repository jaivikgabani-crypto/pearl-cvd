// Leak-test pass / fail (owner 28-12-2026), one set of rules for every screen; cycle_leak_test (0186) says the same: change both together.
//  · rate is shown in mTorr/min (= Torr/min × 1000); the saved columns stay in Torr and seconds
//  · below 0.70 passes · 0.70–0.99 "high" and 1.00 up "over limit" both fail
//  · 3-lap: lap 1 at least 2:30, every later lap strictly longer than the one before
// A failed test never blocks the floor: it is signed, shown as "Leak rate failed" and Admin + Owner are alerted.

export const LEAK_HIGH = 0.7;
export const LEAK_OVER = 1;
export const LAP1_MIN_S = 150;
export const LEAK_LAPS = 3;
export const FAILED = 'Leak rate failed';

const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const mmss = (s: number) => { const t = Math.max(0, Math.round(s * 10) / 10); const m = Math.floor(t / 60); const x = Math.round((t - m * 60) * 10) / 10;
  return `${m}:${x < 10 ? '0' : ''}${Number.isInteger(x) ? x : x.toFixed(1)}`; };

export type Band = 'pass' | 'high' | 'over';
/** judged on the 2 decimals that are shown, so the number on screen and the verdict never disagree */
export const band = (mtorrMin: number): Band => (mtorrMin >= LEAK_OVER ? 'over' : mtorrMin >= LEAK_HIGH ? 'high' : 'pass');
/** mTorr/min (2 decimals) from the rise in Torr and the seconds it took */
export const mtorrRate = (deltaTorr: number | null | undefined, seconds: number | null | undefined) =>
  deltaTorr == null || !seconds || seconds <= 0 ? null : r2((Math.round(deltaTorr * 1e6) / 1e6) * 1000 / (seconds / 60));
/** "0.20 mTorr/min" from a rate already in mTorr/min */
export const rateU = (mtorrMin: number | null | undefined) => (mtorrMin == null || Number.isNaN(Number(mtorrMin)) ? '—' : `${Number(mtorrMin).toFixed(2)} mTorr/min`);
/** a value saved in Torr/min (cycles.post_leak_rate, old rows) → "0.20 mTorr/min" */
export const fromTorrMin = (torrMin: number | string | null | undefined) =>
  rateU(torrMin == null || torrMin === '' || Number.isNaN(Number(torrMin)) ? null : r2(Number(torrMin) * 1000));
/** notes saved before this rule say "0.0002 Torr/min": shown in mTorr/min like everything else */
export const noteText = (s: string) => s.replace(/(-?\d*\.?\d+) Torr\/min/g, (_, v: string) => fromTorrMin(v));

/** why lap i (0-based) breaks the rule, or null when it is fine */
export function lapProblem(laps: number[], i: number): string | null {
  const s = r1(laps[i]);
  if (i === 0) return s < LAP1_MIN_S ? `under ${mmss(LAP1_MIN_S)}` : null;
  return s <= r1(laps[i - 1]) ? `not longer than lap ${i}` : null;
}
export const lapProblems = (laps: number[]) => laps.map((_, i) => lapProblem(laps, i));

export interface Verdict {
  result: 'pass' | 'fail'; /** mTorr/min */ rate: number | null; band: Band | null; /** a lap time rule is broken */ lapRule: boolean;
  /** short line for the operator: "Leak rate is high — failed" */ headline: string | null;
  /** what the alert and the note say */ reason: string | null;
}
const verdict = (rate: number | null, laps: number[], manual: boolean): Verdict => {
  const b = rate == null ? null : band(rate); const bad = lapProblems(laps).some((x) => x !== null);
  const reasons = [b === 'over' ? `over limit (≥ ${LEAK_OVER.toFixed(2)})` : b === 'high' ? `high (${LEAK_HIGH.toFixed(2)}–0.99)` : null,
    bad ? `lap time rule: ${laps.map((s, i) => { const p = lapProblem(laps, i); return `L${i + 1} ${mmss(s)}${p ? ` ${p}` : ''}`; }).join(' · ')}` : null].filter(Boolean);
  if (!reasons.length && manual) reasons.push('marked failed by the operator');
  const headline = b === 'over' ? 'Leak rate over limit — failed' : b === 'high' ? 'Leak rate is high — failed' : bad ? 'Lap time rule not met — failed' : manual ? 'Marked failed by the operator' : null;
  return { result: reasons.length ? 'fail' : 'pass', rate, band: b, lapRule: bad, headline, reason: reasons.join(' · ') || null };
};

/** 3-lap: null while the test is still open (laps to go, nothing broken, not failed by hand) */
export function judgeLaps(laps: number[], manualFail = false, step = 0.001): Verdict | null {
  const broken = lapProblems(laps).some((x) => x !== null);
  if (!manualFail && !broken && laps.length < LEAK_LAPS) return null;
  return verdict(mtorrRate(step * laps.length, laps.reduce((a, b) => a + b, 0)), laps, manualFail);
}
/** Timed Δ: null when the values cannot be a test (no time, or the pressure went down: a typing mistake) */
export function judgeTimed(startTorr: number, endTorr: number, seconds: number, manualFail = false): Verdict | null {
  const delta = Math.round((endTorr - startTorr) * 1e6) / 1e6;
  if (delta < 0 || !(seconds > 0)) return null;
  return verdict(mtorrRate(delta, seconds), [], manualFail);
}

export interface SavedTest { result: 'pass' | 'fail'; start_torr: number | null; end_torr?: number | null; laps?: (number | string)[] | null; total_s?: number | null }
/** a saved test → its mTorr/min and, when it failed, why (the stored result is the truth: history is never re-judged) */
export function describeSaved(t: SavedTest): { failed: boolean; rate: number | null; reason: string | null } {
  const laps = (t.laps ?? []).map(Number);
  const secs = t.total_s != null ? Number(t.total_s) : laps.length ? laps.reduce((a, b) => a + b, 0) : null;
  const delta = laps.length ? 0.001 * laps.length : t.end_torr != null && t.start_torr != null ? Number(t.end_torr) - Number(t.start_torr) : null;
  const rate = mtorrRate(delta, secs); const failed = t.result === 'fail';
  if (!failed) return { failed, rate, reason: null };
  // a failed row with numbers that would pass was marked by hand (or is from before these rules)
  return { failed, rate, reason: verdict(rate, laps, true).reason };
}
/** the newest test of this phase when it failed, else null: what the machine views show */
export function leakFailure<T extends { phase: 'pre' | 'post'; result: 'pass' | 'fail'; at: string }>(rows: T[] | null | undefined, phase: 'pre' | 'post'): T | null {
  const last = (rows ?? []).filter((t) => t.phase === phase).reduce<T | null>((a, r) => (!a || r.at >= a.at ? r : a), null);
  return last?.result === 'fail' ? last : null;
}
/** the failed tests a machine shows now (its prep before a cycle, or the running cycle) */
export function machineLeakFailures<T extends { phase: 'pre' | 'post'; result: 'pass' | 'fail'; at: string }>(m: { prep?: { leak_tests: T[] } | null; cycle?: { leak_tests?: T[] } | null }): T[] {
  const rows = [...(m.prep?.leak_tests ?? []), ...(m.cycle?.leak_tests ?? [])];
  return [leakFailure(rows, 'pre'), leakFailure(rows, 'post')].filter((x): x is T => !!x);
}
export const phaseName = (p: 'pre' | 'post') => (p === 'post' ? 'Post-leak' : 'Pre-leak');
