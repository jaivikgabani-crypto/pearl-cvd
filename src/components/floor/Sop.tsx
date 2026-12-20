'use client';
// Cycle SOP checklist (owner 19-12-2026, 0130) in 3 stages; only the current one is open:
//  1 Pre-Growth Prep: machine cleaning · chamber load · condition & particle check (+ rework until Pass)
//  2 Vacuum & Start: pre-leak 3-lap test (+ fail escalation) · O₂ treatment 2 × 11 min · start methane recipe
//  3 Post-Cycle (after Mark Shut down): post-leak before opening · stage condition photo · back-side carbon cleaning · result · PE15 heat
// Batch-sign: an operator ticks every task they did and signs once (name + PIN) → one sync_push. Signed tasks stay locked as ✓ Name · time.
// A task that needs data (leak test, photo, rework choice, Pass / Fail) can be ticked only once that is entered.
import { type ReactNode, useEffect, useState } from 'react';
import Num from '@/components/Num';
import PhotoInput from '@/components/PhotoInput';
import SignOff, { usePinGate } from '@/components/SignOff';
import { act, actMany, type Batch, type LeakRow, type Machine, type StageRow } from '@/lib/floor';
import { downText } from '@/lib/maintenance';
import { uuid } from '@/lib/outbox';
import type { PhotoRef } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { after, backlogOn, fmtSec, isPlainAdmin, lapSeconds, LAPS, lastOf, leakTargets, loadTimer, loadWatch, saveTimer, saveWatch, setBacklog, torr, type Watch } from '@/lib/sop';

const btn = 'press h-12 rounded-xl px-4 font-semibold disabled:opacity-50';
const chip = (on: boolean) => `min-h-11 rounded-full px-3 text-sm font-semibold ring-1 ring-inset ${on ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-800 ring-slate-300'}`;
const hm = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
/** the clock for live timers: updated by an interval while `on` (render stays pure) */
export const useNow = (on: boolean, ms = 250) => { const [now, setNow] = useState(0);
  useEffect(() => { if (!on) return; const tick = () => setNow(Date.now()); tick(); const t = setInterval(tick, ms); return () => clearInterval(t); }, [on, ms]); return now; };

type Item = { kind: string; payload: Record<string, unknown> };
/** one checklist line. `signed` = locked; else it can be ticked once `ready`; `items` are saved when it is signed */
export type Task = { key: string; label: string; signed?: { by?: string | null; at?: string; text?: string; bad?: boolean }; ready?: boolean; why?: string;
  body?: ReactNode; items?: () => Item[]; after?: () => void; skip?: string; info?: boolean };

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
const leakItem = (m: Machine, phase: 'pre' | 'post', w: Watch, cycleId?: string | null, batchId?: string | null): Item => ({ kind: 'leak.test', payload: {
  test_id: w.id ?? uuid(), machine_id: m.id, cycle_id: cycleId ?? null, batch_id: batchId ?? null, phase, start_torr: w.startTorr,
  laps: lapSeconds(w).map((s) => Math.round(s * 10) / 10), result: w.result, started_at: new Date(w.startedAt).toISOString() } });

/** 3-lap leak test: starting Torr → Start → one tap per +0.0010 Torr target → PASS / FAIL (or Fail early). Saved when the task is signed. */
function LeakWatch({ w, put, name }: { w: Watch | null; put: (w: Watch | null) => void; name: string }) {
  const [start, setStart] = useState('');
  const running = !!w && !w.result && w.laps.length < LAPS; const now = useNow(running);
  if (!w) return (<div className="space-y-2">
    <Num label="Starting pressure" unit="Torr" value={start} onChange={setStart} placeholder="0.0096" />
    <button type="button" disabled={!(Number(start) > 0)} onClick={() => put({ id: uuid(), startTorr: Number(start), startedAt: Date.now(), laps: [] })} className={`${btn} w-full bg-slate-900 text-white`}>Start {name.toLowerCase()} test</button></div>);
  const laps = lapSeconds(w); const live = running && now ? Math.max(0, now - (w.laps.at(-1) ?? w.startedAt)) / 1000 : null;
  const total = laps.reduce((a, b) => a + b, 0) + (live ?? 0);
  return (<div className="space-y-2">
    <ol className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200" aria-label={`${name} laps`}>
      {leakTargets(w.startTorr).map(([a, b], i) => <li key={i} className={`flex items-center justify-between px-3 py-2 text-sm ${running && i === w.laps.length ? 'bg-sky-500/10' : ''}`}>
        <span>Lap {i + 1} · <span className="tabular-nums">{torr(a)} → {torr(b)}</span></span>
        <b className="tabular-nums">{i < laps.length ? fmtSec(laps[i]) : running && i === w.laps.length && live != null ? fmtSec(live) : '—'}</b></li>)}
      <li className="flex items-center justify-between px-3 py-2 text-sm font-semibold"><span>Total</span><span className="tabular-nums">{fmtSec(total)}</span></li>
    </ol>
    {w.result ? <p className={`rounded-xl px-3 py-2 text-sm font-semibold ${w.result === 'pass' ? 'bg-emerald-500/10 text-emerald-800' : 'bg-red-500/10 text-red-800'}`}>
        {name} {w.result.toUpperCase()} · tick it and sign <button type="button" className="ml-2 font-normal underline" onClick={() => put({ ...w, result: undefined })}>change</button></p>
      : running ? <>
        <button type="button" onClick={() => put({ ...w, laps: [...w.laps, Date.now()] })} className={`${btn} h-16 w-full bg-sky-700 text-lg text-white`}>
          Reached {torr(leakTargets(w.startTorr)[w.laps.length][1])} · lock lap {w.laps.length + 1}</button>
        <button type="button" onClick={() => put({ ...w, result: 'fail' })} className={`${btn} w-full text-red-700 ring-1 ring-inset ring-red-500/30`}>Fail early · vacuum won&apos;t hold</button></>
      : <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => put({ ...w, result: 'pass' })} className={`${btn} h-14 bg-emerald-700 text-white`}>PASS</button>
        <button type="button" onClick={() => put({ ...w, result: 'fail' })} className={`${btn} h-14 bg-red-700 text-white`}>FAIL</button></div>}
    {!w.result && <button type="button" onClick={() => put(null)} className="h-10 w-full text-sm text-slate-600 underline">Start again</button>}
  </div>);
}

const signedOf = (r: { by?: string | null; at: string }, text?: string, bad?: boolean) => ({ by: r.by, at: r.at, text, bad });
const leakText = (t: LeakRow) => `${t.result.toUpperCase()} · ${torr(t.start_torr)} · ${(t.laps ?? []).map((s) => fmtSec(Number(s))).join(' · ') || 'no lap'}`;

/** one stage: open = tick + batch-sign; done = one tap-to-view line; future = one grey line */
function Stage({ m, n, title, tasks, mode, cycleId, children }: { m: Machine; n: number; title: string; tasks: Task[]; mode: 'open' | 'done' | 'future'; cycleId?: string | null; children?: ReactNode }) {
  const { person } = useSession(); const [view, setView] = useState(false); const [sel, setSel] = useState<Set<string>>(new Set()); const [signing, setSigning] = useState(false);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const lines = tasks.filter((t) => !t.info); const isDone = (t: Task) => !!t.signed || skipped.has(t.key);
  const signedN = lines.filter(isDone).length;
  if (mode === 'future') return <p className="flex items-center gap-3 rounded-2xl px-4 py-2.5 text-sm text-slate-500 ring-1 ring-slate-900/5" aria-label={`Stage ${n}: ${title} (later)`}>
    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 font-semibold">{n}</span>{title}</p>;
  if (mode === 'done') return (<section className="rounded-2xl ring-1 ring-slate-900/5" aria-label={`Stage ${n}: ${title} (done)`}>
    <button type="button" aria-expanded={view} onClick={() => setView((x) => !x)} className="flex min-h-12 w-full items-center gap-3 px-4 text-left text-sm font-semibold text-emerald-800">
      <span aria-hidden>✓</span><span className="flex-1">{title} · {signedN}/{lines.length} signed</span><span aria-hidden className="text-slate-500">{view ? '▴' : '▾'}</span></button>
    {view && <ul className="divide-y divide-slate-100 border-t border-slate-100 px-4">{tasks.map((t) => <Line key={t.key} t={t} />)}</ul>}</section>);
  const ready = lines.filter((t) => !isDone(t) && t.ready && sel.has(t.key));
  return (<section className="space-y-2 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5" aria-label={`Stage ${n}: ${title}`}>
    <h3 className="flex items-center gap-3 font-semibold"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-sm text-white">{n}</span>
      <span className="flex-1">{title}</span><span className="text-xs font-medium text-slate-600">{signedN}/{lines.length} signed</span></h3>
    <ul className="divide-y divide-slate-100">{tasks.map((t) => isDone(t) || t.info ? <Line key={t.key} t={skipped.has(t.key) ? { ...t, signed: { text: 'Skipped (admin override)' } } : t} /> : (
      <li key={t.key} className="space-y-2 py-2.5">
        <label className={`flex min-h-11 items-center gap-3 ${t.ready ? '' : 'opacity-60'}`}>
          <input type="checkbox" className="h-6 w-6 shrink-0" disabled={!t.ready} checked={!!t.ready && sel.has(t.key)} aria-label={`Done: ${t.label}`}
            onChange={(e) => setSel((s) => { const x = new Set(s); if (e.target.checked) x.add(t.key); else x.delete(t.key); return x; })} />
          <span className="min-w-0 flex-1"><span className="block font-medium">{t.label}</span>{!t.ready && t.why && <span className="block text-xs text-slate-600">{t.why}</span>}</span></label>
        {t.body && <div className="pl-9">{t.body}</div>}
        {t.skip && <div className="pl-9"><AdminSkip m={m} step={t.skip} cycleId={cycleId} onDone={() => setSkipped((s) => new Set(s).add(t.key))} /></div>}
      </li>))}</ul>
    {ready.length > 0 && <button type="button" onClick={() => setSigning(true)} className={`${btn} sticky bottom-3 h-14 w-full bg-emerald-700 text-lg text-white shadow-lg`}>Sign {ready.length} selected · PIN</button>}
    {signing && person && <SignOff title={`Sign ${ready.length} task${ready.length > 1 ? 's' : ''}`} allowOther onCancel={() => setSigning(false)} onSigned={async (who) => {
      const list = ready.flatMap((t) => t.items?.() ?? []).map((x) => ({ ...x, payload: { ...x.payload, signed_by: who.id } }));
      await actMany(list, person.id, `${ready.length} task${ready.length > 1 ? 's' : ''} signed · ${who.name}`);
      ready.forEach((t) => t.after?.()); setSel(new Set()); setSigning(false);
    }} />}
    {children}
  </section>);
}
function Line({ t }: { t: Task }) {
  const s = t.signed;
  return <li className="flex items-start gap-3 py-2 text-sm"><span aria-hidden className={`w-5 shrink-0 font-semibold ${s?.bad ? 'text-red-700' : t.info ? 'text-slate-400' : 'text-emerald-700'}`}>{t.info ? '·' : s?.bad ? '✗' : '✓'}</span>
    <span className="min-w-0 flex-1"><span className="block font-medium text-slate-800">{t.label}</span>
      <span className={`block text-xs ${s?.bad ? 'font-semibold text-red-700' : 'text-slate-600'}`}>{[s?.text, s?.by, s?.at ? hm(s.at) : null].filter(Boolean).join(' · ') || (t.info ? t.why : '')}</span></span></li>;
}

const FIXES = [['change_moly', 'Change moly'], ['change_pieces', 'Change piece(s)'], ['interchange', 'Interchange piece positions']] as const;
const ESC: Record<string, string> = { h2_run: 'Run H₂ (then re-test)', oring: 'Clean / replace the O-ring', plasma_on: 'Ignite plasma', plasma_off: 'Turn off plasma (then re-test)', maintenance_transfer: 'Transfer to maintenance · Vacuum issue / leak' };
const O2_MIN = 11;
/** stable ids per unsigned task (a retry after a dropped signal re-sends the same rows); dropped once signed */
const IDS = new Map<string, string>();
const stableId = (k: string) => { let v = IDS.get(k); if (!v) { v = uuid(); IDS.set(k, v); } return v; };
const stage = (m: Machine, stage: string, extra: Record<string, unknown> = {}): Item => ({ kind: 'cycle.stage', payload: { stage_id: uuid(), machine_id: m.id, stage, result: 'done', ...extra } });

/** Stages 1 + 2 worked out from the steps saved so far (before the cycle: m.prep; after it started: the cycle's own steps) */
function useGrowthTasks(m: Machine, batchId: string | null, st: StageRow[], lt: LeakRow[], live: boolean) {
  const [check, setCheck] = useState<'pass' | 'fail' | null>(null); const [fixes, setFixes] = useState<string[]>([]); const [fixPhotos, setFixPhotos] = useState<PhotoRef[]>([]);
  const [w, putW] = useWatch(m.id, 'pre');
  const id = (k: string) => stableId(`${m.id}:${k}`); const done = (k: string) => { IDS.delete(`${m.id}:${k}`); };
  const [o2, setO2] = useState<(number | null)[]>(() => (typeof window === 'undefined' ? [null, null] : [loadTimer(`o2:${m.id}:1`), loadTimer(`o2:${m.id}:2`)]));
  const now = useNow(live && o2.some((x) => x), 1000);
  const by = (k: string) => st.filter((s) => s.stage === k);
  // ── stage 1
  const s1: Task[] = [{ key: 'cleaning', label: 'Machine cleaning', signed: { text: 'Checklist signed' } }];
  const load = lastOf(by('chamber_load'));
  s1.push(load ? { key: 'load', label: 'Chamber load', signed: signedOf(load) }
    : { key: 'load', label: 'Chamber load', ready: true, skip: 'chamber_load', items: () => [stage(m, 'chamber_load', { stage_id: id('load'), batch_id: batchId })], after: () => done('load') });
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
    s1.push({ key: 'check', label: failed ? 'Re-check condition & particles' : 'Condition & particle check', skip: 'condition_check',
      ready: !!check && (!failed || reworked || reworkReady), why: !check ? 'Choose Pass or Fail' : 'Log the rework first',
      body: <div className="grid grid-cols-2 gap-2">{(['pass', 'fail'] as const).map((r) => <button key={r} type="button" aria-pressed={check === r} onClick={() => setCheck(check === r ? null : r)}
        className={`${btn} ${check === r ? (r === 'pass' ? 'bg-emerald-700 text-white' : 'bg-red-700 text-white') : 'ring-1 ring-inset ring-slate-300'}`}>{r === 'pass' ? 'Pass' : 'Fail'}</button>)}</div>,
      items: () => [{ kind: 'cycle.stage', payload: { stage_id: id('check'), machine_id: m.id, stage: 'condition_check', result: check, batch_id: batchId } }], after: () => { done('check'); setCheck(null); } });
  }
  // ── stage 2: pre-leak after the check passed, escalation by the number of fails, O₂ 2 × 11 min after the pass
  const condAt = condOk ? lastCheck!.at : null;
  const leaks = after(lt.filter((t) => t.phase === 'pre'), condAt).sort((a, b) => a.at.localeCompare(b.at));
  const s2: Task[] = [];
  const fails = leaks.filter((t) => t.result === 'fail'); const pass = leaks.find((t) => t.result === 'pass');
  leaks.forEach((t, i) => { s2.push({ key: t.id, label: `Pre-leak 3-lap test${i ? ` · try ${i + 1}` : ''}`, signed: signedOf(t, leakText(t), t.result === 'fail') });
    if (t.result === 'fail') { const nxt = leaks[i + 1]?.at; const n = leaks.slice(0, i + 1).filter((x) => x.result === 'fail').length;
      after(st, t.at).filter((s) => s.stage in ESC && (!nxt || s.at < nxt)).forEach((s) => s2.push({ key: s.id, label: `Step ${Math.min(n, 3)} · ${ESC[s.stage]}`, signed: signedOf(s) })); } });
  if (!pass) {
    const lastFail = lastOf(fails); const since = after(st, lastFail?.at);
    const esc = !fails.length ? [] : fails.length === 1 ? ['h2_run'] : fails.length === 2 ? ['oring', 'plasma_on', 'plasma_off'] : ['maintenance_transfer'];
    const left = esc.filter((k) => !since.some((s) => s.stage === k));
    left.forEach((k) => s2.push({ key: `esc:${k}`, label: `Step ${Math.min(fails.length, 3)} · ${ESC[k]}`, ready: true,
      items: () => { const it: Item[] = [{ kind: 'cycle.stage', payload: { stage_id: id(`esc:${k}`), machine_id: m.id, stage: k, result: 'done', batch_id: batchId, data: k === 'maintenance_transfer' ? { laps: lastFail?.laps ?? [], fails: fails.length } : {} } }];
        if (k === 'maintenance_transfer') { const note = `Pre-leak failed ×${fails.length} · laps ${(lastFail?.laps ?? []).map((s) => fmtSec(Number(s))).join(' · ')}`;
          it.push({ kind: 'maintenance.start', payload: { maintenance_id: id('mt'), machine_id: m.id, reason_code: 'vacuum', reason: note, down_text: downText('vacuum', note) } }); }
        return it; }, after: () => { done(`esc:${k}`); done('mt'); } }));
    if (!left.length || left.length < esc.length || !esc.length) s2.push({ key: 'leak', label: fails.length ? 'Pre-leak re-test' : 'Pre-leak 3-lap test', skip: 'pre_leak',
      ready: !!w?.result && !left.length, why: left.length ? 'Sign the escalation step first' : 'Run the stopwatch and mark Pass or Fail',
      body: left.length ? undefined : <LeakWatch w={w} put={putW} name="Pre-leak" />, items: () => [leakItem(m, 'pre', w!, null, batchId)], after: () => putW(null) });
  }
  const o2Rows = after(by('o2_treatment'), pass?.at ?? null).sort((a, b) => a.at.localeCompare(b.at));
  for (let r = 1; r <= 2; r++) {
    const row = o2Rows[r - 1]; const t0 = o2[r - 1]; const left = t0 ? O2_MIN * 60 - ((now || t0) - t0) / 1000 : null;
    const prevOk = r === 1 || !!o2Rows[0] || (o2[0] != null && O2_MIN * 60 - ((now || o2[0]) - o2[0]) / 1000 <= 0);
    const setT = (v: number | null) => { saveTimer(`o2:${m.id}:${r}`, v); setO2((x) => x.map((y, i) => (i === r - 1 ? v : y))); };
    s2.push(row ? { key: row.id, label: `O₂ treatment · round ${r} (${O2_MIN} min)`, signed: signedOf(row) }
      : { key: `o2:${r}`, label: `O₂ treatment · round ${r} (${O2_MIN} min)`, skip: r === 2 ? 'o2_treatment' : undefined, ready: !!pass && left != null && left <= 0,
        why: !pass ? 'After the pre-leak PASS' : !t0 ? 'Start the timer' : 'Timer running',
        body: !pass ? undefined : !t0 ? <button type="button" disabled={!prevOk} onClick={() => setT(Date.now())} className={`${btn} bg-slate-900 text-white`}>Start round {r} timer</button>
          : <p className="text-2xl font-semibold tabular-nums" aria-live="polite">{left! > 0 ? fmtSec(left) : `Done · ${O2_MIN} min`}</p>,
        items: () => [{ kind: 'cycle.stage', payload: { stage_id: id(`o2:${r}`), machine_id: m.id, stage: 'o2_treatment', result: 'done', batch_id: batchId, data: { round: r, minutes: O2_MIN } } }],
        after: () => { done(`o2:${r}`); setT(null); } });
  }
  return { s1, s2, s1Done: s1.every((t) => t.signed), s2Ready: !!pass && o2Rows.length >= 2 };
}

/** Before growth: stages 1 + 2 open in turn; `children(locked)` is the Start methane form (start time = the tap) */
export function PreGrowth({ m, batch, children }: { m: Machine; batch: Batch; children: (locked: boolean) => ReactNode }) {
  const [backlog, setBl] = useState(() => typeof window !== 'undefined' && backlogOn(m.id));
  const st = (m.prep?.stages ?? []).filter((s) => !s.batch_id || s.batch_id === batch.id);
  const { s1, s2, s1Done, s2Ready } = useGrowthTasks(m, batch.id, st, m.prep?.leak_tests ?? [], true);
  const [over, setOver] = useState(false);   // admin skipped the rest of stage 1 / 2
  if (backlog) return <><p className="rounded-xl bg-violet-500/10 p-3 text-sm text-violet-900">Admin backlog mode: SOP steps skipped, start time can be set. Logged for the owner.</p>{children(false)}</>;
  const s2Done = s2Ready || over;
  const methane: Task = { key: 'methane', label: 'Start methane recipe', info: !s2Done, why: 'After O₂ treatment · locks the start time' };
  return (<div className="space-y-2" aria-label="Cycle checklist">
    <h2 className="text-lg font-bold">Start cycle {batch.cycles_done + 1} · checklist on {m.code}</h2>
    <Stage m={m} n={1} title="Pre-Growth Prep" tasks={s1} mode={s1Done || over ? 'done' : 'open'} />
    <Stage m={m} n={2} title="Vacuum & Start" tasks={s2Done ? s2 : [...s2, methane]} mode={s1Done || over ? (s2Done ? 'done' : 'open') : 'future'} />
    {(s1Done || over) && s2Done && <section className="space-y-2" aria-label="Start methane recipe"><p className="px-1 text-sm font-semibold">Start methane recipe · locks the start time; deposition hours count from here</p>{children(true)}</section>}
    {!s2Done && <AdminSkip m={m} step="pre_growth" label="Admin override · skip the remaining steps" onDone={() => setOver(true)} />}
    {!s2Done && <AdminSkip m={m} step="backlog" label="Admin backlog mode · enter an old cycle" onDone={() => { setBacklog(m.id, true); setBl(true); }} />}
  </div>);
}

/** After Mark Shut down: stages 1 + 2 as done lines, stage 3 open; `children` (the result form) once the post-cycle steps are signed */
export function PostCooldown({ m, children }: { m: Machine; children: ReactNode }) {
  const c = m.cycle!; const st: StageRow[] = c.stages ?? []; const lt = c.leak_tests ?? [];
  const { s1, s2 } = useGrowthTasks(m, m.batch?.id ?? null, st, lt, false);
  const [w, putW] = useWatch(m.id, 'post'); const [photos, setPhotos] = useState<PhotoRef[]>([]);
  const [over, setOver] = useState(false);
  if (backlogOn(m.id)) return <>{children}</>;
  const id = (k: string) => stableId(`${m.id}:post:${k}`);
  const post = lt.filter((t) => t.phase === 'post'); const postFail = post.length > 0 && !post.some((t) => t.result === 'pass');
  const open = lastOf(st.filter((s) => s.stage === 'chamber_open')); const clean = lastOf(st.filter((s) => s.stage === 'backside_clean'));
  const s3: Task[] = [
    ...post.map((t, i) => ({ key: t.id, label: `Post-leak 3-lap test${i ? ` · try ${i + 1}` : ''}`, signed: signedOf(t, leakText(t), t.result === 'fail') })),
    ...(post.length ? [] : [{ key: 'post', label: 'Post-leak 3-lap test · before opening', skip: 'post_leak', ready: !!w?.result, why: 'Chamber still closed: run the stopwatch, mark Pass or Fail',
      body: <LeakWatch w={w} put={putW} name="Post-leak" />, items: () => [leakItem(m, 'post', w!, c.id, m.batch?.id)], after: () => putW(null) } as Task]),
    open ? { key: 'open', label: 'Open chamber · lot condition photo', signed: signedOf(open) }
      : { key: 'open', label: 'Open chamber · lot condition photo', skip: 'chamber_open', ready: photos.length > 0, why: 'Take the lot condition photo(s)',
        body: <PhotoInput label="Chamber open — lot condition (photos)" kind="chamber_open" value={photos} onChange={setPhotos} required />,
        items: () => [{ kind: 'cycle.stage', payload: { stage_id: id('open'), machine_id: m.id, cycle_id: c.id, stage: 'chamber_open', result: 'done', photos } }], after: () => { IDS.delete(`${m.id}:post:open`); setPhotos([]); } },
    clean ? { key: 'clean', label: 'Back-side carbon cleaning', signed: signedOf(clean) }
      : { key: 'clean', label: 'Back-side carbon cleaning', skip: 'backside_clean', ready: true,
        items: () => [{ kind: 'cycle.stage', payload: { stage_id: id('clean'), machine_id: m.id, cycle_id: c.id, stage: 'backside_clean', result: 'done' } }], after: () => { IDS.delete(`${m.id}:post:clean`); } },
  ];
  const s3Done = (post.length > 0 && !!open && !!clean) || over;
  const tail: Task[] = [{ key: 'result', label: 'Result entry', info: true, why: s3Done ? 'Below' : 'After the steps above' }, { key: 'heat', label: 'PE15 heat treatment', info: true, why: 'After the result · rounds until stress Pass' }];
  return (<div className="space-y-2" aria-label="Cycle checklist">
    {postFail && <p className="rounded-xl bg-red-500/10 p-3 text-sm font-semibold text-red-800" role="alert">⚠ Post-leak FAILED: likely root cause of brown / NVH. It is flagged on the result and in history.</p>}
    <Stage m={m} n={1} title="Pre-Growth Prep" tasks={s1} mode="done" />
    <Stage m={m} n={2} title="Vacuum & Start" tasks={s2} mode="done" />
    <Stage m={m} n={3} title="Post-Cycle" tasks={[...s3, ...tail]} mode="open" cycleId={c.id} />
    {!s3Done && <AdminSkip m={m} step="post_cycle" cycleId={c.id} label="Admin override · skip to the result" onDone={() => setOver(true)} />}
    {s3Done && children}
  </div>);
}
