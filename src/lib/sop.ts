'use client';
// Cycle SOP (owner 19-12-2026, 0130): leak-test stopwatch, pre-growth / post-cooldown step state, admin overrides.
import type { BootPerson, Boot, PersonSession } from './session';
import type { LeakRow, StageRow } from './floor';

/** each lap is +0.0010 Torr: 0.0096 → 0.0106 → 0.0116 → 0.0126 */
export const LEAK_STEP = 0.001;
export const LAPS = 3;
const r4 = (v: number) => Math.round(v * 10_000) / 10_000;
export const leakTargets = (start: number) => Array.from({ length: LAPS }, (_, i) => [r4(start + i * LEAK_STEP), r4(start + (i + 1) * LEAK_STEP)] as const);
export const torr = (v: number | null | undefined) => (v == null || Number.isNaN(Number(v)) ? '—' : Number(v).toFixed(4));
/** "0.0012 Torr" (owner 20-12-2026: every leak value shows its unit) */
export const torrU = (v: number | null | undefined) => `${torr(v)} Torr`;
/** fast Torr entry (owner 20-12-2026): with no decimal point, 2 digits = 0.00XX and 3 digits = 0.0XXX ("12" → 0.0012, "125" → 0.0125);
 *  a typed decimal stays as it is. null = nothing usable yet. */
export function parseTorr(raw: string): number | null {
  const t = raw.trim().replace(',', '.'); if (!t) return null;
  if (/^\d{2}$/.test(t)) return Number(t) / 10_000;
  if (/^\d{3}$/.test(t)) return Number(t) / 10_000;
  if (!/^\d*\.?\d+$|^\d+\.$/.test(t)) return null;
  const v = Number(t); return Number.isFinite(v) ? v : null;
}
/** leak rate in Torr/min from the rise and the seconds it took (3-lap: +0.0030 Torr over the lap total; timed: end − start over the time) */
export const leakRate = (delta: number | null | undefined, seconds: number | null | undefined) =>
  delta == null || !seconds || seconds <= 0 ? null : Math.round((delta / (seconds / 60)) * 1e6) / 1e6;
/** a saved leak row → Δ Torr, seconds and Torr/min (timed rows have no laps but an end pressure and a total) */
export function leakNumbers(t: { start_torr: number | null; end_torr?: number | null; laps?: (number | string)[] | null; total_s?: number | null }) {
  const laps = (t.laps ?? []).map(Number); const secs = t.total_s != null ? Number(t.total_s) : laps.length ? laps.reduce((a, b) => a + b, 0) : null;
  const delta = t.end_torr != null && t.start_torr != null ? Number(t.end_torr) - Number(t.start_torr) : laps.length ? LEAK_STEP * laps.length : null;
  return { timed: !laps.length && t.end_torr != null && secs != null, laps, secs, delta: delta == null ? null : r4(delta), rate: leakRate(delta, secs) };
}
/** Timed Δ test (owner 20-12-2026): start pressure + planned minutes; the start time is kept on the phone so the timer survives closing it */
export type TimedWatch = { id?: string; mode: 'timed'; startTorr: number; startedAt: number; minutes: number; endTorr?: number; endedAt?: number; result?: 'pass' | 'fail' };
export const TIMED_DEFAULT_MIN = 30;
const twkey = (machineId: string, phase: string) => `pearl-leak-timed:${machineId}:${phase}`;
export function loadTimed(machineId: string, phase: string): TimedWatch | null {
  try { const w = JSON.parse(localStorage.getItem(twkey(machineId, phase)) ?? 'null') as TimedWatch | null; return w && Date.now() - w.startedAt < 12 * 3_600_000 ? w : null; } catch { return null; }
}
export const saveTimed = (machineId: string, phase: string, w: TimedWatch | null) => {
  try { if (w) localStorage.setItem(twkey(machineId, phase), JSON.stringify(w)); else localStorage.removeItem(twkey(machineId, phase)); } catch { /* private mode */ }
};
/** which test the operator last picked on this machine (3-lap or timed) */
export const loadLeakMode = (machineId: string): 'laps' | 'timed' => { try { return localStorage.getItem(`pearl-leak-mode:${machineId}`) === 'timed' ? 'timed' : 'laps'; } catch { return 'laps'; } };
export const saveLeakMode = (machineId: string, v: 'laps' | 'timed') => { try { localStorage.setItem(`pearl-leak-mode:${machineId}`, v); } catch { /* private mode */ } };
/** 83 → "1:23" */
export const fmtSec = (s: number | null | undefined) => { if (s == null) return '—'; const t = Math.max(0, Math.round(s)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

/** The stopwatch lives on timestamps in localStorage, so it keeps time while the phone is locked or the page reloads. */
export type Watch = { id?: string; startTorr: number; startedAt: number; laps: number[] /* lap end times, ms */; result?: 'pass' | 'fail' /* set, waiting to be signed */ };
const wkey = (machineId: string, phase: string) => `pearl-leak:${machineId}:${phase}`;
export function loadWatch(machineId: string, phase: string): Watch | null {
  try { const w = JSON.parse(localStorage.getItem(wkey(machineId, phase)) ?? 'null') as Watch | null; return w && Date.now() - w.startedAt < 12 * 3_600_000 ? w : null; } catch { return null; }
}
export const saveWatch = (machineId: string, phase: string, w: Watch | null) => {
  try { if (w) localStorage.setItem(wkey(machineId, phase), JSON.stringify(w)); else localStorage.removeItem(wkey(machineId, phase)); } catch { /* private mode */ }
};
/** seconds per lap from the lap end times */
export const lapSeconds = (w: Watch) => w.laps.map((t, i) => (t - (i ? w.laps[i - 1] : w.startedAt)) / 1000);

/** A timer kept on a timestamp (O₂ treatment rounds), same idea as the stopwatch */
const tkey = (k: string) => `pearl-timer:${k}`;
export const loadTimer = (k: string) => { const v = Number(localStorage.getItem(tkey(k))); return v > 0 && Date.now() - v < 6 * 3_600_000 ? v : null; };
export const saveTimer = (k: string, at: number | null) => { if (at) localStorage.setItem(tkey(k), String(at)); else localStorage.removeItem(tkey(k)); };

export const after = <T extends { at: string }>(rows: T[] | undefined, at: string | null | undefined) => (rows ?? []).filter((r) => !at || r.at > at);
export const lastOf = <T extends { at: string }>(rows: T[]) => rows.reduce<T | null>((a, r) => (!a || r.at >= a.at ? r : a), null);
export const has = (rows: StageRow[], stage: string) => rows.some((r) => r.stage === stage);
export const leakPassed = (rows: LeakRow[] | undefined, phase: 'pre' | 'post') => (rows ?? []).some((t) => t.phase === phase && t.result === 'pass');

/** a plain admin (not the owner) may override locked times and blocked steps, always with PIN + a reason */
export const isPlainAdmin = (person: PersonSession | null, boot: Boot | null) =>
  !!person && person.role === 'admin' && !boot?.people.find((p: BootPerson) => p.id === person.personId)?.owner;

/** Admin backlog mode (entering an old cycle) is on for this machine on this phone until the cycle is saved */
const bkey = (machineId: string) => `pearl-backlog:${machineId}`;
export const backlogOn = (machineId: string) => { try { return sessionStorage.getItem(bkey(machineId)) === '1'; } catch { return false; } };
export const setBacklog = (machineId: string, on: boolean) => { try { if (on) sessionStorage.setItem(bkey(machineId), '1'); else sessionStorage.removeItem(bkey(machineId)); } catch { /* private mode */ } };

/** cleaning-checklist steps that the pre-growth SOP (PR #97) now signs on its own: Condition check, Pre-leak, Final approved / O₂ /
 *  Methane start. Hidden on the cleaning list so nobody signs them twice (owner 20-12-2026). */
export const sopDuplicate = (title: string) => /condition check|pre[\s-]?leak|final approv|recipe start|methane start|\bo[2₂](?![a-z0-9])/i.test(title);
/** cleaning progress over the steps shown on the list only (owner 20-12-2026: "of 5", the 3 SOP duplicates are not counted) */
export function cleaningProgress(all: { step_no: number; title: string }[] | undefined, done: number[]) {
  const shown = (all ?? []).filter((s) => !sopDuplicate(s.title)); const d = new Set(done);
  return { done: shown.filter((s) => d.has(s.step_no)).length, total: shown.length };
}
/** cleaning batch-sign: the picked steps, plus the hidden SOP duplicates once every physical task is signed (the server marks the
 *  machine available only when all template steps are in), never a step already signed */
export function cleaningSteps(all: { step_no: number; title: string }[], done: number[], picked: number[]) {
  const has = new Set(done); const mine = picked.filter((n) => !has.has(n));
  const physicalLeft = all.filter((s) => !sopDuplicate(s.title) && !has.has(s.step_no) && !mine.includes(s.step_no));
  const auto = physicalLeft.length ? [] : all.filter((s) => sopDuplicate(s.title) && !has.has(s.step_no)).map((s) => s.step_no);
  return { mine, auto };
}

/** After Mark Shut down (owner 21-12-2026): "Resume same cycle (no Result)" only under SHORT_H hours of active methane; from 40 h on the
 *  only choice is Make Result & close cycle (the server refuses cycle.reopen too, 0141). */
export const SHORT_H = 40;
export const shutdownChoices = (depositionH: number): ('resume' | 'result')[] => (depositionH < SHORT_H ? ['resume', 'result'] : ['result']);

/** the cleaning checklist's signers for the Start cycle strip: names, newest first (two shown, "+n" for more), and the last sign time */
export function cleaningSigners(rows: { done_by: string | null; done_at: string }[], people: { id: string; name: string }[]): { by: string | null; at: string } | null {
  if (!rows.length) return null;
  const sorted = [...rows].sort((a, b) => b.done_at.localeCompare(a.done_at));
  const names = [...new Set(sorted.map((r) => people.find((p) => p.id === r.done_by)?.name).filter((x): x is string => !!x))];
  return { by: names.length ? `${names.slice(0, 2).join(', ')}${names.length > 2 ? ` +${names.length - 2}` : ''}` : null, at: sorted[0].done_at };
}
