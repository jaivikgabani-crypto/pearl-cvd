'use client';
import { FinalTick } from '@/components/FinalApproval';
import { finalState } from '@/lib/finalCheck';
import { useDraftState } from '@/lib/drafts';
import DraftBar from '@/components/DraftBar';
import { useEffect, useState } from 'react';
import Num from '@/components/Num';
import { layoutVer, verKey } from '@/lib/layout';
import HeightEntry from './HeightEntry';
import C1SeedHeight, { useC1Seed } from './C1SeedHeight';
import PhotoInput from '@/components/PhotoInput';
import SignOff from '@/components/SignOff';
import { PeCode } from '@/components/PeCode';
import { act, batchHint, batchTitle, depositionHours, type Floor, hhmm, type Machine } from '@/lib/floor';
import { cycleMetrics } from '@/lib/formulas';
import type { PhotoRef } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { fromLocalInput, toLocalInput } from './time';
import { END_RAIL, PostCooldown, Rail, useNow } from './Sop';
import { plcOf, useTelemetry } from '@/lib/telemetry';
import PlcMark from './PlcMark';
import { HoursReceipt, LockedLine, TimeLock, useTimeLock } from './TimeLock';
import { hoursReceipt, LOCK_OLD } from '@/lib/timeLock';
import { backlogOn, fmtSec, isPlainAdmin, leakNumbers, SHORT_H, shutdownChoices, torr, torrU } from '@/lib/sop';
import { describeSaved, FAILED, fromTorrMin, leakFailure, rateU } from '@/lib/leakRules';
import { supabase } from '@/lib/supabase';
import { usePinGate } from '@/components/SignOff';
import { uuid } from '@/lib/outbox';
import { LASER_PLAN, mayPlanLaser } from '@/lib/labels';
import { parseTarget, SEED_REMOVE } from '@/lib/seedHeight';
import SrTarget, { badTarget } from '@/components/SrTarget';
import PauseEdit from './PauseEdit';
import ShutdownEdit from './ShutdownEdit';

const input = 'mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3';

// owner 14-12-2026: End cycle in two steps. 1 Shut down: the operator decides, power and pressure come down, the plasma goes, the
// chamber reaches ambient; the time, reason and a shut-down photo are saved. 2 Result: the chamber is lifted, the lot taken out, each
// piece's height and the result photos are entered. The growth hours end at the shut-down time.
export default function EndCycle({ m, floor, done }: { m: Machine; floor: Floor; done: () => void }) {
  const [choice, setChoice] = useState<'result' | null>(null);
  if (m.cycle && !m.cycle.shutdown_at) return <ShutDown m={m} floor={floor} done={done} />;
  // owner 20-12-2026: shut down before a Result → choose: resume the same cycle (no result) or make the result and close the cycle
  if (m.cycle?.shutdown_at && choice !== 'result' && !backlogOn(m.id)) return <AfterShutdown m={m} done={done} onResult={() => setChoice('result')} />;
  // owner 19-12-2026: after cooldown, post-leak (closed chamber) → stage photo → back-side carbon cleaning, then the result
  if (m.cycle?.shutdown_at) return <PostCooldown m={m}><EndResult m={m} floor={floor} done={done} /></PostCooldown>;
  return <EndResult m={m} floor={floor} done={done} />;
}

/** the 2-way decision after Mark Shut down and before a Result exists (owner 20-12-2026, esp. short runs < 40 h) */
function AfterShutdown({ m, done, onResult }: { m: Machine; done: () => void; onResult: () => void }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate(); const [note, setNote] = useState(''); const [ask, setAsk] = useState(false);
  const c = m.cycle!; const tel = useTelemetry(person?.personId); const plc = plcOf(tel.list, c.id); const dep = plc?.growth_h || (depositionHours(c) ?? 0); const short = shutdownChoices(dep).includes('resume');   // < 40 h only (owner 21-12-2026)
  if (!person) return null;
  return (<div className="space-y-3" aria-label="After shut down">
    <div><p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Shut down · no result yet</p>
      <h2 className="text-lg font-bold">{m.code} · cycle {c.cycle_no} · {fmtH(dep)} active methane</h2>
      {short && <p className="mt-1 rounded-xl bg-amber-400/15 p-3 text-sm font-medium text-amber-900">Short run (under {SHORT_H} h). Choose how this cycle goes on.</p>}</div>
    {c.shutdown_at && <HoursReceipt r={hoursReceipt(c, Date.parse(c.shutdown_at))} title={<PeCode no={m.batch?.batch_no} hint={m.batch ? batchHint(m.batch, m) : undefined} serial={false} />} />}
    <ShutdownEdit m={m} />
    <PauseEdit m={m} />
    {short && <section className="surface space-y-2 rounded-2xl p-4 ring-1 ring-inset ring-emerald-500/30" aria-label="Resume same cycle">
      <h3 className="font-semibold">Resume same cycle (no Result)</h3>
      <p className="text-sm text-slate-700">No result is made. Do the needed prep (re-leak, O₂; also if the chamber was opened / cleaned and the same pieces reloaded without Laser / Polish), then <b>Resume methane</b>.
        The cycle number stays <b>{c.cycle_no}</b> and active methane hours keep adding up; the downtime is not counted.</p>
      {ask ? <div className="space-y-2">
        <input className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" placeholder="Why resume? (optional)" aria-label="Resume note" value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="flex gap-2"><button type="button" onClick={() => setAsk(false)} className="press h-12 rounded-xl px-4 font-semibold ring-1 ring-inset ring-slate-300">Cancel</button>
          <button type="button" className="press h-12 flex-1 rounded-xl bg-emerald-700 px-4 font-semibold text-white" onClick={() => gate(`Resume ${m.code} cycle ${c.cycle_no} (no result)`, async () => {
            await act('cycle.reopen', { cycle_id: c.id, machine_id: m.id, note: note.trim() || null }, person.id); done(); })}>Keep cycle {c.cycle_no} · sign with PIN</button></div></div>
        : <button type="button" onClick={() => setAsk(true)} className="press h-12 w-full rounded-xl bg-emerald-700 font-semibold text-white">Resume same cycle</button>}
    </section>}
    <section className="surface space-y-2 rounded-2xl p-4" aria-label="Make Result and close cycle">
      <h3 className="font-semibold">Make Result &amp; close cycle</h3>
      <p className="text-sm text-slate-700">These {fmtH(dep)} count in cycle {c.cycle_no}&apos;s Result and the cycle closes. When the batch is loaded next it starts a <b>new cycle number</b> ({c.cycle_no + 1}).</p>
      <button type="button" onClick={onResult} className="press h-12 w-full rounded-xl btn-liquid font-semibold">Make Result &amp; close cycle →</button>
    </section>
    {pinEl}
  </div>);
}

/** the 4 most used reasons (uses from the server), for 1-tap chips */
const topReasons = (floor: Floor) => [...floor.reasons].filter((r) => r.uses > 0).sort((a, b) => b.uses - a.uses).slice(0, 4);

function ReasonSelect({ floor, value, onChange, placeholder = 'Choose the reason…' }: { floor: Floor; value: string; onChange: (v: string) => void; placeholder?: string }) {
  // dropdown: most-used reasons first, then all A–Z
  const all = [...floor.reasons].sort((a, b) => a.name.localeCompare(b.name));
  const top = [...floor.reasons].filter((r) => r.uses > 0).sort((a, b) => b.uses - a.uses).slice(0, 6);
  return <select className={input} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Reason">
    <option value="">{placeholder}</option>
    {top.length > 0 && <optgroup label="Most used">{top.map((r) => <option key={`t${r.id}`} value={r.id}>{r.name}</option>)}</optgroup>}
    <optgroup label="All reasons">{all.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</optgroup>
  </select>;
}

// owner 19-12-2026: shut down is ONE tap when the ~11–12 min shutdown recipe ends (no separate start step). The tap is the shut-down
// time: it locks deposition_end_at (shutdown_at), freezes the deposition hours and moves the machine to "Shut down · result due".
// Reason and note are compulsory (19-12-2026); the shutdown photo too (owner 21-12-2026, was optional); an admin in backlog mode may set an older time (logged).
function ShutDown({ m, floor, done }: { m: Machine; floor: Floor; done: () => void }) {
  const DK = `shutdown:${m.cycle?.id ?? m.id}`;   // form draft on this phone (owner 16-12-2026)
  const { person, boot } = useSession(); const admin = isPlainAdmin(person, boot);
  // owner 20-12-2026: operators and shift incharges are locked to the live time; an Admin (not the owner) may set a past time, tagged "Back-dated by Admin"
  const [past, setPast] = useState(false); const backlog = (typeof window !== 'undefined' && backlogOn(m.id)) || (admin && past);
  const [reasonId, setReasonId] = useDraftState(DK, 'reasonId', ''); const [at, setAt] = useDraftState(DK, 'at', toLocalInput(new Date())); const [note, setNote] = useDraftState(DK, 'note', '');
  const [photos, setPhotos] = useDraftState<PhotoRef[]>(DK, 'photos', []);
  const [signing, setSigning] = useState(false); const [err, setErr] = useState<string | null>(null);
  // owner 19-12-2026: reason + remark are compulsory; the operator confirms the live time before the PIN (the ticked time is the shut-down time)
  const lock = useTimeLock(); const lockedAt = lock.at; const now = useNow(!lockedAt, 1000);
  if (!person || !m.cycle) return <p>No running cycle.</p>;
  const shown = (backlog ? fromLocalInput(at).getTime() : lockedAt) || now;   // 0 only before the first tick of the clock
  const receipt = shown ? hoursReceipt(m.cycle, shown) : null;
  const missing = [!reasonId && 'why it was shut down', !note.trim() && 'the remark', !photos.length && 'the photo inside the chamber', !backlog && !lockedAt && (lock.old ? 'tick the time box again (the locked time was older than 9 min)' : 'tick the time box')].filter((x): x is string => !!x);
  const go = () => {
    setErr(null);
    if (!reasonId) return setErr('Select why it was shut down.');
    if (!note.trim()) return setErr('Write what was seen at shut down.');
    if (!photos.length) return setErr('Take the shutdown photo (inside the chamber, recipe ended).');
    if (backlog && fromLocalInput(at).getTime() <= new Date(m.cycle!.start_at).getTime()) return setErr('Shut-down time must be after the methane start.');
    if (backlog && fromLocalInput(at).getTime() > Date.now()) return setErr('Shut-down time cannot be in the future.');
    if (!backlog && !lockedAt) return setErr(lock.old ? LOCK_OLD : 'Tick the time box first: the recipe has ended and methane is OFF.');
    if (!backlog && !lock.take()) return setErr(LOCK_OLD);
    setSigning(true);
  };
  return (
    <div className="space-y-4">
      <DraftBar draft={DK} />
      {/* owner 22-12-2026: the End cycle rail (Shut down · Chamber open · Back-side clean · Result), here at step 1 */}
      <Rail label="End cycle steps" labels={END_RAIL} done={[false, false, false, false]} cur={1} view={1} />
      <div><p className="text-xs font-semibold uppercase tracking-wide text-slate-600">End cycle · step 1 of 4</p>
        <h2 className="text-lg font-bold">Shut down {m.code} · cycle {m.cycle.cycle_no}</h2>
        <p className="text-sm text-slate-600">Mark it when the shutdown recipe (~11–12 min) has ended. Running hours stop at the time you lock.</p></div>
      {receipt && <HoursReceipt r={receipt} live={!backlog && !lockedAt} title={<PeCode no={m.batch?.batch_no} hint={m.batch ? batchHint(m.batch, m) : undefined} serial={false} />} />}
      {admin && <label className="flex min-h-11 items-center gap-3 rounded-2xl bg-violet-500/10 px-4 py-2 text-sm font-medium text-violet-900">
        <input type="checkbox" className="h-6 w-6 shrink-0" checked={past} onChange={(e) => { setPast(e.target.checked); if (e.target.checked) setAt(toLocalInput(new Date())); }} />Set past shutdown time (Admin)</label>}
      {backlog && <label className="block rounded-2xl bg-violet-500/10 p-4 text-sm font-medium">Shut-down time ({past ? 'Admin · between methane start and now' : 'admin backlog'})
        <input type="datetime-local" className={input} value={at} min={toLocalInput(new Date(m.cycle.start_at))} max={toLocalInput(new Date())} onChange={(e) => setAt(e.target.value)} aria-label="Past shut-down time" />
        {past && <span className="mt-1 block text-xs font-normal">Active methane hours are counted to this time. Shown as “Back-dated by Admin” in the Run Feed and the override log.</span>}</label>}
      <div className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        {/* 1-tap chips for the 4 most used reasons (owner 21-12-2026); the list below has every reason */}
        {(() => { const top = topReasons(floor); return top.length > 0 && <div className="flex flex-wrap gap-2" role="group" aria-label="Common shut-down reasons">
          {top.map((r) => <button key={r.id} type="button" aria-pressed={reasonId === r.id} onClick={() => setReasonId(reasonId === r.id ? '' : r.id)}
            className={`min-h-11 rounded-full px-3.5 text-sm font-semibold ring-1 ring-inset ${reasonId === r.id ? 'ui-picked' : 'bg-white text-slate-800 ring-slate-300'}`}>{reasonId === r.id ? '✓ ' : ''}{r.name}</button>)}
        </div>; })()}
        <label className="block text-sm font-medium">Why shut down? <span className="text-red-700">*</span><ReasonSelect floor={floor} value={reasonId} onChange={setReasonId} placeholder="Select reason…" /></label>
        <label className="block text-sm font-medium">What was seen at shut down <span className="text-red-700">*</span>
          <textarea className="mt-1 min-h-20 w-full rounded-xl border border-slate-300 p-3" placeholder="Remark (needed)" aria-label="Shut-down note" required value={note} onChange={(e) => setNote(e.target.value)} /></label>
        {/* stage 1 photos (owner 20-12-2026): inside the chamber at shut down, as many as needed */}
        <PhotoInput label="Shutdown — inside chamber (photos, needed)" kind="shutdown" value={photos} onChange={setPhotos} required />
      </div>
      {!backlog && <TimeLock lock={lock} name="Shut-down time" tick="Shutdown recipe (~11–12 min) has completed and methane gas is OFF — lock shutdown at this time" />}
      {/* the button always answers (audit 25-12-2026: a grey button said nothing, also after the 9 min of the time lock were over) */}
      {missing.length > 0 && <p className="rounded-2xl bg-amber-400/15 px-4 py-3 text-sm font-medium text-amber-900" role="status" aria-label="Still needed">Still needed: {missing.join(' · ')}</p>}
      {err && <p className="text-sm font-medium text-red-700" role="alert">{err}</p>}
      <button onClick={go} className="h-16 w-full rounded-2xl bg-red-700 text-lg font-semibold text-white">Mark Shut down · sign with PIN</button>
      {signing && receipt && <SignOff title={`Shut down ${m.code} C${m.cycle.cycle_no}`} allowOther onCancel={() => setSigning(false)}
        detail={shown ? <LockedLine name={backlog ? 'Shut-down time (typed)' : 'Locked shut-down time'} at={shown} hours={receipt.total} /> : undefined} onSigned={async (who) => {
        const at0 = backlog ? null : lock.take(); if (!backlog && !at0) throw new Error(LOCK_OLD);
        const t = at0 ? new Date(at0) : fromLocalInput(at);
        await act('cycle.shutdown', { cycle_id: m.cycle!.id, machine_id: m.id, shutdown_at: t.toISOString(), reason_id: reasonId, note: note.trim(), photos, signed_by: who.id }, person.id, new Date(), undefined, { draft: DK });
        // the audit line behind the "Back-dated by Admin" tag (admin_overrides, immutable)
        if (admin && past) await act('admin.override', { override_id: uuid(), kind: 'backlog', machine_id: m.id, cycle_id: m.cycle!.id, field: 'shutdown_backdated', value: t.toISOString(),
          reason: `Back-dated shut-down time: ${note.trim()}` }, person.id, undefined, null);
        done();
      }} />}
    </div>);
}
const fmtH = (h: number) => (h > 0 ? hhmm(h) : '—');   // H:MM (owner 21-12-2026)

// result photos in slots (owner 23-12-2026): the growth side is the cover of the batch, the sheet never is. A photo of a draft from before
// the slots has the kind 'result': it stands in the growth side slot and is saved as such.
const RESULT_SLOTS = [['result_growth', 'Growth side', 'cover photo'], ['result_seed', 'Seed side', 'recommended'], ['result_sheet', 'Sheet', 'recommended']] as const;
type ResultSlot = (typeof RESULT_SLOTS)[number][0];
const inSlot = (ps: PhotoRef[], k: ResultSlot) => ps.filter((p) => p.kind === k || (k === 'result_growth' && p.kind === 'result'));
function ResultPhotos({ of, value, onChange }: { of: 'chocolate' | 'pieces'; value: PhotoRef[]; onChange: (f: (all: PhotoRef[]) => PhotoRef[]) => void }) {
  return <div className="col-span-2 space-y-3" role="group" aria-label="Result photos">
    {RESULT_SLOTS.map(([k, name, hint]) => <PhotoInput key={k} label={`${name} · ${k === 'result_sheet' ? 'handwritten' : of} (${hint})`} kind={k} value={inSlot(value, k)} required={k === 'result_growth'}
      onChange={(v) => onChange((all) => [...all.filter((p) => !inSlot([p], k).length), ...v])} />)}</div>;
}

function EndResult({ m, floor, done }: { m: Machine; floor: Floor; done: () => void }) {
  const [ver] = useState(() => layoutVer(m.batch));   // the piece numbers this form was opened with (0153)
  const DK = verKey(`endcycle:${m.cycle?.id ?? m.id}`, { layout_version: ver });   // form draft on this phone (owner 16-12-2026)
  const { person, boot } = useSession(); const admin = isPlainAdmin(person, boot);
  const tel = useTelemetry(person?.personId); const plc = plcOf(tel.list, m.cycle?.id);
  const cells = m.batch?.cells ?? [];
  const [recRate, setRecRate] = useState<number | null>(null); const [editLeak, setEditLeak] = useState(false);
  const [reasonId, setReasonId] = useDraftState(DK, 'reasonId', m.cycle?.shutdown_reason_id ?? '');
  const [end, setEnd] = useDraftState(DK, 'end', toLocalInput(m.cycle?.shutdown_at ? new Date(m.cycle.shutdown_at) : new Date())); const [remark, setRemark] = useDraftState(DK, 'remark', ''); const [leak, setLeak] = useDraftState(DK, 'leakM', '');   // typed in mTorr/min, saved in Torr/min
  const [finals, setFinals] = useDraftState<Record<string, string>>(DK, 'finals', {});
  const [ch, setCh] = useDraftState(DK, 'ch', { weight: '', length: '', width: '' });
  const [color, setColor] = useDraftState(DK, 'color', floor.colors.find((c) => c.code === 'WHITE')?.id ?? '');
  const [stress, setStress] = useDraftState(DK, 'stress', floor.stress.find((s) => s.code === 'T2')?.id ?? '');
  // how it came out (owner 04-12-2026): long cycle → pieces joined into one chocolate; short cycle → separate pieces, each keeps its number
  const [result, setResult] = useDraftState<'chocolate' | 'pieces' | null>(DK, 'result', null); const [piecesW, setPiecesW] = useDraftState(DK, 'piecesW', '');
  const [isFinal, setIsFinal] = useDraftState(DK, 'isFinal', false); const [finalNow, setFinalNow] = useState(false); const [finalBy, setFinalBy] = useState<string | null>(null);   // Final needs an Admin (22-12-2026)
  const [photos, setPhotos] = useDraftState<PhotoRef[]>(DK, 'photos', []);
  // planned laser processes + remark (owner 21-12-2026, optional; operator / shift incharge / admin): printed on the packet label, pre-ticked at Laser → Issue
  const [lplan, setLplan] = useDraftState<string[]>(DK, 'lplan', []); const [lrem, setLrem] = useDraftState(DK, 'lrem', ''); const [lsr, setLsr] = useDraftState(DK, 'lsr', '');   // target seed height of Seed Remove
  const planner = mayPlanLaser(person?.role, !!boot?.people.find((p) => p.id === person?.personId)?.owner);
  const [signing, setSigning] = useState(false); const [err, setErr] = useState<string | null>(null);
  const c1 = useC1Seed(m);
  if (!person || !m.cycle || !m.batch) return <p>No running cycle.</p>;
  const startH = (n: number) => Number(m.cycle!.start_heights?.[String(n)] ?? cells.find((c) => c.cell_no === n)?.start_height ?? 0);
  const endDate = fromLocalInput(end);

  // live metrics with the same formulas the server uses
  // µm/h and ct/h on the frozen deposition hours (active methane segments), not wall-clock start → end (owner 19-12-2026)
  const depH = plc?.growth_h || (m.cycle.shutdown_at ? depositionHours(m.cycle) : null);
  const metrics = cycleMetrics({ startAt: depH != null ? new Date(endDate.getTime() - depH * 3_600_000) : new Date(m.cycle.start_at), endAt: endDate,
    cells: cells.map((c) => ({ start: startH(c.cell_no), final: finals[String(c.cell_no)] ? Number(finals[String(c.cell_no)]) : null })),
    inputWidths: cells.map((c) => Number(c.start_width ?? 0)), weightEntering: Number(m.cycle.weight_entering ?? 0), outputChocolateWeight: Number((result === 'pieces' ? piecesW : ch.weight) || 0) });
  const filled = cells.filter((c) => finals[String(c.cell_no)]).length;
  // chocolate height = average of all the cell heights entered above (owner 05-12-2026), not typed separately
  const hs = cells.map((c) => Number(finals[String(c.cell_no)])).filter((v) => v > 0);
  const avgH = hs.length ? Math.round((hs.reduce((a, v) => a + v, 0) / hs.length) * 100) / 100 : null;

  const go = () => {
    setErr(null);
    if (!reasonId) return setErr('Choose the end reason.');
    if (endDate.getTime() <= new Date(m.cycle!.start_at).getTime()) return setErr('End time must be after the start.');
    if (endDate.getTime() > Date.now() + 5 * 60_000) return setErr('End time is in the future.');
    if (!result) return setErr('Choose how it came out: chocolate or separate pieces.');
    if (result === 'chocolate' && !ch.weight) return setErr('Enter the chocolate weight.');
    // growth rate = (final − start) ÷ hours: every piece's final height is needed, for a chocolate too (owner 11-12-2026)
    if (filled < cells.length) return setErr(`Enter the final height of every ${result === 'pieces' ? 'piece' : 'cell'} (${filled} of ${cells.length} done).`);
    // weight grown = weight out − weight in: separate pieces are weighed together (owner 11-12-2026: required, was "if weighed")
    if (result === 'pieces' && !(Number(piecesW) > 0)) return setErr('Weigh all the pieces together and enter the total weight.');
    if (!inSlot(photos, 'result_growth').length) return setErr(`Take the growth side photo first (${result === 'pieces' ? 'the pieces' : 'the chocolate'}).`);
    const bad = badTarget(lplan.includes(SEED_REMOVE), lsr); if (bad) return setErr(bad);
    setFinalBy(null); setSigning(true);
  };
  return (
    <div className="space-y-4">
      <DraftBar draft={DK} />
      <div>{m.cycle.shutdown_at && <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">End cycle · step 2 of 2</p>}
        <h2 className="text-lg font-bold">{m.cycle.shutdown_at ? 'Result' : 'End cycle'} {m.cycle.cycle_no} · {batchTitle(m.batch, 'new batch')}</h2></div>
      {m.cycle.shutdown_at ? <section className="space-y-1 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">
        <p><b>Shut down</b> {new Date(m.cycle.shutdown_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
          {' · '}{floor.reasons.find((r) => r.id === m.cycle!.shutdown_reason_id)?.name ?? m.cycle.shutdown_reason ?? 'reason not loaded'}</p>
        {m.cycle.shutdown_note && <p>“{m.cycle.shutdown_note}”</p>}
        {depH != null && <p>Deposition hours <b>{hhmm(depH)}</b>{plc?.growth_h ? <PlcMark /> : null} (frozen at shut down)</p>}
        <ShutdownEdit m={m} />
        <PauseEdit m={m} />
        {leakFailure(m.cycle.leak_tests, 'pre') && <p className="font-semibold text-red-800">⚠ {FAILED} · Pre-leak</p>}
        {leakFailure(m.cycle.leak_tests, 'post') && <p className="font-semibold text-red-800">⚠ {FAILED} · Post-leak · check for brown / NVH</p>}
        <PostLeakCard m={m} onRate={setRecRate} />
        {!m.cycle.shutdown_reason_id && <label className="block text-sm font-medium text-slate-900">End reason<ReasonSelect floor={floor} value={reasonId} onChange={setReasonId} /></label>}
        <p className="text-xs">The chamber is open and the lot is out: enter each piece&apos;s height and the result photos.</p></section>
      : <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <label className="block text-sm font-medium">End reason<ReasonSelect floor={floor} value={reasonId} onChange={setReasonId} /></label>
        <label className="block text-sm font-medium">End time<input type="datetime-local" className={input} value={end} onChange={(e) => setEnd(e.target.value)} /></label>
      </section>}

      <section className="rounded-2xl bg-white p-4 shadow-sm" aria-label="Result">
        <div className="mb-2 text-sm font-medium">How did it come out?</div>
        <div className="grid grid-cols-2 gap-2">
          {([['chocolate', 'Chocolate', 'Pieces joined (long cycle)'], ['pieces', 'Separate pieces', 'Not joined (short cycle)']] as const).map(([v, t, sub]) => (
            <button key={v} type="button" onClick={() => setResult(v)} aria-pressed={result === v}
              className={`min-h-16 rounded-xl border px-3 py-2 text-left ${result === v ? 'ui-picked' : 'border-slate-300 bg-white'}`}>
              <span className="block font-semibold">{t}</span><span className={`block text-xs ${result === v ? 'text-slate-300' : 'text-slate-500'}`}>{sub}</span></button>))}
        </div>
      </section>

      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <C1SeedHeight h={c1} />
        <HeightEntry cells={cells} plot={m.batch} start={startH} values={finals} label={result === 'pieces' ? 'piece' : 'cell'} outliers
          onChange={(n, v) => setFinals((f) => ({ ...f, [String(n)]: v }))} />
      </section>

      {result === 'pieces' && (
        <section className="grid grid-cols-2 gap-3 rounded-2xl bg-white p-4 shadow-sm">
          <div className="col-span-2 text-sm font-medium">Separate pieces · each seed becomes a new block (B…)</div>
          <Num label="Total weight of all pieces" unit="ct" value={piecesW} onChange={setPiecesW} />
          <FinalTick on={isFinal} set={setIsFinal} label="Final cycle (pieces are finished: final details, then issue to owner)" avg={avgH} cycleNo={m.cycle.cycle_no} admin={admin} now={finalNow} setNow={setFinalNow} />
          <ResultPhotos of="pieces" value={photos} onChange={setPhotos} />
          <div className="col-span-2"><PostLeakRate rec={recRate} admin={admin} edit={editLeak} setEdit={setEditLeak} value={leak} onChange={setLeak} /></div>
        </section>)}
      {result === 'chocolate' && (
      <section className="grid grid-cols-2 gap-3 rounded-2xl bg-white p-4 shadow-sm">
        <div className="col-span-2 text-sm font-medium">Chocolate</div>
        <Num label="Weight" unit="ct" value={ch.weight} onChange={(v) => setCh((s) => ({ ...s, weight: v }))} />
        <div className="block text-sm font-medium" aria-label="Chocolate height">Height
          <div className="mt-1 flex h-12 items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3">
            <b className="text-lg tabular-nums">{avgH != null ? avgH.toFixed(2) : '—'}</b><span className="text-slate-500">mm</span></div>
          <span className="mt-0.5 block text-xs font-normal text-slate-500">{hs.length ? `average of ${hs.length} of ${cells.length} cells` : 'average of the cell heights'}</span></div>
        <Num label="Length" unit="mm" value={ch.length} onChange={(v) => setCh((s) => ({ ...s, length: v }))} />
        <Num label="Width" unit="mm" value={ch.width} onChange={(v) => setCh((s) => ({ ...s, width: v }))} />
        <label className="block text-sm font-medium">Color<select className={input} value={color} onChange={(e) => setColor(e.target.value)}>{floor.colors.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</select></label>
        <label className="block text-sm font-medium">Stress<select className={input} value={stress} onChange={(e) => setStress(e.target.value)}>{floor.stress.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</select></label>
        <FinalTick on={isFinal} set={setIsFinal} label="Final chocolate (batch finished: laser separates it, then issue to owner)" avg={avgH} cycleNo={m.cycle.cycle_no} admin={admin} now={finalNow} setNow={setFinalNow} />
        <ResultPhotos of="chocolate" value={photos} onChange={setPhotos} />
        <div className="col-span-2"><PostLeakRate rec={recRate} admin={admin} edit={editLeak} setEdit={setEditLeak} value={leak} onChange={setLeak} /></div>
        <label className="col-span-2 block text-sm font-medium">Remark<input className={input} value={remark} onChange={(e) => setRemark(e.target.value)} /></label>
      </section>)}

      <section className="surface grid grid-cols-3 gap-2 p-4" aria-label="Live results">
        {/* height results wait for at least one final height: with none they came out negative */}
        {[[plc?.growth_h ? 'Run hrs · PLC' : 'Run hrs', hhmm(metrics.runHours)], ['Net height', filled ? `${metrics.netHeight} mm` : '—'], ['Growth', filled ? `${metrics.avgGrowthRate} µm/h` : '—'],
          ['MKB', filled ? `${metrics.mkbPct} %` : '—'], ['Max/Min', filled ? `${metrics.maxGrowthRate}/${metrics.minGrowthRate}` : '—'],
          ['Net weight', (result === 'pieces' ? piecesW : ch.weight) ? `${metrics.netWeight} ct` : '—']].map(([k, v]) => (
          <div key={String(k)}><div className="text-[11px] text-slate-600">{k}</div><div className="text-lg font-bold">{v}</div></div>))}
      </section>
      {planner && <section className="space-y-2 rounded-2xl bg-white p-4 shadow-sm" aria-label="Laser plan">
        <div className="text-sm font-medium">Laser plan <span className="font-normal text-slate-500">(optional · can be changed until the laser issue)</span></div>
        <div className="grid grid-cols-2 gap-2">{LASER_PLAN.map((k) => <label key={k} className="flex min-h-11 items-center gap-2 rounded-xl px-2 ring-1 ring-inset ring-slate-200">
          <input type="checkbox" className="h-5 w-5 shrink-0" checked={lplan.includes(k)} onChange={(e) => setLplan((x) => (e.target.checked ? [...x, k] : x.filter((y) => y !== k)))} />
          <span className="text-sm font-medium">{k}</span></label>)}</div>
        {lplan.includes(SEED_REMOVE) && <><C1SeedHeight h={c1} /><SrTarget value={lsr} onChange={setLsr} /></>}
        <input className={input} placeholder="Remarks for the laser (optional)" aria-label="Laser remarks" value={lrem} onChange={(e) => setLrem(e.target.value)} />
      </section>}
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={go} className="h-14 w-full rounded-2xl bg-red-700 text-lg font-semibold text-white">{m.cycle.shutdown_at ? 'Save result' : 'End cycle'} · sign with PIN</button>
      {signing && isFinal && finalNow && !admin && !finalBy && <SignOff key="final" title={`Approve Final · ${m.code} C${m.cycle.cycle_no} (Admin)`} allowOther allowedRoles={['admin']} onCancel={() => setSigning(false)} onSigned={async (who) => setFinalBy(who.id)} />}
      {signing && !(isFinal && finalNow && !admin && !finalBy) && <SignOff key="end" title={`End ${m.code} C${m.cycle.cycle_no}`} allowOther onCancel={() => setSigning(false)} onSigned={async (who) => {
        // the Admin behind the Final: the one who just entered their PIN for it, or the signer when they are an Admin; else it is a request
        const adminBy = !isFinal ? null : finalBy ?? (boot?.people.some((p) => p.id === who.id && p.role === 'admin' && !p.owner) ? who.id : null); const locked = finalState(isFinal, !!adminBy) === 'final';
        const cid = m.cycle!.id; const slip = { label: result === 'pieces' ? 'Print packet label' : 'Print chocolate label', href: `/labels/packet?cycle=${cid}` };
        // grow it again here (owner 21-12-2026): the machine opens its cleaning / pre-growth SOP with this batch already picked
        const again = isFinal ? [] : [{ label: result === 'pieces' ? `Continue batch on ${m.code}` : `Start same chocolate on ${m.code}`, href: `/machine?code=${encodeURIComponent(m.code)}&pick=${m.batch!.id}` }];
        await act('cycle.end', { cycle_id: m.cycle!.id, layout_version: ver, machine_id: m.id, end_at: endDate.toISOString(), reason_id: reasonId, remark: remark.trim() || null, post_leak_rate: leak ? Math.round(Number(leak) * 1000) / 1e6 : recRate,
          heights: cells.filter((c) => finals[String(c.cell_no)]).map((c) => ({ cell_no: c.cell_no, final: Number(finals[String(c.cell_no)]) })),
          result: result ?? 'chocolate', pieces_weight: result === 'pieces' && piecesW ? Number(piecesW) : null,
          chocolate: result === 'pieces' ? null : { weight: Number(ch.weight), length: ch.length ? Number(ch.length) : null, width: ch.width ? Number(ch.width) : null, height: avgH, color_id: color || null, stress_id: stress || null },
          is_final: isFinal, final_approved_by: adminBy, photos: photos.map((p) => (p.kind === 'result' ? { ...p, kind: 'result_growth' } : p)), free_machine: true, signed_by: who.id }, person.id, new Date(),   // machine is freed; the batch waits for its next cycle on any machine
          // guided hand-off (owner 06-12-2026): a chocolate goes to the laser next; separate pieces wait on the batch page
          result !== 'pieces'
            ? { ask: 'Next: PE15 heat treatment + stressmeter, then the vault', next: [{ label: 'Heat treatment', href: `/heat?cycle=${m.cycle!.id}` }, slip, { label: 'Direct to laser (urgent)', href: m.batch!.batch_no ? `/laser?batch=${encodeURIComponent(m.batch!.batch_no)}&end=${encodeURIComponent(endDate.toISOString())}` : '/laser' }, ...again] }
            : { ask: locked ? 'Fill the final details now?' : 'What next for this batch?', next: [{ label: locked ? 'Final details' : 'Open the batch', href: locked ? '/final' : `/batch?id=${m.batch!.id}` }, slip, ...again] }, { draft: DK });
        // the laser plan goes in its own save: the result is already safe if it is refused
        if (planner && (lplan.length || lrem.trim())) {
          try { await act('cycle.laser_plan', { cycle_id: cid, processes: lplan, remark: lrem.trim() || null, ...(lplan.includes(SEED_REMOVE) ? { sr_target_um: parseTarget(lsr) } : {}), signed_by: who.id }, person.id, undefined, null); }
          catch { /* shown by the red card; it can be set again on the packet label page */ }
        }
        done();
      }} />}
    </div>
  );
}


type FullLeak = { id: string; result: 'pass' | 'fail'; start_torr: number; end_torr: number | null; laps: number[] | null; total_s: number | null; at: string; by: string | null; note: string | null };
/** the post-leak tests already signed for this cycle, shown in the Result (owner 20-12-2026): no second entry; the snapshot row is
 *  completed from leak_history (end Torr, seconds) so a Timed Δ test shows its Δ and Torr/min too. `onRate` gets the latest rate. */
function PostLeakCard({ m, onRate }: { m: Machine; onRate: (rate: number | null) => void }) {
  const base = (m.cycle?.leak_tests ?? []).filter((t) => t.phase === 'post');
  const [full, setFull] = useState<Record<string, FullLeak>>({});
  const ids = base.map((t) => t.id).join(',');
  useEffect(() => {
    if (!ids) return;
    void supabase().rpc('leak_history', { p_machine: m.id, p_limit: 40 }).then(({ data }) =>
      setFull(Object.fromEntries(((data ?? []) as FullLeak[]).filter((r) => ids.includes(r.id)).map((r) => [r.id, r]))));
  }, [ids, m.id]);
  const rows = base.map((t) => ({ ...t, ...(full[t.id] ?? {}) })) as (FullLeak & { phase: string })[];
  const last = rows.at(-1); const lastRate = last ? leakNumbers(last).rate : null;
  useEffect(() => { onRate(lastRate); }, [lastRate]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!rows.length) return null;
  return (<div className="space-y-1 rounded-xl bg-white/60 p-3 text-sm text-slate-800 ring-1 ring-inset ring-slate-900/5" aria-label="Post-leak test values">
    <p className="font-semibold">Post-leak test{rows.length > 1 ? 's' : ''} (recorded)</p>
    {rows.map((t) => { const n = leakNumbers(t);
      return <p key={t.id} className="tabular-nums"><span className={`mr-1 rounded-md px-1.5 py-0.5 text-xs font-semibold ${t.result === 'pass' ? 'bg-emerald-500/10 text-emerald-800' : 'bg-red-500/10 text-red-700'}`}>{t.result === 'pass' ? 'PASS' : FAILED}</span>
        {torrU(t.start_torr)}{n.delta != null ? ` → ${torrU(Number(t.start_torr) + n.delta)} · Δ +${torr(n.delta)} Torr` : ''}
        {n.laps.length ? ` · laps (+0.0010 Torr each) ${n.laps.map(fmtSec).join(' · ')}` : n.secs ? ` · ${Math.round(n.secs / 6) / 10} min` : ''}
        {n.rate != null ? <b> · {rateU(describeSaved(t).rate)}</b> : ''}{describeSaved(t).reason ? ` · ${describeSaved(t).reason}` : ''}</p>; })}
  </div>);
}

/** post leak rate in the Result (owner 20-12-2026): taken from the signed post-leak test; only an Admin may change it.
 *  With no recorded test (skipped / old cycle) it can be typed in. */
function PostLeakRate({ rec, admin, edit, setEdit, value, onChange }: { rec: number | null; admin: boolean; edit: boolean; setEdit: (v: boolean) => void; value: string; onChange: (v: string) => void }) {
  const recM = rec == null ? '' : (Math.round(rec * 1e5) / 100).toFixed(2);
  if (rec == null || edit) return (<div className="space-y-1"><Num label="Post leak rate" unit="mTorr/min" value={value} onChange={onChange} placeholder={recM || '0.20'} />
    {rec != null && <button type="button" onClick={() => { onChange(''); setEdit(false); }} className="text-sm text-slate-600 underline">Use the recorded {fromTorrMin(rec)}</button>}</div>);
  return (<div className="flex min-h-12 items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 text-sm ring-1 ring-inset ring-slate-200" aria-label="Post leak rate">
    <span>Post leak rate <b className="tabular-nums">{fromTorrMin(rec)}</b> <span className="text-xs text-slate-500">· from the post-leak test</span></span>
    {admin && <button type="button" onClick={() => { onChange(recM); setEdit(true); }} className="shrink-0 font-semibold text-violet-700">Edit (Admin)</button>}</div>);
}
