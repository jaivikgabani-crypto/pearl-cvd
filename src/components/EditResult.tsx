'use client';
// Admin edit of a saved result (0149, 22-12-2026; P1120 was marked Final by mistake and could not go into Cycle 2). A plain Admin only, never
// the owner; own PIN + one line of reason. Saved in one step (result_edit) with the values before and after; the owner sees who and why.
import { useMemo, useState } from 'react';
import HeightEntry from './floor/HeightEntry';
import { fromLocalInput, toLocalInput } from './floor/time';
import Num from './Num';
import ResultBy from './ResultBy';
import Sheet from './ui/Sheet';
import { usePinGate } from './SignOff';
import { FinalDecide } from './FinalApproval';
import { finalWarning } from '@/lib/finalCheck';
import { act, hhmm, useFloor } from '@/lib/floor';
import { uuid } from '@/lib/outbox';
import { type EditableCycle, type EditCell, avgOf, editCells, editDiff, editForm, endedAs } from '@/lib/resultEdit';
import { useSession } from '@/lib/session';
import { isPlainAdmin } from '@/lib/sop';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });

/** how it ended, whether it is Final, and every Admin correction; with the Edit button for a plain Admin */
export function ResultState({ c, cells, ver, onSaved }: { c: EditableCycle; cells: EditCell[]; /** layout_version of the numbers shown (0153) */ ver?: number; onSaved: () => void }) {
  const { person, boot } = useSession(); const [open, setOpen] = useState(false);
  const as = endedAs(c); const may = isPlainAdmin(person, boot) && c.status === 'completed' && c.locks !== undefined;   // locks come with 0149
  return <div className="space-y-2">
    {(as || c.is_final) && <p className="flex flex-wrap items-center gap-1.5 text-sm">
      {as && <span className="rounded-lg bg-slate-500/10 px-2.5 py-1 text-slate-900">Ended as: <b>{as}</b></span>}
      {c.is_final && <span className="rounded-lg bg-violet-500/10 px-2.5 py-1 font-semibold text-violet-800">Final</span>}</p>}
    {c.status === 'completed' && <ResultBy cycleId={c.cycle_id} />}
    {c.final_pending && <div className="rounded-xl bg-amber-400/15 p-3 text-sm text-amber-900"><p><b>Final waits for the Admin</b> · marked by {c.final_pending.by ?? '—'} · {when(c.final_pending.at)}</p>
      <FinalDecide cycleId={c.cycle_id} avg={avgOf(editForm(c, cells, String).heights)} cycleNo={c.cycle_no} onDone={onSaved} /></div>}
    {(c.edits ?? []).map((e) => <p key={e.id} className="text-sm text-violet-800"><b>Edited by {e.by ?? 'Admin'}</b> · {e.reason}<span className="block text-xs text-slate-600">{[when(e.at), e.field].filter(Boolean).join(' · ')}</span></p>)}
    {may && <button type="button" onClick={() => setOpen(true)} className="press min-h-11 rounded-xl bg-white px-4 text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300 print:hidden">Edit result (Admin)</button>}
    {open && <EditSheet c={c} cells={cells} ver={ver} close={() => setOpen(false)} saved={() => { setOpen(false); onSaved(); }} />}
  </div>;
}

function EditSheet({ c, cells: all, ver = 0, close, saved }: { c: EditableCycle; cells: EditCell[]; ver?: number; close: () => void; saved: () => void }) {
  const { person } = useSession(); const { floor } = useFloor(); const { gate, pinEl } = usePinGate();
  const cells = useMemo(() => editCells(c, all), [c, all]); const [was] = useState(() => editForm(c, all, (iso) => toLocalInput(new Date(iso))));
  const [f, setF] = useState(was); const [reason, setReason] = useState(''); const [err, setErr] = useState<string | null>(null); const [id] = useState(() => uuid());
  const [showH, setShowH] = useState(false);
  const lk = c.locks ?? {}; const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const d = editDiff(was, f, (v) => fromLocalInput(v).toISOString()); const avg = avgOf(f.heights);
  const startOf = (n: number) => { const x = cells.find((k) => k.cell_no === n); return Number(x ? c.heights[x.id][0] ?? 0 : 0); };
  const hours = c.run_hours != null && f.end && c.end_at && f.end !== was.end ? Number(c.run_hours) + (fromLocalInput(f.end).getTime() - fromLocalInput(was.end).getTime()) / 3_600_000 : null;
  const net = Number(f.weight) > 0 && Number(f.inW) > 0 ? Number(f.weight) - Number(f.inW) : null; const runH = hours ?? (c.run_hours != null ? Number(c.run_hours) : null);
  const warn = f.isFinal && !was.isFinal ? finalWarning(avg, c.cycle_no) : null;
  const seg = (on: boolean) => `press min-h-12 rounded-xl px-2 text-sm font-semibold disabled:opacity-50 ${on ? 'ui-picked' : 'bg-white text-slate-800 ring-1 ring-inset ring-slate-300'}`;
  const lock = (t?: string) => (t ? <p className="mt-1 text-xs text-slate-600">🔒 {t}</p> : null);
  const go = () => {
    setErr(null);
    if (d.error) return setErr(d.error);
    if (!d.words.length) return setErr('Nothing is changed yet.');
    if (hours != null && hours <= 0) return setErr('The end time is before the start.');
    if (!reason.trim()) return setErr('Write why, in one line. The owner reads it.');
    gate('Edit result (Admin)', async () => { await act('result.edit', { override_id: id, cycle_id: c.cycle_id, layout_version: ver, reason: reason.trim(), ...d.patch }, person!.id); saved(); });
  };
  return <>
    <Sheet label={`Edit result of cycle ${c.cycle_no}`} title={`Edit result · ${c.machine ? `${c.machine} ` : ''}C${c.cycle_no}`} close={close} footer={<>
      {err && <p role="alert" className="text-sm font-medium text-red-600">{err}</p>}
      <button type="button" onClick={go} className="press h-14 w-full rounded-2xl btn-liquid text-base font-semibold">Save correction · PIN</button></>}>
      <fieldset><legend className="mb-1 text-sm font-medium">Ended as</legend>
        <div className="grid grid-cols-2 gap-2">{([['chocolate', 'Chocolate'], ['pieces', 'Separate pieces']] as const).map(([v, t]) =>
          <button key={v} type="button" disabled={!!lk.output} aria-pressed={f.output === v} onClick={() => set({ output: v })} className={seg(f.output === v)}>{t}</button>)}</div>{lock(lk.output)}</fieldset>
      <fieldset><legend className="mb-1 text-sm font-medium">After this cycle</legend>
        <div className="grid grid-cols-2 gap-2">{([[false, 'Next cycle'], [true, 'Final']] as const).map(([v, t]) =>
          <button key={t} type="button" disabled={!!lk.is_final} aria-pressed={f.isFinal === v} onClick={() => set({ isFinal: v })} className={seg(f.isFinal === v)}>{t}</button>)}</div>{lock(lk.is_final)}
        {warn && <p role="alert" className="mt-2 rounded-xl bg-amber-400/20 p-3 text-sm font-semibold text-amber-900">⚠ {warn}</p>}</fieldset>
      <Num label="Starting weight" unit="ct" value={f.inW} onChange={(v) => set({ inW: v })} />
      <div>{lk.weight ? <><p className="text-sm font-medium">Weight out <b className="ml-1 tabular-nums">{was.weight || '—'} ct</b></p>{lock(lk.weight)}</>
        : <Num label={f.output === 'pieces' ? 'Weight of all pieces' : 'Chocolate weight'} unit="ct" value={f.weight} onChange={(v) => set({ weight: v })} />}
        <p className="mt-1 text-xs text-slate-600" aria-label="Net weight">Net weight <b className="tabular-nums text-slate-900">{net != null ? `${net.toFixed(2)} ct` : '—'}</b>{net != null && runH != null && runH > 0 ? <> · <b className="tabular-nums text-slate-900">{(net / runH).toFixed(4)}</b> ct/h</> : null} · out minus in. Other cycles do not change.</p></div>
      <label className="block text-sm font-medium">End reason<select value={f.reasonId} onChange={(e) => set({ reasonId: e.target.value })} className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3">
        {!f.reasonId && <option value="">—</option>}
        {f.reasonId && !floor?.reasons.some((r) => r.id === f.reasonId) && <option value={f.reasonId}>{c.end_reason ?? 'Saved reason'}</option>}
        {(floor?.reasons ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
      <label className="block text-sm font-medium">End time<input type="datetime-local" value={f.end} onChange={(e) => set({ end: e.target.value })} className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3" />
        <span className="mt-1 block text-xs font-normal text-slate-600">Run hours {c.run_hours != null ? hhmm(Number(c.run_hours)) : '—'}{hours != null ? ` → ${hours > 0 ? hhmm(hours) : '—'}` : ''} · follow the end time</span></label>
      {cells.length > 0 && <div>
        <button type="button" aria-expanded={showH} onClick={() => setShowH(!showH)} className="press flex min-h-12 w-full items-center justify-between rounded-xl px-3 text-sm font-semibold ring-1 ring-inset ring-slate-300">
          <span>Final heights · {cells.length} pcs{avg != null ? ` · avg ${avg.toFixed(2)} mm` : ''}</span><span aria-hidden>{showH ? '▴' : '▾'}</span></button>
        {showH && <div className="mt-3"><HeightEntry cells={cells} start={startOf} values={f.heights} outliers onChange={(n, v) => setF((x) => ({ ...x, heights: { ...x.heights, [String(n)]: v } }))} /></div>}</div>}
      <label className="block text-sm font-medium">Reason (needed)<input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Marked Final by mistake, needs Cycle 2" className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3" /></label>
      {d.words.length > 0 && <ul aria-label="What changes" className="space-y-1 rounded-xl bg-slate-500/10 p-3 text-sm">{d.words.map((w) => <li key={w}>• {w}</li>)}</ul>}
    </Sheet>
    {pinEl}
  </>;
}
