'use client';
// Cycle SOP checklist (owner 19-12-2026, 0130) in 3 stages; only the current one is open:
//  1 Pre-Growth Prep: machine cleaning · chamber load · condition & particle check (+ rework until Pass)
//  2 Vacuum & Start: pre-leak 3-lap test (+ fail escalation) · O₂ treatment 2 rounds (Done + minutes taken, 11 by default) · start methane recipe
//  3 Post-Cycle (after Mark Shut down): post-leak before opening · stage condition photo · back-side carbon cleaning · result · PE15 heat
// Batch-sign: an operator ticks every task they did and signs once (name + PIN) → one sync_push. Signed tasks stay locked as ✓ Name · time.
// A task that needs data (leak test, photo, rework choice, Pass / Fail) can be ticked only once that is entered.
// 21-12-2026 (pre-launch): no forced live timers (O₂ rounds and Timed Δ take typed values; the timer is an optional helper). Each task is
// saved to the server the moment it is signed, with the PIN signer; every phone shows it as Done by <name> · <time>, and the next operator
// signs the rest with their own PIN on the same phone. While the save is on its way the line reads Pending sync · <name>.
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import Num from '@/components/Num';
import PhotoInput from '@/components/PhotoInput';
import SignOff, { usePinGate } from '@/components/SignOff';
import { act, actMany, type Batch, depositionHours, hhmm, type LeakRow, type Machine, nextCycleNo, type StageRow, useFloor } from '@/lib/floor';
import { type Moly, stackText, stackWarning } from '@/lib/moly';
import MolyPicker from './MolyPicker';
import { downText } from '@/lib/maintenance';
import { uuid } from '@/lib/outbox';
import type { PhotoRef } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { after, backlogOn, cleaningSigners, fmtSec, isPlainAdmin, lapSeconds, LAPS, lastOf, leakNumbers, leakTargets, loadLeakMode, loadTimed, loadWatch, parseTorr, saveLeakMode, saveTimed,
  saveWatch, setBacklog, TIMED_DEFAULT_MIN, torr, torrU, type TimedWatch, type Watch } from '@/lib/sop';
import { useNumKeys } from '@/lib/numkeys';
import { RAIL, type RailStep, signText } from '@/lib/prepFlow';
import { describeSaved, FAILED, judgeLaps, judgeTimed, LAP1_MIN_S, lapProblem, leakFailure, mtorrRate, phaseName, rateU, type Verdict } from '@/lib/leakRules';

const btn = 'press h-12 rounded-xl px-4 font-semibold disabled:opacity-50';
const chip = (on: boolean) => `min-h-11 rounded-full px-3 text-sm font-semibold ring-1 ring-inset ${on ? 'ui-picked' : 'bg-white text-slate-800 ring-slate-300'}`;
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase();
const hm = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
/** the clock for live timers: updated by an interval while `on` (render stays pure) */
export const useNow = (on: boolean, ms = 250) => { const [now, setNow] = useState(0);
  useEffect(() => { if (!on) return; const tick = () => setNow(Date.now()); tick(); const t = setInterval(tick, ms); return () => clearInterval(t); }, [on, ms]); return now; };

type Item = { kind: string; payload: Record<string, unknown> };
/** one checklist line. `signed` = locked; else it can be ticked once `ready`; `items` are saved when it is signed */
export type Task = { key: string; label: string; signed?: { by?: string | null; at?: string; text?: string; bad?: boolean; pending?: boolean }; ready?: boolean; why?: string;
  body?: ReactNode; items?: () => Item[]; after?: () => void; skip?: string; info?: boolean;
  /** can be ticked only once this other task is ticked or signed (O₂ round 2 after round 1) */ needs?: string;
  /** a short name for the sign button ("Condition check") */ short?: string };

/** admin (not the owner) skips a blocked step: one-line reason + PIN, saved in admin_overrides for the owner to see */
export function AdminSkip({ m, step, cycleId, onDone, label = 'Admin override · skip' }: { m: Machine; step: string; cycleId?: string | null; onDone: () => void; label?: string }) {
  const { person, boot } = useSession(); const { gate, pinEl } = usePinGate(); const [open, setOpen] = useState(false); const [why, setWhy] = useState('');
  if (!isPlainAdmin(person, boot)) return null;
  return (<div className="pt-1">
    {!open ? <button type="button" onClick={() => setOpen(true)} className="text-sm font-semibold text-violet-700">{label}</button>
      : <div className="space-y-2"><input className="h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="Why? (one line, needed)" aria-label="Override reason" value={why} onChange={(e) => setWhy(e.target.value)} />
        <div className="flex gap-2"><button type="button" className={`${btn} ring-1 ring-slate-300`} onClick={() => setOpen(false)}>Cancel</button>
          <button type="button" disabled={!why.trim()} className={`${btn} flex-1 bg-violet-700 text-white`} onClick={() => gate(`Admin override · ${m.code}`, async () => {
            await act('admin.override', { override_id: uuid(), kind: step === 'backlog' ? 'backlog' : 'skip_step', machine_id: m.id, cycle_id: cycleId ?? null, field: step, value: step, reason: why.trim() }, person!.id, undefined, null);
            setOpen(false); setWhy(''); onDone(); })}>Override · sign with PIN</button></div></div>}
    {pinEl}</div>);
}

/** the leak-test stopwatch kept on timestamps in localStorage (survives a locked phone); the result waits there until it is signed */
function useWatch(machineId: string, phase: 'pre' | 'post') {
  const [w, setW] = useState<Watch | null>(() => (typeof window === 'undefined' ? null : loadWatch(machineId, phase)));
  return [w, (x: Watch | null) => { setW(x); saveWatch(machineId, phase, x); }] as const;
}
/** lap seconds as they are saved (0.1 s): the rules judge the same numbers the history shows */
const savedLaps = (w: Watch) => lapSeconds(w).map((s) => Math.round(s * 10) / 10);
/** the verdict of what is on the phone: the rules decide; the operator can only add a Fail, never turn one into a Pass */
const lapVerdict = (w: Watch) => judgeLaps(savedLaps(w), w.result === 'fail');
const leakItem = (m: Machine, phase: 'pre' | 'post', w: Watch, cycleId?: string | null, batchId?: string | null): Item => { const v = lapVerdict(w)!; return { kind: 'leak.test', payload: {
  test_id: w.id ?? uuid(), machine_id: m.id, cycle_id: cycleId ?? null, batch_id: batchId ?? null, phase, start_torr: w.startTorr,
  laps: savedLaps(w), result: v.result, started_at: new Date(w.startedAt).toISOString(),
  note: `3-Lap · ${rateU(v.rate)}${v.reason ? ` · ${v.reason}` : ''}`, rate_mtorr: v.rate, reason: v.reason } }; };
/** seconds a timed test ran: start → end pressure taken (an Admin entering old values directly: the planned minutes) */
const timedSecs = (w: TimedWatch) => Math.round(w.endedAt && w.endedAt > w.startedAt ? (w.endedAt - w.startedAt) / 1000 : w.minutes * 60);
const timedVerdict = (w: TimedWatch) => (w.endTorr == null ? null : judgeTimed(w.startTorr, w.endTorr, timedSecs(w), w.result === 'fail'));
const timedItem = (m: Machine, phase: 'pre' | 'post', w: TimedWatch, cycleId?: string | null, batchId?: string | null): Item => { const v = timedVerdict(w)!; return { kind: 'leak.test', payload: {
  test_id: w.id ?? uuid(), machine_id: m.id, cycle_id: cycleId ?? null, batch_id: batchId ?? null, phase, mode: 'timed', start_torr: w.startTorr, end_torr: w.endTorr,
  total_s: timedSecs(w), minutes: w.minutes, laps: [], result: v.result, started_at: new Date(w.startedAt).toISOString(),
  note: `Timed Δ · ${Math.round(timedSecs(w) / 6) / 10} min · Δ ${torrU((w.endTorr ?? 0) - w.startTorr)} · ${rateU(v.rate)}${v.reason ? ` · ${v.reason}` : ''}`, rate_mtorr: v.rate, reason: v.reason } }; };

/** what the operator sees the moment the test is decided */
function VerdictCard({ v, name }: { v: Verdict; name: string }) {
  if (v.result === 'pass') return <p className="rounded-xl bg-emerald-500/10 px-3 py-2 text-sm font-semibold text-emerald-800" role="status">{name} PASS · {rateU(v.rate)} · tick it and sign</p>;
  return <div className="space-y-0.5 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-800" role="alert">
    <p className="text-base font-semibold">⚠ {v.headline}</p>
    <p className="tabular-nums">{name} · {rateU(v.rate)}{v.reason ? ` · ${v.reason}` : ''}</p>
    <p className="font-medium">Sign it to carry on. Admin and Owner are alerted.</p></div>;
}

/** a Torr box with the fast shorthand (owner 20-12-2026): "12" → 0.0012, "125" → 0.0125, a typed decimal stays; the value it means shows beside it */
export function TorrInput({ label, value, onChange, placeholder = '12 or 0.0012' }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  const nk = useNumKeys(); const v = parseTorr(value);
  return (<label className="block text-sm font-medium">{label}
    <span className="mt-1 flex items-center gap-2"><span className="flex min-w-0 flex-1 items-center rounded-xl border border-slate-300 bg-white focus-within:ring-2 focus-within:ring-slate-900">
      <input {...nk} enterKeyHint="next" value={value} placeholder={placeholder} aria-label={label} onChange={(e) => onChange(e.target.value.replace(',', '.').replace(/[^0-9.]/g, ''))}
        className="h-12 w-full min-w-0 rounded-xl px-3 text-lg outline-none" /><span className="pr-3 text-sm text-slate-500">Torr</span></span>
      <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-700" aria-live="polite">{v != null ? `= ${torrU(v)}` : ''}</span></span>
    <span className="mt-0.5 block text-xs font-normal text-slate-500">No dot: 2 digits = 0.00XX, 3 digits = 0.0XXX</span></label>);
}

/** 3-lap leak test: starting Torr → Start → one tap per +0.0010 Torr target. The lap rules (0186) decide as each lap is locked; a broken
 *  lap ends the test there. Saved when the task is signed. */
function LeakWatch({ w, put, name }: { w: Watch | null; put: (w: Watch | null) => void; name: string }) {
  const [start, setStart] = useState(''); const st = parseTorr(start);
  const v = w ? lapVerdict(w) : null;
  const running = !!w && !v; const now = useNow(running);
  if (!w) return (<div className="space-y-2">
    <TorrInput label="Starting pressure" value={start} onChange={setStart} placeholder="96 or 0.0096" />
    <button type="button" disabled={!(st != null && st > 0)} onClick={() => put({ id: uuid(), startTorr: st!, startedAt: Date.now(), laps: [] })} className={`${btn} w-full btn-liquid `}>Start {name.toLowerCase()} test</button></div>);
  const laps = lapSeconds(w); const saved = savedLaps(w); const live = running && now ? Math.max(0, now - (w.laps.at(-1) ?? w.startedAt)) / 1000 : null;
  const total = laps.reduce((a, b) => a + b, 0) + (live ?? 0);
  return (<div className="space-y-2">
    <ol className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200" aria-label={`${name} laps`}>
      {leakTargets(w.startTorr).map(([a, b], i) => { const bad = i < laps.length ? lapProblem(saved, i) : null; return <li key={i} className={`px-3 py-2 text-sm ${running && i === w.laps.length ? 'bg-slate-500/10' : ''}`}>
        <span className="flex items-center justify-between"><span>Lap {i + 1} · <span className="tabular-nums">{torr(a)} → {torrU(b)}</span></span>
          <b className="tabular-nums">{i < laps.length ? fmtSec(laps[i]) : running && i === w.laps.length && live != null ? fmtSec(live) : '—'}</b></span>
        {i < laps.length ? <span className={`block text-xs font-semibold ${bad ? 'text-red-800' : 'text-emerald-800'}`}>{bad ? `✗ Failed: ${bad}` : '✓ Lap OK'}</span>
          : running && i === w.laps.length && <span className="block text-xs text-slate-600">{i ? `Must be longer than lap ${i} (${fmtSec(laps[i - 1])})` : `Must be ${fmtSec(LAP1_MIN_S)} or more`}</span>}</li>; })}
      <li className="flex items-center justify-between px-3 py-2 text-sm font-semibold"><span>Total{v?.rate != null ? ` · ≈ ${rateU(v.rate)}` : ''}</span><span className="tabular-nums">{fmtSec(total)}</span></li>
    </ol>
    {v ? <><VerdictCard v={v} name={name} />
        {v.result === 'pass' && <button type="button" className="min-h-11 text-sm text-slate-600 underline" onClick={() => put({ ...w, result: 'fail' })}>Mark it failed instead</button>}
        {w.result === 'fail' && judgeLaps(saved)?.result !== 'fail' && <button type="button" className="min-h-11 text-sm text-slate-600 underline" onClick={() => put({ ...w, result: undefined })}>Undo “failed”</button>}</>
      : <>
        <button type="button" onClick={() => put({ ...w, laps: [...w.laps, Date.now()] })} className={`${btn} h-16 w-full btn-liquid text-lg `}>
          Reached {torrU(leakTargets(w.startTorr)[w.laps.length][1])} · lock lap {w.laps.length + 1}</button>
        <button type="button" onClick={() => put({ ...w, result: 'fail' })} className={`${btn} w-full text-red-700 ring-1 ring-inset ring-red-500/30`}>Fail early · vacuum won&apos;t hold</button></>}
    <button type="button" onClick={() => put(null)} className="h-10 w-full text-sm text-slate-600 underline">Start again</button>
  </div>);
}

/** Timed Δ test (owner 20-12-2026): start Torr + duration (30 min, editable) → end Torr → Δ Torr, minutes, Torr/min.
 *  21-12-2026: Start Torr, End Torr and Minutes taken are typed straight in (no wait); the timer is only an optional helper. */
function TimedLeak({ w, put, name }: { w: TimedWatch | null; put: (w: TimedWatch | null) => void; name: string }) {
  const [start, setStart] = useState(''); const [mins, setMins] = useState(String(TIMED_DEFAULT_MIN)); const [end, setEnd] = useState('');
  const st = parseTorr(start); const en = parseTorr(end); const planned = Number(mins);
  const waiting = !!w && w.endTorr == null; const now = useNow(waiting, 1000);
  if (!w) return (<div className="space-y-2">
    <TorrInput label="Start pressure" value={start} onChange={setStart} placeholder="96 or 0.0096" />
    <TorrInput label="End pressure" value={end} onChange={setEnd} placeholder="106 or 0.0106" />
    <Num label="Minutes taken" unit="min" value={mins} onChange={setMins} />
    <button type="button" disabled={!(st != null && st > 0) || !(en != null && en > 0) || !(planned > 0)}
      onClick={() => { const t = Date.now(); put({ id: uuid(), mode: 'timed', startTorr: st!, endTorr: en!, minutes: planned, startedAt: t - planned * 60_000, endedAt: t }); }}
      className={`${btn} w-full btn-liquid `}>Use these values</button>
    <button type="button" disabled={!(st != null && st > 0) || !(planned > 0)} onClick={() => put({ id: uuid(), mode: 'timed', startTorr: st!, startedAt: Date.now(), minutes: planned })}
      className="h-10 w-full text-sm text-slate-600 underline disabled:opacity-50">Optional: start a {planned > 0 ? planned : '—'} min timer from the start pressure</button></div>);
  const left = now ? w.minutes * 60 - (now - w.startedAt) / 1000 : w.minutes * 60; const due = !!now && left <= 0;
  if (waiting) return (<div className="space-y-2">
    <p className="flex items-baseline justify-between rounded-xl bg-slate-500/10 px-3 py-2 text-sm"><span>Start <b className="tabular-nums">{torrU(w.startTorr)}</b> · {w.minutes} min</span>
      <b className="text-2xl tabular-nums" aria-live="off">{due ? 'Time up' : fmtSec(left)}</b></p>
    <TorrInput label="End pressure" value={end} onChange={setEnd} placeholder="106 or 0.0106" />
    <button type="button" disabled={!(en != null && en > 0)} onClick={() => put({ ...w, endTorr: en!, endedAt: Date.now() })} className={`${btn} w-full btn-liquid `}>Lock end pressure</button>
    <button type="button" onClick={() => put(null)} className="h-10 w-full text-sm text-slate-600 underline">Start again</button></div>);
  const secs = timedSecs(w); const delta = (w.endTorr ?? 0) - w.startTorr; const v = timedVerdict(w);
  return (<div className="space-y-2">
    <dl className="grid grid-cols-3 gap-2 rounded-xl p-3 text-center ring-1 ring-slate-200" aria-label={`${name} timed result`}>
      <div><dt className="text-xs text-slate-600">Δ Torr</dt><dd className="font-semibold tabular-nums">{delta >= 0 ? '+' : ''}{torr(delta)}</dd></div>
      <div><dt className="text-xs text-slate-600">Elapsed</dt><dd className="font-semibold tabular-nums">{Math.round(secs / 6) / 10} min</dd></div>
      <div><dt className="text-xs text-slate-600">mTorr/min</dt><dd className="font-semibold tabular-nums">{mtorrRate(delta, secs)?.toFixed(2) ?? '—'}</dd></div>
    </dl>
    <p className="text-xs tabular-nums text-slate-600">{torrU(w.startTorr)} → {torrU(w.endTorr)}</p>
    {!v ? <p className="rounded-xl bg-amber-400/15 px-3 py-2 text-sm font-semibold text-amber-900" role="alert">End pressure is lower than the start pressure: check both values.</p>
      : <><VerdictCard v={v} name={name} />
        {v.result === 'pass' && <button type="button" className="min-h-11 text-sm text-slate-600 underline" onClick={() => put({ ...w, result: 'fail' })}>Mark it failed instead</button>}
        {w.result === 'fail' && judgeTimed(w.startTorr, w.endTorr!, secs)?.result !== 'fail' && <button type="button" className="min-h-11 text-sm text-slate-600 underline" onClick={() => put({ ...w, result: undefined })}>Undo “failed”</button>}</>}
    <button type="button" onClick={() => put({ ...w, endTorr: undefined, endedAt: undefined, result: undefined })} className="h-10 w-full text-sm text-slate-600 underline">Change end pressure</button>
    <button type="button" onClick={() => put(null)} className="h-10 w-full text-sm text-slate-600 underline">Start again</button>
  </div>);
}

/** one leak test with its 2 modes (owner 20-12-2026): [3-Lap +0.0010 Torr | Timed Δ]; both kept on the phone until signed */
function useLeak(m: Machine, phase: 'pre' | 'post', name: string) {
  const [w, putW] = useWatch(m.id, phase);
  const [tw, setTw] = useState<TimedWatch | null>(() => (typeof window === 'undefined' ? null : loadTimed(m.id, phase)));
  const putTw = (x: TimedWatch | null) => { setTw(x); saveTimed(m.id, phase, x); };
  const [mode, setModeS] = useState<'laps' | 'timed'>(() => (typeof window === 'undefined' ? 'laps' : loadLeakMode(m.id)));
  const setMode = (v: 'laps' | 'timed') => { setModeS(v); saveLeakMode(m.id, v); };
  const ready = mode === 'laps' ? !!w && !!lapVerdict(w) : !!tw && !!timedVerdict(tw);
  const item = (cycleId?: string | null, batchId?: string | null) => (mode === 'laps' ? leakItem(m, phase, w!, cycleId, batchId) : timedItem(m, phase, tw!, cycleId, batchId));
  const reset = () => { if (mode === 'laps') putW(null); else putTw(null); };
  const body = (<div className="space-y-2">
    <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1" role="tablist" aria-label={`${name} test mode`}>
      {([['laps', '3-Lap +0.0010 Torr'], ['timed', 'Timed Δ']] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={mode === k} onClick={() => setMode(k)}
        className={`min-h-10 rounded-lg text-sm font-semibold ${mode === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}>{l}</button>)}</div>
    {mode === 'laps' ? <LeakWatch w={w} put={putW} name={name} /> : <TimedLeak w={tw} put={putTw} name={name} />}</div>);
  return { ready, item, reset, body };
}

const signedOf = (r: { by?: string | null; at: string }, text?: string, bad?: boolean) => ({ by: r.by, at: r.at, text, bad });
const leakText = (t: LeakRow) => { const n = leakNumbers(t); const d = describeSaved(t);
  return `${d.failed ? FAILED : 'PASS'} · start ${torrU(t.start_torr)}${n.laps.length ? ` · ${n.laps.map((s) => fmtSec(s)).join(' · ')}` : n.timed ? ` · timed Δ ${torrU(n.delta)}` : ''}${d.rate != null ? ` · ${rateU(d.rate)}` : ''}${d.reason ? ` · ${d.reason}` : ''}`; };
/** a failed test stays in view above the checklist; the floor carries on */
function LeakFailedBanner({ t }: { t: LeakRow }) {
  const d = describeSaved(t);
  return <div className="rounded-xl bg-red-500/10 p-3 text-sm font-semibold text-red-800" role="alert">⚠ {FAILED} · {phaseName(t.phase)}{d.rate != null ? ` · ${rateU(d.rate)}` : ''}
    <span className="block font-normal">{[d.reason, t.by].filter(Boolean).join(' · ')}{t.phase === 'post' ? ' · likely root cause of brown / NVH; flagged on the result and in history' : ' · Admin and Owner are alerted'}</span></div>;
}

/** one stage (owner 21-12-2026, "no wall of forms"): signed tasks are one-line strips (✓ task · who · time, tap for the detail), ONE task is
 *  open with one button that signs it, the later ones are slim rows (tap to work out of order). "Sign several" brings back the ticks for
 *  back-to-back tick-only tasks. Admin skips sit behind a quiet ⋯ (plain admin only, never the owner). */
function Stage({ m, n, title, tasks, mode, cycleId, children, onDone, menu, expanded = false }: { m: Machine; n: number; title: string; tasks: Task[]; mode: 'open' | 'done' | 'future'; cycleId?: string | null; children?: ReactNode;
  /** told the keys of tasks signed or skipped here, before the server copy reloads (owner 20-12-2026: Make Result opens at once) */ onDone?: (keys: string[]) => void;
  /** stage-wide admin overrides, behind the header's ⋯ */ menu?: ReactNode; /** a done stage opened from the rail shows its strips */ expanded?: boolean }) {
  const { person, boot } = useSession(); const admin = isPlainAdmin(person, boot);
  const [view, setView] = useState(expanded); const [sel, setSel] = useState<Set<string>>(new Set()); const [signing, setSigning] = useState<Task[] | null>(null);
  const [focus, setFocus] = useState<string | null>(null); const [multi, setMulti] = useState(false); const [menuOpen, setMenuOpen] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(new Set()); const [signedNow, setSignedNow] = useState<Map<string, { by: string; at: string }>>(new Map());
  const [pending, setPending] = useState<Map<string, string>>(new Map());   // signed here, the save still on its way
  const lines = tasks.filter((t) => !t.info); const isDone = (t: Task) => !!t.signed || skipped.has(t.key) || signedNow.has(t.key) || pending.has(t.key);
  const signedN = lines.filter(isDone).length;
  const lastSig = lines.map((t) => (t.signed?.at ? { by: t.signed.by, at: t.signed.at } : signedNow.get(t.key))).filter((x): x is { by: string; at: string } => !!x?.at)
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  const summary = `${signedN} of ${lines.length} done${lastSig ? ` · Last: ${[lastSig.by, clock(lastSig.at)].filter(Boolean).join(' ')}` : ''}`;
  const shown = (t: Task): Task => (t.signed ? t : skipped.has(t.key) ? { ...t, signed: { text: 'Skipped (admin override)' } }
    : pending.has(t.key) ? { ...t, signed: { by: pending.get(t.key), pending: true } } : signedNow.has(t.key) ? { ...t, signed: signedNow.get(t.key) } : t);
  if (mode === 'future') return <p className="flex items-center gap-3 rounded-2xl px-4 py-2.5 text-sm text-slate-500 ring-1 ring-slate-900/5" aria-label={`Stage ${n}: ${title} (later)`}>
    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 font-semibold">{n}</span>{title}</p>;
  if (mode === 'done') return (<section className="rounded-2xl ring-1 ring-slate-900/5" aria-label={`Stage ${n}: ${title} (done)`}>
    <button type="button" aria-expanded={view} onClick={() => setView((x) => !x)} className="flex min-h-12 w-full items-center gap-3 px-4 text-left text-sm font-semibold text-emerald-800">
      <span aria-hidden>✓</span><span className="flex-1">{title} · {summary}</span><span aria-hidden className="text-slate-500">{view ? '▴' : '▾'}</span></button>
    {view && <ul className="space-y-1 border-t border-slate-100 p-2">{tasks.map((t) => (t.info ? <InfoLine key={t.key} t={t} /> : <Strip key={t.key} t={shown(t)} />))}</ul>}</section>);
  const depOk = (t: Task) => !t.needs || sel.has(t.needs) || lines.some((x) => x.key === t.needs && isDone(x)) || !lines.some((x) => x.key === t.needs);
  const can = (t: Task) => !!t.ready && depOk(t);
  const open = lines.filter((t) => !isDone(t));
  const active = open.find((t) => t.key === focus) ?? open[0];
  const picked = open.filter((t) => sel.has(t.key)); const ready = picked.filter(can); const missing = picked.filter((t) => !can(t));
  const hint = (t: Task) => (t.ready ? (t.needs ? `Sign ${lines.find((x) => x.key === t.needs)?.label ?? 'the step before'} first` : '') : t.why ?? '');
  const skipEl = (t: Task) => t.skip ? <AdminSkip m={m} step={t.skip} cycleId={cycleId} label="Skip this step · admin override" onDone={() => { setSkipped((s) => new Set(s).add(t.key)); setMenuOpen(null); onDone?.([t.key]); }} /> : null;
  const dots = (k: string, label: string) => <button type="button" aria-label={label} aria-expanded={menuOpen === k} onClick={() => setMenuOpen((x) => (x === k ? null : k))}
    className="-my-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl leading-none text-slate-500">⋯</button>;
  return (<section className="space-y-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5" aria-label={`Stage ${n}: ${title}`}>
    <h3 className="flex items-center gap-3 font-semibold"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full ui-solid text-sm">{n}</span>
      <span className="min-w-0 flex-1">{title}<span className="block text-xs font-medium text-slate-600">{summary}</span></span>
      {admin && menu && dots('stage', `Admin options for ${title}`)}</h3>
    {admin && menu && menuOpen === 'stage' && <div className="rounded-xl bg-violet-500/5 p-2 ring-1 ring-violet-500/20">{menu}</div>}
    <ul className="space-y-1">{tasks.map((t) => {
      if (t.info) return <InfoLine key={t.key} t={t} />;
      if (isDone(t)) return <Strip key={t.key} t={shown(t)} />;
      if (multi) return <li key={t.key} className="space-y-2 rounded-xl px-2 py-1.5">
        <label className={`flex min-h-11 items-center gap-3 ${can(t) ? '' : 'opacity-60'}`}>
          <input type="checkbox" className="h-6 w-6 shrink-0" disabled={!can(t) && !sel.has(t.key)} checked={sel.has(t.key)} aria-label={`Done: ${t.label}`}
            onChange={(e) => setSel((s) => { const x = new Set(s); if (e.target.checked) x.add(t.key); else { x.delete(t.key); lines.filter((y) => y.needs === t.key).forEach((y) => x.delete(y.key)); } return x; })} />
          <span className="min-w-0 flex-1"><span className="block font-medium">{t.label}</span>{!can(t) && hint(t) && <span className="block text-xs text-slate-600">{hint(t)}</span>}</span></label>
        {t.body && <div className="pl-9">{t.body}</div>}</li>;
      if (t.key === active?.key) return <li key={t.key} className="space-y-2 rounded-xl bg-slate-500/10 p-3 ring-1 ring-slate-500/25" aria-label={`Now: ${t.label}`}>
        <p className="flex items-center gap-2"><span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full bg-sky-600" /><span className="min-w-0 flex-1 font-semibold">{t.label}</span>
          {admin && t.skip && dots(t.key, `Admin options for ${t.label}`)}</p>
        {admin && t.skip && menuOpen === t.key && <div className="rounded-xl bg-violet-500/5 p-2 ring-1 ring-violet-500/20">{skipEl(t)}</div>}
        {t.body}
        {!can(t) && hint(t) && <p className="text-sm text-slate-600">{hint(t)}</p>}
        <button type="button" disabled={!can(t)} onClick={() => setSigning([t])} aria-label={`Sign ${t.label} with PIN`} className={`${btn} h-14 w-full bg-emerald-700 text-lg text-white`}>{signText(t)}</button></li>;
      return <li key={t.key}><button type="button" onClick={() => setFocus(t.key)} className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left text-sm text-slate-700">
        <span aria-hidden className="h-4 w-4 shrink-0 rounded-full ring-2 ring-inset ring-slate-300" /><span className="min-w-0 flex-1 truncate">{t.label}</span>
        <span aria-hidden className="text-xs text-slate-500">Open ›</span></button></li>;
    })}</ul>
    {open.length > 1 && <button type="button" aria-pressed={multi} onClick={() => { setMulti((x) => !x); setSel(new Set()); }} className="min-h-11 px-1 text-sm font-semibold text-slate-900 underline">
      {multi ? 'Back to one at a time' : 'Sign several at once'}</button>}
    {multi && picked.length > 0 && <div className="kb-unstick sticky bottom-3 space-y-1">
      {missing.length > 0 && <p className="rounded-xl bg-amber-400/15 px-3 py-2 text-sm text-amber-900">Fill in first: {missing.map((t) => t.label).join(', ')}</p>}
      <button type="button" disabled={!!missing.length || !!signing} onClick={() => setSigning(ready)} className={`${btn} h-14 w-full bg-emerald-700 text-lg text-white shadow-lg`}>Sign {picked.length} selected · PIN</button></div>}
    {signing && person && <SignOff title={signing.length === 1 ? signing[0].label : `Sign ${signing.length} tasks`} allowOther onCancel={() => setSigning(null)} onSigned={async (who) => {
      const list0 = signing; const keys = list0.map((t) => t.key);
      const list = list0.flatMap((t) => t.items?.() ?? []).map((x) => ({ ...x, payload: { ...x.payload, signed_by: who.id } }));
      setPending((x) => new Map([...x, ...keys.map((k) => [k, who.name] as const)]));
      try { await actMany(list, person.id, `${list0.length} task${list0.length > 1 ? 's' : ''} signed · ${who.name}`); }
      finally { setPending((x) => { const y = new Map(x); keys.forEach((k) => y.delete(k)); return y; }); }
      list0.forEach((t) => t.after?.()); setSel(new Set()); setSigning(null); setFocus(null); setMulti(false);
      const at = new Date().toISOString();
      setSignedNow((x) => { const y = new Map(x); keys.forEach((k) => y.set(k, { by: who.name, at })); return y; }); onDone?.(keys);
    }} />}
    {children}
  </section>);
}
/** a signed task in one line: ✓ task · who · time [PASS], tap for the full detail (Done by … · date · values) */
function Strip({ t }: { t: Task }) {
  const [open, setOpen] = useState(false); const s = t.signed ?? {};
  const verdict = /^(PASS|FAIL|Leak rate failed)\b/.exec(s.text ?? '')?.[1];
  const who = s.pending ? `Pending sync${s.by ? ` · ${s.by}` : ''}` : [s.by, s.at ? clock(s.at) : null].filter(Boolean).join(' · ');
  const detail = [s.pending ? null : s.by ? `Done by ${s.by}${s.at ? ` · ${hm(s.at)}` : ''}` : s.at ? hm(s.at) : null, s.pending ? null : s.text].filter(Boolean).join(' · ');
  return <li className={`rounded-lg ${s.bad ? 'bg-red-500/10' : s.pending ? 'bg-amber-400/15' : 'bg-emerald-500/10'}`}>
    <button type="button" aria-expanded={open} onClick={() => setOpen((x) => !x)} className="flex min-h-11 w-full items-center gap-2 px-2 text-left text-sm">
      <span aria-hidden className={`w-4 shrink-0 font-semibold ${s.bad ? 'text-red-700' : s.pending ? 'text-amber-700' : 'text-emerald-700'}`}>{s.bad ? '✗' : s.pending ? '…' : '✓'}</span>
      <span className="min-w-0 flex-1 truncate"><span className="font-medium text-slate-800">{t.label}</span>{who && <span className={s.pending ? 'font-semibold text-amber-800' : 'text-slate-600'}> · {who}</span>}</span>
      {verdict && <span className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold ${verdict === 'PASS' ? 'bg-emerald-500/15 text-emerald-800' : 'bg-red-500/15 text-red-800'}`}>{verdict === 'PASS' ? 'Pass' : verdict === 'FAIL' ? 'Fail' : verdict}</span>}</button>
    {open && detail && <p className={`px-8 pb-2 text-xs ${s.bad ? 'font-semibold text-red-800' : 'text-slate-700'}`}>{detail}</p>}</li>;
}
function InfoLine({ t }: { t: Task }) {
  return <li className="flex min-h-11 items-center gap-3 px-2 text-sm text-slate-600"><span aria-hidden className="w-4 shrink-0 text-center text-slate-400">·</span>
    <span className="min-w-0 flex-1"><span className="font-medium text-slate-700">{t.label}</span>{t.why ? ` · ${t.why}` : ''}</span></li>;
}

const FIXES = [['change_moly', 'Change moly'], ['change_pieces', 'Change piece(s)'], ['interchange', 'Interchange piece positions']] as const;
const ESC: Record<string, string> = { h2_run: 'Run H₂ (then re-test)', oring: 'Clean / replace the O-ring', plasma_on: 'Ignite plasma', plasma_off: 'Turn off plasma (then re-test)', maintenance_transfer: 'Transfer to maintenance · Vacuum issue / leak' };
const O2_MIN = 11;   // pre-filled minutes per round (editable, owner 21-12-2026)
/** stable ids per unsigned task (a retry after a dropped signal re-sends the same rows); dropped once signed */
const IDS = new Map<string, string>();
const stableId = (k: string) => { let v = IDS.get(k); if (!v) { v = uuid(); IDS.set(k, v); } return v; };
const stage = (m: Machine, stage: string, extra: Record<string, unknown> = {}): Item => ({ kind: 'cycle.stage', payload: { stage_id: uuid(), machine_id: m.id, stage, result: 'done', ...extra } });

/** Stages 1 + 2 worked out from the steps saved so far (before the cycle: m.prep; after it started: the cycle's own steps) */
type ChamberMolyPick = { ids: string[]; stack: string; top: boolean };
/** Chamber load moly stack (owner 21-12-2026): the same Top / optional Middle / Bottom pickers as Make a batch and Start cycle,
 *  with the stacking written out (editable). Reports the ids bottom → top (the last one is the top moly) and the stacking text. */
function ChamberMoly({ own: ownIn, onChange }: { own: Batch['molies']; onChange: (v: ChamberMolyPick) => void }) {
  const { floor } = useFloor();
  const own = useMemo(() => (ownIn ?? []).filter((x): x is typeof x & { id: string } => !!x.id), [ownIn]);   // top first
  const [slots, setSlots] = useState<{ top: string | null; mid: string | null; bottom: string | null }>(() => ({
    top: own[0]?.id ?? null, mid: own.length > 2 ? own[1].id : null, bottom: own.length > 1 ? own[own.length - 1].id : null }));
  const [midOn, setMidOn] = useState(own.length > 2); const [stackEdited, setStackEdited] = useState<string | null>(null);
  const [openSlot, setOpenSlot] = useState<'top' | 'mid' | 'bottom' | null>(own.length ? null : 'top');
  const pool: Moly[] = useMemo(() => [...own.map((x) => ({ id: x.id, moly_no: x.moly_no, kind: x.kind, diameter: x.diameter, thickness: x.thickness, button: x.button, code: x.code })),
    ...(floor?.molies ?? []).filter((x) => !own.some((o) => o.id === x.id))], [own, floor?.molies]);
  const molyOf = (id: string | null) => (id ? pool.find((x) => x.id === id) ?? null : null);
  const top = molyOf(slots.top), mid = midOn ? molyOf(slots.mid) : null, bottom = molyOf(slots.bottom);
  const topFirst = [top, mid, bottom].filter(Boolean) as Moly[];
  const ids = [...topFirst].reverse().map((x) => x.id);   // bottom → top, as at Make a batch / Start cycle
  const freeFor = (mine: string | null) => pool.filter((x) => x.id === mine || !ids.includes(x.id));
  const stack = stackEdited ?? stackText(topFirst);
  const setSlot = (k: 'top' | 'mid' | 'bottom', x: Moly | null) => { setSlots((v) => ({ ...v, [k]: x?.id ?? null })); setStackEdited(null);
    if (x) setOpenSlot(k === 'top' && !slots.bottom ? 'bottom' : null); };
  const swapWarn = stackWarning(top, bottom); const key = `${ids.join(',')}|${stack}|${!!top}`;
  useEffect(() => { onChange({ ids, stack, top: !!top }); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (<div className="space-y-2" aria-label="Moly details at chamber load">
    <MolyPicker label="Top moly" hint="flat, bigger · pieces sit on it" prefer="flat" molies={freeFor(slots.top)} value={top} onChange={(x) => setSlot('top', x)} open={openSlot === 'top'} setOpen={(v) => setOpenSlot(v ? 'top' : null)} />
    {midOn ? <MolyPicker label="Middle moly" hint="only for 3 molies" prefer="all" molies={freeFor(slots.mid)} value={mid} onChange={(x) => { setSlot('mid', x); if (!x) setMidOn(false); }} open={openSlot === 'mid'} setOpen={(v) => setOpenSlot(v ? 'mid' : null)} />
      : <button type="button" onClick={() => { setMidOn(true); setOpenSlot('mid'); }} className="min-h-9 px-1 text-sm font-medium text-slate-600 underline">+ a middle moly</button>}
    <MolyPicker label="Bottom moly" hint="smaller, usually groove" prefer="groove" molies={freeFor(slots.bottom)} value={bottom} onChange={(x) => setSlot('bottom', x)} open={openSlot === 'bottom'} setOpen={(v) => setOpenSlot(v ? 'bottom' : null)} />
    {top && !bottom && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900" role="status">Only one moly picked: add the bottom moly if two are loaded.</p>}
    {swapWarn && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900" role="status">{swapWarn}</p>}
    <label className="block text-sm font-medium text-slate-800">Moly stacking (auto, editable)
      <input className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-900" value={stack} onChange={(e) => setStackEdited(e.target.value)} aria-label="Moly stacking at chamber load" placeholder="e.g. 80*4(F) & 64*4(G45)" /></label>
  </div>);
}

function useGrowthTasks(m: Machine, batchId: string | null, st: StageRow[], lt: LeakRow[], live: boolean, stackBlank = false, ownMolies: Batch['molies'] = null) {
  // moly stacking left blank at Make a batch (owner 20-12-2026): Chamber Load asks for it (type it, or confirm as loaded)
  // owner 21-12-2026: no "loaded without a written stacking" waiver: blank moly is picked here (same pickers as Start cycle) or at Start cycle
  const [chMoly, setChMoly] = useState<ChamberMolyPick>({ ids: [], stack: '', top: false });
  const [check, setCheck] = useState<'pass' | 'fail' | null>(null); const [checkPhotos, setCheckPhotos] = useState<PhotoRef[]>([]); const [fixes, setFixes] = useState<string[]>([]); const [fixPhotos, setFixPhotos] = useState<PhotoRef[]>([]);
  const leak = useLeak(m, 'pre', 'Pre-leak');
  const id = (k: string) => stableId(`${m.id}:${k}`); const done = (k: string) => { IDS.delete(`${m.id}:${k}`); };
  const [o2Min, setO2Min] = useState([String(O2_MIN), String(O2_MIN)]);
  const by = (k: string) => st.filter((s) => s.stage === k);
  // ── stage 1
  const cs = cleaningSigners(m.checklist_signed ?? []);   // names and time from the floor snapshot (0149), no read of its own
  const s1: Task[] = [{ key: 'cleaning', label: 'Machine cleaning', signed: cs ? { by: cs.by, at: cs.at, text: 'Cleaning checklist' } : { text: 'Checklist signed' } }];
  const load = lastOf(by('chamber_load'));
  s1.push(load ? { key: 'load', label: 'Chamber load', signed: signedOf(load) }
    : { key: 'load', label: 'Chamber load', ready: !stackBlank || chMoly.top || !!chMoly.stack.trim(), why: 'Moly stacking was left blank: pick the molies as loaded', skip: 'chamber_load',
      body: stackBlank ? <div className="space-y-2 rounded-xl bg-amber-400/15 p-3 text-sm text-amber-900"><p className="font-semibold">Moly stacking was left blank at Make a batch: pick the molies as loaded.</p>
        <ChamberMoly own={ownMolies} onChange={setChMoly} /></div> : undefined,
      items: () => [stage(m, 'chamber_load', { stage_id: id('load'), batch_id: batchId, ...(stackBlank ? { data: { moly_ids: chMoly.ids.length ? chMoly.ids : null, moly_stacking: chMoly.stack.trim() || null } } : {}) })], after: () => done('load') });
  // every check and rework so far, in order, as locked lines
  const hist = st.filter((s) => s.stage === 'condition_check' || FIXES.some(([k]) => k === s.stage)).sort((a, b) => a.at.localeCompare(b.at));
  hist.forEach((s) => s1.push({ key: s.id, label: s.stage === 'condition_check' ? 'Condition & particle check' : `Rework · ${FIXES.find(([k]) => k === s.stage)![1]}`,
    signed: signedOf(s, s.stage === 'condition_check' ? (s.result === 'pass' ? 'PASS' : 'FAIL') : 'done', s.result === 'fail') }));
  const lastCheck = lastOf(by('condition_check')); const condOk = lastCheck?.result === 'pass';
  const reworked = !!lastCheck && after(st, lastCheck.at).some((s) => FIXES.some(([k]) => k === s.stage));
  if (!condOk) {
    const failed = lastCheck?.result === 'fail';
    const reworkReady = fixes.length > 0 && (!fixes.includes('interchange') || fixPhotos.length > 0);
    if (failed) s1.push({ key: 'rework', label: 'Rework after the failed check', ready: reworkReady,
      why: !fixes.length ? 'Pick what was done' : 'Take the updated plotting photo',
      body: <div className="space-y-2"><div className="flex flex-wrap gap-2">{FIXES.map(([k, l]) => <button key={k} type="button" aria-pressed={fixes.includes(k)} className={chip(fixes.includes(k))}
          onClick={() => setFixes((f) => (f.includes(k) ? f.filter((x) => x !== k) : [...f, k]))}>{l}</button>)}</div>
        {fixes.includes('interchange') && <PhotoInput label="Updated plotting photo" kind="plotting" value={fixPhotos} onChange={setFixPhotos} required />}</div>,
      items: () => fixes.map((k) => ({ kind: 'cycle.stage', payload: { stage_id: id(`fix:${k}`), machine_id: m.id, stage: k, result: 'done', batch_id: batchId, photos: k === 'interchange' ? fixPhotos : [] } })),
      after: () => { fixes.forEach((k) => done(`fix:${k}`)); setFixes([]); setFixPhotos([]); } });
    s1.push({ key: 'check', label: failed ? 'Re-check condition & particles' : 'Condition & particle check', short: failed ? 'Re-check' : 'Condition check', skip: 'condition_check',
      // proof photo on Pass AND Fail (owner 21-12-2026); a re-check after rework needs a fresh one
      ready: !!check && checkPhotos.length > 0 && (!failed || reworked || reworkReady),
      why: !check ? 'Choose Pass or Fail' : !checkPhotos.length ? 'Take the condition check photo' : 'Log the rework first',
      body: <div className="space-y-2"><div className="grid grid-cols-2 gap-2">{(['pass', 'fail'] as const).map((r) => <button key={r} type="button" aria-pressed={check === r} onClick={() => setCheck(check === r ? null : r)}
        className={`${btn} ${check === r ? (r === 'pass' ? 'bg-emerald-700 text-white' : 'bg-red-700 text-white') : 'ring-1 ring-inset ring-slate-300'}`}>{r === 'pass' ? 'Pass' : 'Fail'}</button>)}</div>
        <PhotoInput label="Condition check photo" kind="condition" value={checkPhotos} onChange={setCheckPhotos} required /></div>,
      items: () => [{ kind: 'cycle.stage', payload: { stage_id: id('check'), machine_id: m.id, stage: 'condition_check', result: check, batch_id: batchId, photos: checkPhotos } }],
      after: () => { done('check'); setCheck(null); setCheckPhotos([]); } });
  }
  // ── stage 2: pre-leak after the check passed, escalation by the number of fails, O₂ 2 × 11 min after the pass
  const condAt = condOk ? lastCheck!.at : null;
  const leaks = after(lt.filter((t) => t.phase === 'pre'), condAt).sort((a, b) => a.at.localeCompare(b.at));
  const s2: Task[] = [];
  // a failed test does not stop the floor (owner 28-12-2026): once any pre-leak test is signed, O₂ and the start open; the escalation
  // steps and a re-test stay offered until one passes
  const fails = leaks.filter((t) => t.result === 'fail'); const pass = leaks.find((t) => t.result === 'pass'); const tested = leaks.length > 0;
  leaks.forEach((t, i) => { s2.push({ key: t.id, label: `Pre-leak test${i ? ` · try ${i + 1}` : ''}`, signed: signedOf(t, leakText(t), t.result === 'fail') });
    if (t.result === 'fail') { const nxt = leaks[i + 1]?.at; const n = leaks.slice(0, i + 1).filter((x) => x.result === 'fail').length;
      after(st, t.at).filter((s) => s.stage in ESC && (!nxt || s.at < nxt)).forEach((s) => s2.push({ key: s.id, label: `Step ${Math.min(n, 3)} · ${ESC[s.stage]}`, signed: signedOf(s) })); } });
  if (!pass) {
    const lastFail = lastOf(fails); const since = after(st, lastFail?.at);
    const esc = !fails.length ? [] : fails.length === 1 ? ['h2_run'] : fails.length === 2 ? ['oring', 'plasma_on', 'plasma_off'] : ['maintenance_transfer'];
    const left = esc.filter((k) => !since.some((s) => s.stage === k));
    left.forEach((k) => s2.push({ key: `esc:${k}`, label: `Step ${Math.min(fails.length, 3)} · ${ESC[k]} (optional)`, ready: true,
      items: () => { const it: Item[] = [{ kind: 'cycle.stage', payload: { stage_id: id(`esc:${k}`), machine_id: m.id, stage: k, result: 'done', batch_id: batchId, data: k === 'maintenance_transfer' ? { laps: lastFail?.laps ?? [], fails: fails.length } : {} } }];
        if (k === 'maintenance_transfer') { const note = `Pre-leak failed ×${fails.length} · laps ${(lastFail?.laps ?? []).map((s) => fmtSec(Number(s))).join(' · ')}`;
          it.push({ kind: 'maintenance.start', payload: { maintenance_id: id('mt'), machine_id: m.id, reason_code: 'vacuum', reason: note, down_text: downText('vacuum', note) } }); }
        return it; }, after: () => { done(`esc:${k}`); done('mt'); } }));
    if (!left.length || left.length < esc.length || !esc.length) s2.push({ key: 'leak', label: fails.length ? 'Pre-leak re-test (optional)' : 'Pre-leak test', skip: 'pre_leak',
      ready: leak.ready && !left.length, why: left.length ? 'Sign the escalation step first' : 'Run the test: it marks Pass or Failed itself',
      body: left.length ? undefined : leak.body, items: () => [leak.item(null, batchId)], after: () => leak.reset() });
  }
  const leakN = s2.length;   // the rail shows the leak steps and the O₂ rounds as their own steps
  const o2Rows = after(by('o2_treatment'), leaks[0]?.at ?? null).sort((a, b) => a.at.localeCompare(b.at));
  for (let r = 1; r <= 2; r++) {
    const row = o2Rows[r - 1]; const mins = Number(o2Min[r - 1]);
    const setMin = (v: string) => setO2Min((x) => x.map((y, i) => (i === r - 1 ? v : y)));
    s2.push(row ? { key: row.id, label: `O₂ treatment · round ${r}`, signed: signedOf(row, `${Number(row.data?.minutes) || O2_MIN} min`) }
      : { key: `o2:${r}`, label: `O₂ treatment · round ${r}`, skip: r === 2 ? 'o2_treatment' : undefined, ready: tested && mins > 0, needs: r === 2 && !o2Rows[0] ? 'o2:1' : undefined,
        why: !tested ? 'After the pre-leak test' : 'Enter the minutes taken',
        body: !tested ? undefined : <div className="max-w-48"><Num label={`Round ${r} · minutes taken`} unit="min" value={o2Min[r - 1]} onChange={setMin} /></div>,
        items: () => [{ kind: 'cycle.stage', payload: { stage_id: id(`o2:${r}`), machine_id: m.id, stage: 'o2_treatment', result: 'done', batch_id: batchId, data: { round: r, minutes: mins } } }],
        after: () => { done(`o2:${r}`); setMin(String(O2_MIN)); } });
  }
  return { s1, s2, sLeak: s2.slice(0, leakN), sO2: s2.slice(leakN), s1Done: s1.every((t) => t.signed), leakDone: tested, leakPass: !!pass, leakFail: leakFailure(leaks, 'pre'), s2Ready: tested && o2Rows.length >= 2 };
}

/** the sticky 4-step rail of Start cycle and End cycle (owner 22-12-2026: the same calm layout for both): ✓ / number · name, and done /
 *  x of y / now / later under it; a tap shows that step (onPick), the rail of a single-form step (Shut down) only shows where you are */
export function Rail({ labels, done, cur, view, sub, onPick, label, failed }: { /** the step that is done but failed */ failed?: number | null; labels: readonly string[]; done: boolean[]; cur: number; view: number; sub?: (k: number) => string; onPick?: (k: number) => void; label: string }) {
  return <nav aria-label={label} className="kb-unstick sticky top-0 z-10 grid grid-cols-4 gap-1 rounded-2xl bg-slate-100 p-1 shadow-sm ring-1 ring-slate-900/5">
    {labels.map((l, i) => { const k = i + 1; const on = view === k;
      const cls = `flex min-h-12 flex-col items-center justify-center rounded-xl px-0.5 text-center leading-tight ${on ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-900/10' : failed === k ? 'text-red-800' : done[i] ? 'text-emerald-800' : k === cur ? 'text-slate-900' : 'text-slate-500'}`;
      const body = <><span className="text-[11px] tabular-nums">{failed === k ? '✗ failed' : done[i] ? '✓ done' : k === cur ? (sub?.(k) ? `${sub(k)} done` : 'now') : `${k} · later`}</span>
        <span className="text-[12px] font-semibold">{l}</span></>;
      return onPick ? <button key={l} type="button" aria-current={on ? 'step' : undefined} onClick={() => onPick(k)} className={cls}>{body}</button>
        : <span key={l} aria-current={on ? 'step' : undefined} className={cls}>{body}</span>; })}
  </nav>;
}
export const END_RAIL = ['Shut down', 'Chamber open', 'Back-side clean', 'Result'] as const;

/** a later step seen from the rail: what comes, view only until the step before is signed */
function Later({ title, after: prev, tasks }: { title: string; after: string; tasks: Task[] }) {
  return <section className="space-y-1 rounded-2xl p-3 ring-1 ring-slate-900/5" aria-label={`${title} (later)`}>
    <p className="text-sm font-semibold text-slate-700">{title}</p>
    <p className="text-sm text-slate-600">Opens after {prev}. What comes:</p>
    <ul className="text-sm text-slate-600">{tasks.filter((t) => !t.info).map((t) => <li key={t.key} className="flex min-h-9 items-center gap-2"><span aria-hidden className="h-3 w-3 rounded-full ring-2 ring-inset ring-slate-300" />{t.label}</li>)}
      {!tasks.length && <li>The steps appear once the step before is signed.</li>}</ul></section>;
}

/** Before growth (owner 21-12-2026): a sticky 4-step rail (Prep · Leak · O₂ plasma · Start) and only the step in view below it; the rail jumps to
 *  any step (a later one is view-only until the one before is signed). `children(locked)` is the Start methane form (start time = the tap). */
export function PreGrowth({ m, batch, children }: { m: Machine; batch: Batch; children: (locked: boolean) => ReactNode }) {
  const [backlog, setBl] = useState(() => typeof window !== 'undefined' && backlogOn(m.id));
  const st = (m.prep?.stages ?? []).filter((s) => !s.batch_id || s.batch_id === batch.id);
  const { s1, sLeak, sO2, s1Done, leakDone, leakPass, leakFail, s2Ready } = useGrowthTasks(m, batch.id, st, m.prep?.leak_tests ?? [], true, !batch.moly_stacking_text?.trim(), batch.molies);
  const [over, setOver] = useState(false);   // admin skipped the rest of stage 1 / 2
  const [pickStep, setPickStep] = useState<RailStep | null>(null);
  if (backlog) return <><p className="rounded-xl bg-violet-500/10 p-3 text-sm text-violet-900">Admin backlog mode: SOP steps skipped, start time can be set. Logged for the owner.</p>{children(false)}</>;
  const s2Done = s2Ready || over;
  const done = [s1Done || over, leakDone || over, s2Done, false];
  const cur = (done.findIndex((x) => !x) + 1) as RailStep; const view = pickStep ?? cur;
  const steps: { title: string; tasks: Task[] }[] = [{ title: 'Pre-Growth Prep', tasks: s1 }, { title: 'Pre-leak test', tasks: sLeak }, { title: 'O₂ plasma treatment', tasks: sO2 }];
  const menu = !s2Done ? <div className="space-y-1">
    <AdminSkip m={m} step="pre_growth" label="Skip the remaining steps · admin override" onDone={() => { setOver(true); setPickStep(null); }} />
    <AdminSkip m={m} step="backlog" label="Backlog mode · enter an old cycle" onDone={() => { setBacklog(m.id, true); setBl(true); }} /></div> : undefined;
  const count = (ts: Task[]) => { const l = ts.filter((t) => !t.info); return `${l.filter((t) => t.signed).length}/${l.length}`; };
  return (<div className="space-y-2" aria-label="Cycle checklist">
    <h2 className="text-lg font-bold">Start cycle {nextCycleNo(batch)} · checklist on {m.code}</h2>
    {leakFail && <LeakFailedBanner t={leakFail} />}
    <Rail label="Checklist steps" labels={RAIL} done={done} failed={leakFail ? 2 : null} cur={cur} view={view} sub={(k) => (k < 4 ? count(steps[k - 1].tasks) : '')} onPick={(k) => setPickStep(k === cur ? null : (k as RailStep))} />
    {view < 4 && (view > cur ? <Later title={steps[view - 1].title} after={RAIL[cur - 1]} tasks={steps[view - 1].tasks} />
      : <Stage key={view} m={m} n={view} title={steps[view - 1].title} tasks={steps[view - 1].tasks} mode={done[view - 1] && !(view === 2 && !leakPass && !over) ? 'done' : 'open'} expanded menu={menu} onDone={() => setPickStep(null)} />)}
    {view === 4 && (s1Done || over) && s2Done ? <section className="space-y-2" aria-label="Start methane recipe"><p className="px-1 text-sm font-semibold">Start methane recipe · locks the start time; deposition hours count from here</p>{children(true)}</section>
      : view === 4 && <p className="rounded-2xl p-3 text-sm text-slate-600 ring-1 ring-slate-900/5">Start methane opens after {RAIL[cur - 1]} · it locks the start time.</p>}
  </div>);
}

/** After Mark Shut down: stages 1 + 2 as done lines, stage 3 open; `children` (the result form) once the post-cycle steps are signed */
export function PostCooldown({ m, children }: { m: Machine; children: ReactNode }) {
  const c = m.cycle!; const st: StageRow[] = c.stages ?? []; const lt = c.leak_tests ?? [];
  const { s1, s2 } = useGrowthTasks(m, m.batch?.id ?? null, st, lt, false);
  const leak = useLeak(m, 'post', 'Post-leak'); const [photos, setPhotos] = useState<PhotoRef[]>([]);
  const [over, setOver] = useState(false); const [mine, setMine] = useState<Set<string>>(new Set());   // signed / skipped here, server copy not reloaded yet
  const [pickStep, setPickStep] = useState<number | null>(null);
  if (backlogOn(m.id)) return <>{children}</>;
  const id = (k: string) => stableId(`${m.id}:post:${k}`);
  const post = lt.filter((t) => t.phase === 'post'); const postFail = leakFailure(lt, 'post'); const preFail = leakFailure(lt, 'pre');
  const open = lastOf(st.filter((s) => s.stage === 'chamber_open')); const clean = lastOf(st.filter((s) => s.stage === 'backside_clean'));
  const leakTasks: Task[] = [
    ...post.map((t, i) => ({ key: t.id, label: `Post-leak test${i ? ` · try ${i + 1}` : ''}`, signed: signedOf(t, leakText(t), t.result === 'fail') })),
    ...(post.length ? [] : [{ key: 'post', label: 'Post-leak test · before opening', short: 'Post-leak test', skip: 'post_leak', ready: leak.ready, why: 'Chamber still closed: run the test, it marks Pass or Failed itself',
      body: leak.body, items: () => [leak.item(c.id, m.batch?.id)], after: () => leak.reset() } as Task])];
  const openTask: Task = open ? { key: 'open', label: 'Open chamber · lot condition photo', signed: signedOf(open) }
    : { key: 'open', label: 'Open chamber · lot condition photo', short: 'Chamber open', skip: 'chamber_open', ready: photos.length > 0, why: 'Take the lot condition photo(s)',
      body: <PhotoInput label="Chamber open — lot condition (photos)" kind="chamber_open" value={photos} onChange={setPhotos} required />,
      items: () => [{ kind: 'cycle.stage', payload: { stage_id: id('open'), machine_id: m.id, cycle_id: c.id, stage: 'chamber_open', result: 'done', photos } }], after: () => { IDS.delete(`${m.id}:post:open`); setPhotos([]); } };
  const cleanTask: Task = clean ? { key: 'clean', label: 'Back-side carbon cleaning', signed: signedOf(clean) }
    : { key: 'clean', label: 'Back-side carbon cleaning', short: 'Back-side clean', skip: 'backside_clean', ready: true,
      items: () => [{ kind: 'cycle.stage', payload: { stage_id: id('clean'), machine_id: m.id, cycle_id: c.id, stage: 'backside_clean', result: 'done' } }], after: () => { IDS.delete(`${m.id}:post:clean`); } };
  // owner 20-12-2026: Make Result opens as soon as post-leak, the lot photo and back-side cleaning are signed (live or back-dated shut down)
  // owner 22-12-2026: the same rail as Start cycle: 1 Shut down (done) · 2 Open (post-leak, lot photo) · 3 Clean · 4 Result
  const d2 = ((post.length > 0 || mine.has('post')) && (!!open || mine.has('open'))) || over; const d3 = (!!clean || mine.has('clean')) || over;
  const s3Done = d2 && d3;
  const done = [true, d2, d3, false]; const cur = done.findIndex((x) => !x) + 1; const view = pickStep ?? cur;
  const shutTask: Task = { key: 'shut', label: 'Shut down', signed: { at: c.shutdown_at ?? undefined, text: `${hhmm(depositionHours(c))} active methane` } };
  const menu = !s3Done ? <AdminSkip m={m} step="post_cycle" cycleId={c.id} label="Skip to the result · admin override" onDone={() => { setOver(true); setPickStep(null); }} /> : undefined;
  const onDone = (k: string[]) => { setMine((x) => new Set([...x, ...k])); setPickStep(null); };
  const left = (ts: Task[]) => { const l = ts.filter((t) => !t.info); return `${l.filter((t) => t.signed || mine.has(t.key)).length}/${l.length}`; };
  return (<div className="space-y-2" aria-label="Cycle checklist">
    {preFail && <LeakFailedBanner t={preFail} />}
    {postFail && <LeakFailedBanner t={postFail} />}
    <Rail label="End cycle steps" labels={END_RAIL} done={done} failed={postFail && done[1] ? 2 : null} cur={cur} view={view} sub={(k) => (k === 2 ? left([...leakTasks, openTask]) : k === 3 ? left([cleanTask]) : '')} onPick={(k) => setPickStep(k === cur ? null : k)} />
    {view === 1 && <Stage m={m} n={1} title="Shut down" tasks={[shutTask]} mode="done" expanded />}
    {view === 2 && <Stage key="open" m={m} n={2} title="Post-leak & chamber open" tasks={[...leakTasks, openTask]} mode={d2 ? 'done' : 'open'} expanded cycleId={c.id} menu={menu} onDone={onDone} />}
    {view === 3 && (cur < 3 ? <Later title="Back-side carbon cleaning" after="the chamber is open" tasks={[cleanTask]} />
      : <Stage key="clean" m={m} n={3} title="Back-side carbon cleaning" tasks={[cleanTask]} mode={d3 ? 'done' : 'open'} expanded cycleId={c.id} menu={menu} onDone={onDone} />)}
    {view === 4 && (s3Done ? children : <p className="rounded-2xl p-3 text-sm text-slate-600 ring-1 ring-slate-900/5">The result opens after {END_RAIL[cur - 1].toLowerCase()} · then PE15 heat treatment.</p>)}
    {/* the start-cycle steps of this run, folded */}
    <Stage m={m} n={1} title="Pre-Growth Prep" tasks={s1} mode="done" />
    <Stage m={m} n={2} title="Vacuum & Start" tasks={s2} mode="done" />
  </div>);
}
