'use client';
// Cycle SOP (owner 19-12-2026, 0130). Pre-growth: cleaning → chamber load → condition & particle check (fixes until Pass) → pre-leak
// 3-lap stopwatch (escalation H₂ → O-ring + plasma → maintenance) → O₂ treatment 2 × 11 min → Start methane (start_at locked).
// Post-cooldown: post-leak before the chamber is opened → stage condition photo → back-side carbon cleaning → result.
// Every step is saved online (sync_push) as it is done, so any phone continues where the last one stopped.
import { type ReactNode, useEffect, useState } from 'react';
import Num from '@/components/Num';
import PhotoInput from '@/components/PhotoInput';
import { usePinGate } from '@/components/SignOff';
import { Busy } from '@/components/ui';
import { act, type Batch, type LeakRow, type Machine, type StageRow } from '@/lib/floor';
import { downText } from '@/lib/maintenance';
import { uuid } from '@/lib/outbox';
import type { PhotoRef } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { after, backlogOn, fmtSec, has, isPlainAdmin, lapSeconds, LAPS, lastOf, leakTargets, loadTimer, loadWatch, saveTimer, saveWatch, setBacklog, torr, type Watch } from '@/lib/sop';

const box = 'space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5';
const btn = 'press h-12 rounded-xl px-4 font-semibold disabled:opacity-50';
/** the clock for live timers: updated by an interval while `on` (render stays pure) */
const useNow = (on: boolean, ms = 250) => { const [now, setNow] = useState(0);
  useEffect(() => { if (!on) return; const tick = () => setNow(Date.now()); tick(); const t = setInterval(tick, ms); return () => clearInterval(t); }, [on, ms]); return now; };

/** one step of the SOP: number, title, done tick; the open step shows its body */
function Step({ n, title, done, open, sub, children }: { n: number; title: string; done: boolean; open: boolean; sub?: ReactNode; children?: ReactNode }) {
  return (
    <section className={open ? box : 'flex items-center gap-3 rounded-2xl px-4 py-2.5 ring-1 ring-slate-900/5'} aria-label={`Step ${n}: ${title}${done ? ' (done)' : ''}`}>
      <div className="flex items-center gap-3">
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${done ? 'bg-emerald-600 text-white' : open ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'}`}>{done ? '✓' : n}</span>
        <span className="min-w-0 flex-1"><span className={`block font-semibold ${done && !open ? 'text-slate-600' : 'text-slate-900'}`}>{title}</span>{sub && <span className="block text-xs text-slate-600">{sub}</span>}</span>
      </div>
      {open && children}
    </section>);
}

/** admin (not the owner) skips a blocked step: one-line reason + PIN, saved in admin_overrides for the owner to see */
export function AdminSkip({ m, step, cycleId, onDone, label = 'Admin override · skip this step' }: { m: Machine; step: string; cycleId?: string | null; onDone: () => void; label?: string }) {
  const { person, boot } = useSession(); const { gate, pinEl } = usePinGate(); const [open, setOpen] = useState(false); const [why, setWhy] = useState('');
  if (!isPlainAdmin(person, boot)) return null;
  return (<div className="border-t border-slate-100 pt-2">
    {!open ? <button type="button" onClick={() => setOpen(true)} className="text-sm font-semibold text-violet-700">{label}</button>
      : <div className="space-y-2"><input className="h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="Why? (one line, needed)" aria-label="Override reason" value={why} onChange={(e) => setWhy(e.target.value)} />
        <div className="flex gap-2"><button type="button" className={`${btn} ring-1 ring-slate-300`} onClick={() => setOpen(false)}>Cancel</button>
          <button type="button" disabled={!why.trim()} className={`${btn} flex-1 bg-violet-700 text-white`} onClick={() => gate(`Admin override · ${m.code}`, async () => {
            await act('admin.override', { override_id: uuid(), kind: step === 'backlog' ? 'backlog' : 'skip_step', machine_id: m.id, cycle_id: cycleId ?? null, field: step, value: step, reason: why.trim() }, person!.id, undefined, null);
            setOpen(false); setWhy(''); onDone(); })}>Override · sign with PIN</button></div></div>}
    {pinEl}</div>);
}

/** 3-lap leak test: starting Torr → Start → one tap per +0.0010 Torr target; then Pass or Fail (or Fail early). Time survives a locked phone. */
export function LeakTest({ m, phase, cycleId, batchId, onSaved }: { m: Machine; phase: 'pre' | 'post'; cycleId?: string | null; batchId?: string | null; onSaved?: (r: 'pass' | 'fail', laps: number[]) => void }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const [w, setW] = useState<Watch | null>(() => (typeof window === 'undefined' ? null : loadWatch(m.id, phase)));
  const [start, setStart] = useState(''); const [saving, setSaving] = useState(false);
  const running = !!w && w.laps.length < LAPS; const now = useNow(running);
  const put = (x: Watch | null) => { setW(x); saveWatch(m.id, phase, x); };
  const laps = w ? lapSeconds(w) : []; const live = w && running && now ? Math.max(0, now - (w.laps.at(-1) ?? w.startedAt)) / 1000 : null;
  const name = phase === 'pre' ? 'Pre-leak' : 'Post-leak';
  const save = (result: 'pass' | 'fail') => gate(`${name} ${result.toUpperCase()} · ${m.code}`, async () => {
    setSaving(true); try {
      await act('leak.test', { test_id: uuid(), machine_id: m.id, cycle_id: cycleId ?? null, batch_id: batchId ?? null, phase, start_torr: w!.startTorr,
        laps: laps.map((s) => Math.round(s * 10) / 10), result, started_at: new Date(w!.startedAt).toISOString() }, person!.id, undefined, null);
      const l = laps; put(null); onSaved?.(result, l);
    } finally { setSaving(false); }
  });
  if (!person) return null;
  if (!w) return (<div className="space-y-2">
    <Num label="Starting pressure" unit="Torr" value={start} onChange={setStart} placeholder="0.0096" />
    <button type="button" disabled={!(Number(start) > 0)} onClick={() => put({ startTorr: Number(start), startedAt: Date.now(), laps: [] })} className={`${btn} w-full bg-slate-900 text-lg text-white`}>Start {name.toLowerCase()} test</button>
    {pinEl}</div>);
  const total = laps.reduce((a, b) => a + b, 0) + (live ?? 0);
  return (<div className="space-y-2">
    <ol className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200" aria-label={`${name} laps`}>
      {leakTargets(w.startTorr).map(([a, b], i) => <li key={i} className={`flex items-center justify-between px-3 py-2 text-sm ${i === w.laps.length && running ? 'bg-sky-500/10' : ''}`}>
        <span>Lap {i + 1} · <span className="tabular-nums">{torr(a)} → {torr(b)}</span></span>
        <b className="tabular-nums">{i < laps.length ? fmtSec(laps[i]) : i === w.laps.length && live != null ? fmtSec(live) : '—'}</b></li>)}
      <li className="flex items-center justify-between px-3 py-2 text-sm font-semibold"><span>Total</span><span className="tabular-nums">{fmtSec(total)}</span></li>
    </ol>
    {running ? <>
      <button type="button" onClick={() => put({ ...w, laps: [...w.laps, Date.now()] })} className={`${btn} h-16 w-full bg-sky-700 text-lg text-white`}>
        Reached {torr(leakTargets(w.startTorr)[w.laps.length][1])} · lock lap {w.laps.length + 1}</button>
      <button type="button" disabled={saving} onClick={() => save('fail')} className={`${btn} w-full text-red-700 ring-1 ring-inset ring-red-500/30`}>Fail early · vacuum won&apos;t hold</button>
    </> : <div className="grid grid-cols-2 gap-2">
      <button type="button" disabled={saving} onClick={() => save('pass')} className={`${btn} h-14 bg-emerald-700 text-white`}>{saving ? <Busy>Saving…</Busy> : 'PASS'}</button>
      <button type="button" disabled={saving} onClick={() => save('fail')} className={`${btn} h-14 bg-red-700 text-white`}>FAIL</button></div>}
    <button type="button" onClick={() => put(null)} className="h-10 w-full text-sm text-slate-600 underline">Start again</button>
    {pinEl}</div>);
}

/** save one SOP step (online, PIN) */
function useStage(m: Machine) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const save = (title: string, p: Record<string, unknown>, then?: () => void) => gate(`${title} · ${m.code}`, async () => {
    await act('cycle.stage', { stage_id: uuid(), machine_id: m.id, ...p }, person!.id, undefined, null); then?.();
  });
  return { save, pinEl };
}

const FIXES = [['change_moly', 'Change moly'], ['change_pieces', 'Change piece(s)'], ['interchange', 'Interchange piece positions']] as const;
const O2_MIN = 11;

/** Pre-growth SOP for the picked batch; `children` (the Start methane form) shows once every step is done. */
export function PreGrowth({ m, batch, children }: { m: Machine; batch: Batch; children: (locked: boolean) => ReactNode }) {
  const { person } = useSession(); const { save, pinEl } = useStage(m); const mt = usePinGate();
  const [skipped, setSkipped] = useState<Set<string>>(new Set()); const [backlog, setBl] = useState(() => typeof window !== 'undefined' && backlogOn(m.id));
  const [fix, setFix] = useState<string | null>(null); const [fixPhotos, setFixPhotos] = useState<PhotoRef[]>([]);
  const st = (m.prep?.stages ?? []).filter((s) => !s.batch_id || s.batch_id === batch.id); const lt = m.prep?.leak_tests ?? [];
  const o2Key = `o2:${m.id}`; const [o2At, setO2] = useState<number | null>(() => (typeof window === 'undefined' ? null : loadTimer(o2Key))); const now = useNow(!!o2At, 1000);
  if (!person) return null;
  if (backlog) return <>{<p className="rounded-xl bg-violet-500/10 p-3 text-sm text-violet-900">Admin backlog mode: SOP steps skipped, start time can be set. Logged for the owner.</p>}{children(false)}</>;
  const sk = (k: string) => skipped.has(k); const skip = (k: string) => setSkipped((s) => new Set(s).add(k));
  // 1 chamber load
  const loaded = has(st, 'chamber_load') || sk('chamber_load');
  // 2 condition & particle check: the last check passed
  const checks = st.filter((s) => s.stage === 'condition_check'); const lastCheck = lastOf(checks);
  const condOk = lastCheck?.result === 'pass' || sk('condition_check'); const condAt = condOk ? lastCheck?.at ?? null : null;
  const fixesSinceFail = lastCheck?.result === 'fail' ? after(st, lastCheck.at).filter((s) => FIXES.some(([k]) => k === s.stage)) : [];
  // 3 pre-leak after the check passed; escalation by the number of fails
  const leaks = after(lt.filter((t) => t.phase === 'pre'), condAt); const leakOk = leaks.some((t) => t.result === 'pass') || sk('pre_leak');
  const fails = leaks.filter((t) => t.result === 'fail'); const lastFail = lastOf(fails);
  const sinceFail = after(st, lastFail?.at);
  const esc = !leakOk && fails.length ? (fails.length === 1 ? ['h2_run'] : fails.length === 2 ? ['oring', 'plasma_on', 'plasma_off'] : ['maintenance_transfer']) : [];
  const escLeft = esc.filter((k) => !has(sinceFail, k));
  const leakPassAt = leakOk ? lastOf(leaks.filter((t) => t.result === 'pass'))?.at ?? null : null;
  // 4 O₂ treatment 2 × 11 min after the pre-leak pass
  const o2 = after(st.filter((s) => s.stage === 'o2_treatment'), leakPassAt); const o2Ok = o2.length >= 2 || sk('o2_treatment');
  const steps = [true, loaded, condOk, leakOk, o2Ok]; const cur = steps.findIndex((d) => !d);
  const ESC: Record<string, string> = { h2_run: 'Run H₂, then re-test', oring: 'Clean / replace the O-ring', plasma_on: 'Ignite plasma', plasma_off: 'Turn off plasma, then re-test', maintenance_transfer: 'Transfer to maintenance' };
  const lapsText = (t: LeakRow | null) => (t?.laps?.length ? t.laps.map((s) => fmtSec(Number(s))).join(' · ') : 'no lap');
  const o2Left = o2At ? (now ? O2_MIN * 60 - (now - o2At) / 1000 : O2_MIN * 60) : null;
  return (<div className="space-y-2" aria-label="Pre-growth SOP">
    <h2 className="text-lg font-bold">Start cycle {batch.cycles_done + 1} · before growth on {m.code}</h2>
    <Step n={1} title="Machine cleaning" done open={false} sub="Checklist signed" />
    <Step n={2} title="Chamber load" done={loaded} open={cur === 1}>
      <button type="button" onClick={() => save('Chamber loaded', { stage: 'chamber_load', batch_id: batch.id, result: 'done' })} className={`${btn} w-full bg-slate-900 text-white`}>Batch is loaded in the chamber · sign</button>
      <AdminSkip m={m} step="chamber_load" onDone={() => skip('chamber_load')} />
    </Step>
    <Step n={3} title="Condition & particle check" done={condOk} open={cur === 2} sub={lastCheck?.result === 'fail' ? `Failed · ${checks.filter((c) => c.result === 'fail').length}× · fix, then check again` : undefined}>
      {lastCheck?.result === 'fail' && <div className="space-y-2 rounded-xl bg-amber-500/10 p-3">
        <p className="text-sm font-semibold text-amber-900">What was done to fix it?</p>
        <div className="flex flex-wrap gap-2">{FIXES.map(([k, l]) => <button key={k} type="button" aria-pressed={fix === k} onClick={() => setFix(fix === k ? null : k)}
          className={`min-h-11 rounded-full px-3 text-sm font-semibold ring-1 ring-inset ${fix === k ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-800 ring-slate-300'}`}>{has(fixesSinceFail, k) ? '✓ ' : ''}{l}</button>)}</div>
        {fix === 'interchange' && <PhotoInput label="Updated plotting photo" kind="plotting" value={fixPhotos} onChange={setFixPhotos} required />}
        {fix && <button type="button" disabled={fix === 'interchange' && !fixPhotos.length} onClick={() => save(FIXES.find(([k]) => k === fix)![1], { stage: fix, batch_id: batch.id, result: 'done', photos: fix === 'interchange' ? fixPhotos : [] }, () => { setFix(null); setFixPhotos([]); })}
          className={`${btn} w-full bg-amber-700 text-white`}>Save: {FIXES.find(([k]) => k === fix)![1]}</button>}
      </div>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => save('Condition check PASS', { stage: 'condition_check', batch_id: batch.id, result: 'pass' })} className={`${btn} h-14 bg-emerald-700 text-white`}>Pass</button>
        <button type="button" onClick={() => save('Condition check FAIL', { stage: 'condition_check', batch_id: batch.id, result: 'fail' })} className={`${btn} h-14 bg-red-700 text-white`}>Fail</button></div>
      <AdminSkip m={m} step="condition_check" onDone={() => skip('condition_check')} />
    </Step>
    <Step n={4} title="Pre-leak test · 3 laps" done={leakOk} open={cur === 3} sub={fails.length ? `${fails.length} fail${fails.length > 1 ? 's' : ''} · last laps ${lapsText(lastFail)}` : '+0.0010 Torr per lap'}>
      {escLeft.length > 0 ? <div className="space-y-2 rounded-xl bg-red-500/10 p-3" role="alert">
        <p className="text-sm font-semibold text-red-800">Pre-leak failed · step {Math.min(fails.length, 3)} of 3</p>
        {esc.map((k) => <div key={k} className="flex items-center gap-2 text-sm"><span className="w-5">{has(sinceFail, k) ? '✓' : '•'}</span><span className="flex-1">{ESC[k]}</span>
          {k === escLeft[0] && (k === 'maintenance_transfer'
            ? <button type="button" className={`${btn} bg-red-700 text-white`} onClick={() => mt.gate(`Transfer ${m.code} to maintenance`, async () => {
                const note = `Pre-leak failed ×${fails.length} · laps ${lapsText(lastFail)}`;
                await act('cycle.stage', { stage_id: uuid(), machine_id: m.id, batch_id: batch.id, stage: k, result: 'done', data: { laps: lastFail?.laps ?? [], fails: fails.length } }, person.id, undefined, null);
                await act('maintenance.start', { maintenance_id: uuid(), machine_id: m.id, reason_code: 'vacuum', reason: note, down_text: downText('vacuum', note) }, person.id);
              })}>1 tap · Maintenance</button>
            : <button type="button" className={`${btn} bg-slate-900 text-white`} onClick={() => save(ESC[k], { stage: k, batch_id: batch.id, result: 'done' })}>Done</button>)}</div>)}
        {fails.length >= 3 && <p className="text-xs text-red-800">Sends {m.code} to maintenance as &quot;Vacuum issue / leak&quot; with the failed lap times.</p>}
      </div> : <LeakTest m={m} phase="pre" batchId={batch.id} />}
      {fails.length >= 3 && escLeft.length === 0 && <p className="text-xs text-slate-600">Transferred to maintenance. Re-test once it is back.</p>}
      <AdminSkip m={m} step="pre_leak" onDone={() => skip('pre_leak')} />
    </Step>
    <Step n={5} title={`O₂ treatment · 2 × ${O2_MIN} min`} done={o2Ok} open={cur === 4} sub={`${o2.length} of 2 done`}>
      {!o2At ? <button type="button" onClick={() => { const t = Date.now(); saveTimer(o2Key, t); setO2(t); }} className={`${btn} w-full bg-slate-900 text-white`}>Start O₂ round {o2.length + 1}</button>
        : <><p className="text-center text-3xl font-semibold tabular-nums" aria-live="polite">{o2Left! > 0 ? fmtSec(o2Left) : 'Done'}</p>
          <button type="button" disabled={o2Left! > 0} onClick={() => save(`O₂ round ${o2.length + 1}`, { stage: 'o2_treatment', batch_id: batch.id, result: 'done', data: { round: o2.length + 1, minutes: O2_MIN } }, () => { saveTimer(o2Key, null); setO2(null); })}
            className={`${btn} w-full bg-emerald-700 text-white`}>Round {o2.length + 1} done · sign</button></>}
      <AdminSkip m={m} step="o2_treatment" onDone={() => skip('o2_treatment')} />
    </Step>
    <Step n={6} title="Start methane recipe" done={false} open={cur < 0} sub="Locks the start time; deposition hours start here" />
    {cur < 0 && children(true)}
    {cur >= 0 && <AdminSkip m={m} step="backlog" label="Admin backlog mode · enter an old cycle" onDone={() => { setBacklog(m.id, true); setBl(true); }} />}
    {pinEl}{mt.pinEl}
  </div>);
}

/** Post-cooldown SOP: post-leak (chamber still closed) → stage condition photo → back-side carbon cleaning; then `children` (the result). */
export function PostCooldown({ m, children }: { m: Machine; children: ReactNode }) {
  const { person } = useSession(); const { save, pinEl } = useStage(m); const [photos, setPhotos] = useState<PhotoRef[]>([]);
  const [skipped, setSkipped] = useState<Set<string>>(new Set()); const skip = (k: string) => setSkipped((s) => new Set(s).add(k));
  const c = m.cycle!; const st: StageRow[] = c.stages ?? []; const post = (c.leak_tests ?? []).filter((t) => t.phase === 'post');
  if (!person) return null;
  if (backlogOn(m.id)) return <>{children}</>;
  const leakDone = post.length > 0 || skipped.has('post_leak'); const postFail = post.some((t) => t.result === 'fail') && !post.some((t) => t.result === 'pass');
  const opened = has(st, 'chamber_open') || skipped.has('chamber_open'); const cleaned = has(st, 'backside_clean') || skipped.has('backside_clean');
  const cur = [leakDone, opened, cleaned].findIndex((d) => !d);
  return (<div className="space-y-2" aria-label="Post-cooldown SOP">
    {postFail && <p className="rounded-xl bg-red-500/10 p-3 text-sm font-semibold text-red-800" role="alert">⚠ Post-leak FAILED: likely root cause of brown / NVH. It is flagged on the result and in history.</p>}
    <Step n={1} title="Post-leak test · before opening" done={leakDone} open={cur === 0} sub={post.length ? post.map((t) => t.result.toUpperCase()).join(' · ') : 'Chamber still closed'}>
      <LeakTest m={m} phase="post" cycleId={c.id} batchId={m.batch?.id ?? null} />
      <AdminSkip m={m} step="post_leak" cycleId={c.id} onDone={() => skip('post_leak')} />
    </Step>
    <Step n={2} title="Open chamber · stage condition photo" done={opened} open={cur === 1}>
      <PhotoInput label="Stage condition photo" kind="chamber_open" value={photos} onChange={setPhotos} required />
      <button type="button" disabled={!photos.length} onClick={() => save('Chamber opened', { stage: 'chamber_open', cycle_id: c.id, result: 'done', photos }, () => setPhotos([]))} className={`${btn} w-full bg-slate-900 text-white`}>Save photo · sign</button>
      <AdminSkip m={m} step="chamber_open" cycleId={c.id} onDone={() => skip('chamber_open')} />
    </Step>
    <Step n={3} title="Back-side carbon cleaning" done={cleaned} open={cur === 2}>
      <button type="button" onClick={() => save('Back-side carbon cleaned', { stage: 'backside_clean', cycle_id: c.id, result: 'done' })} className={`${btn} w-full bg-slate-900 text-white`}>Back-side carbon cleaned · sign</button>
      <AdminSkip m={m} step="backside_clean" cycleId={c.id} onDone={() => skip('backside_clean')} />
    </Step>
    <Step n={4} title="Enter the result" done={false} open={false} />
    {cur < 0 && children}
    {pinEl}
  </div>);
}
