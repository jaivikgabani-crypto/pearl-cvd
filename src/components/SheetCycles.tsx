'use client';
// Earlier cycles of a batch, typed in from the paper sheet (owner 24-12-2026, 25-12-2026 one cycle at a time): "Fill cycle 3" opens cycle 3 with machine, run and pieces filled in,
// the cycles before and after beside the boxes, and "Save & next" to go on; one PIN at the end for all of them. A height or weight is never filled in by itself: a guess would look
// like a record. "Same as C2 end" copies it when it is true. Only the start day is needed; the time is optional.
// History only: no clock lock, checklist, moly or hourly readings, and the live floor never sees these cycles. Admin and Owner only.
import { useState } from 'react';
import Num from '@/components/Num';
import PhotoInput from '@/components/PhotoInput';
import Sheet from '@/components/ui/Sheet';
import { usePinGate } from '@/components/SignOff';
import DraftBar from '@/components/DraftBar';
import { Button } from '@/components/ui';
import { useDraftState } from '@/lib/drafts';
import { act, useFloor } from '@/lib/floor';
import { fromIstInput, istInput } from '@/lib/maintenance';
import type { PhotoRef } from '@/lib/photos';
import { beside, emptySheet, hoursText, nextSheet, type SheetRow, sheetPayload, sheetProblem, sheetRow, type StoryCycle } from '@/lib/runHistory';
import { useSession } from '@/lib/session';

const input = 'mt-1 h-12 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3';
const dm = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: '2-digit' }) : '?');
/** a day, and the time only when the sheet shows it */
function When({ label, value, min, max, onChange }: { label: string; value: string; min?: string; max?: string; onChange: (v: string) => void }) {
  return (<div className="grid grid-cols-[1.35fr_1fr] gap-2"><label className="block min-w-0 text-sm font-medium">{label}<input type="date" className={input} value={value.slice(0, 10)} min={min} max={max} onChange={(e) => onChange(e.target.value ? e.target.value + value.slice(10) : '')} /></label>
    <label className="block min-w-0 text-sm font-medium">Time <span className="font-normal text-slate-600">if shown</span><input type="time" className={input} aria-label={`${label} time`} value={value.slice(11, 16)} disabled={!value} onChange={(e) => onChange(value.slice(0, 10) + (e.target.value ? `T${e.target.value}` : ''))} /></label></div>);
}
function Beside({ c, side }: { c: StoryCycle | null; side: 'before' | 'after' }) {
  if (!c) return <div className="rounded-xl bg-slate-500/5 p-2.5 text-xs text-slate-600">{side === 'before' ? 'Nothing recorded before' : 'Nothing recorded after'}</div>;
  const mm = side === 'before' ? c.h_out : c.h_in, ct = side === 'before' ? c.w_out : c.w_in;
  return (<div className="min-w-0 rounded-xl bg-slate-500/5 p-2.5 text-xs text-slate-700"><p className="font-semibold text-slate-900">C{c.no} {side === 'before' ? 'ended' : 'began'} {dm(side === 'before' ? c.end ?? c.start : c.start)}</p>
    <p className="tabular-nums">{[c.machine, mm != null && `${Number(mm).toFixed(2)} mm`, ct != null && `${Number(ct).toFixed(1)} ct`].filter(Boolean).join(' · ') || 'no height or weight'}</p></div>);
}

export default function SheetCycles({ batchId, name, missing, have, machine, run, pieces, first, close, done }: { batchId: string; name: string; /** the numbers nobody recorded */ missing: number[]; /** all cycles known now: the sheet ones can be corrected, the others say which dates fit */ have: StoryCycle[];
  machine: string | null; run: string | null; pieces: number | null; /** the cycle somebody tapped */ first?: number; close: () => void; done: () => void }) {
  const { person } = useSession(); const { floor } = useFloor(); const { gate, pinEl } = usePinGate(); const key = `sheet.${batchId}`;
  const typed = have.filter((c) => c.era === 'sheet' && c.batch_id === batchId); const others = have.filter((c) => !(c.era === 'sheet' && c.batch_id === batchId));
  const blank = (no: number) => { const near = beside(no, have); const both = near.before?.machine && near.before.machine === near.after?.machine ? near.before.machine : null; return emptySheet(no, { machine: both ?? machine ?? '', run: run?.replace(/^.*\//, '') ?? '', pieces: near.before?.pcs ? String(near.before.pcs) : pieces ? String(pieces) : '' }); };
  const base = [...typed.map((c) => sheetRow(c, istInput)), ...missing.map(blank)];
  // what was typed stays when the phone locks or the sheet is closed, until it is saved
  const [edits, setEdits] = useDraftState<Record<number, SheetRow>>(key, 'rows', {}); const [photos, setPhotos] = useDraftState<Record<number, PhotoRef[]>>(key, 'photos', {}); const [gone, setGone] = useDraftState<number[]>(key, 'gone', []);
  const rows = base.map((r) => edits[r.no] ?? r).sort((a, b) => a.no - b.no); const nos = rows.map((r) => r.no);
  const [no, setNo] = useState<number | null>(first != null && nos.includes(first) ? first : missing[0] ?? typed[0]?.no ?? null); const [err, setErr] = useState(''); const [more, setMore] = useState(false);
  const r = rows.find((x) => x.no === no); const isTyped = (n: number) => typed.some((t) => t.no === n); const off = r ? gone.includes(r.no) : false;
  const set = (o: Partial<SheetRow>) => { if (!r) return; setErr(''); setEdits((x) => ({ ...x, [r.no]: { ...r, ...o, touched: true } })); };
  const filled = rows.filter((x) => x.touched && !gone.includes(x.no)); const goneNow = gone.filter(isTyped);
  // the other cycles as they are known now, with the ones typed a minute ago
  const known = (but: number): StoryCycle[] => [...others, ...rows.filter((x) => x.no !== but && !gone.includes(x.no) && x.start && (x.touched || isTyped(x.no))).map((x) => { const p = sheetPayload(x, fromIstInput, others);
    return { id: `s${x.no}`, batch_id: batchId, batch_no: null, no: x.no, era: 'sheet' as const, machine: x.machine || null, run: x.run || null, start: p.start_at, end: p.end_at, running: false, final: false, hours: p.hours, pcs: p.pieces, h_in: p.h_in, h_out: p.h_out, w_in: p.w_in, w_out: p.w_out, chocolate: null, out: null }; })];
  const problem = (x: SheetRow) => sheetProblem(x, known(x.no), fromIstInput); const todo = missing.filter((n) => !filled.some((x) => x.no === n)); const next = r ? todo.find((n) => n > r.no) ?? todo.find((n) => n !== r.no) : undefined;
  const go = (n: number) => { setNo(n); setErr(''); setMore(false); };
  const saveNext = () => { if (!r || next === undefined) return; if (!off) { const bad = problem(r); if (bad) return setErr(bad); if (!r.touched) set({}); } go(next); };
  const save = () => { if (!person) return; const list = r && !r.touched && r.start ? [...filled, r] : filled;
    for (const x of list) { const bad = problem(x); if (bad) { setNo(x.no); return setErr(bad); } }
    if (!list.length && !goneNow.length) return setErr(r ? `Cycle ${r.no}: enter the start date.` : 'Fill in at least one cycle.');
    gate(`Cycles from the sheet · ${name}`, async (who) => { await act('history.sheet', { batch_id: batchId, cycles: list.map((x) => ({ ...sheetPayload(x, fromIstInput, known(x.no)), machine_id: floor?.machines.find((m) => m.code === x.machine)?.id ?? null, photos: photos[x.no] ?? [] })), remove: goneNow, signed_by: who.id }, person.id, new Date(), null, { draft: key }); done(); }); };
  const n = r ? beside(r.no, known(r.no)) : null; const today = istInput(new Date().toISOString()).slice(0, 10); const day = (iso: string | null | undefined) => (iso ? istInput(iso).slice(0, 10) : undefined);
  const lo = day(n?.before?.end ?? n?.before?.start), hi = day(n?.after?.start) ?? today;
  const copy = (v: number | null | undefined, unit: string, now: string, from: string, put: (x: string) => void) => (v == null || now === String(Number(v)) ? null
    : <button type="button" onClick={() => put(String(Number(v)))} className="press mt-1.5 min-h-11 w-full rounded-lg px-3 py-1.5 text-left text-xs font-semibold leading-snug text-sky-700 ring-1 ring-inset ring-slate-300">Same as {from}<span className="block font-normal tabular-nums text-slate-700">{Number(v).toFixed(2)} {unit}</span></button>);
  const saveText = filled.length ? `Save ${filled.length} cycle${filled.length === 1 ? '' : 's'}` : goneNow.length ? `Remove ${goneNow.length} cycle${goneNow.length === 1 ? '' : 's'}` : 'Save';
  return (
    <Sheet label="Cycles from the sheet" title={r ? `Cycle ${r.no} from the sheet` : 'Cycles from the sheet'} close={close} footer={<>{err && <p className="mb-2 text-sm font-medium text-red-700" role="alert">{err}</p>}
      <div className={`grid gap-2 ${next !== undefined ? 'grid-cols-2' : ''}`}>{next !== undefined && <Button big full kind="secondary" onClick={saveNext}>Save &amp; next: C{next}</Button>}<Button big full onClick={save}>{saveText} · PIN</Button></div></>}>
      <p className="text-sm text-slate-600"><b className="text-slate-900">{name}</b> · copy what the sheet says and leave the rest empty. Only the start date is needed.</p>
      <DraftBar draft={key} />
      {rows.length > 1 && <div className="flex flex-wrap gap-2" role="tablist" aria-label="Cycles">{rows.map((x) => { const ok = x.touched || isTyped(x.no); return (
        <button key={x.no} type="button" role="tab" aria-selected={x.no === no} aria-label={`Sheet cycle ${x.no}`} onClick={() => go(x.no)} className={`press min-h-11 min-w-12 rounded-full px-3 text-sm font-bold tabular-nums ${x.no === no ? 'bg-slate-900 text-white' : ok ? 'bg-amber-700 text-white' : 'border-2 border-dashed border-slate-400 text-slate-700'}`}>C{x.no}{gone.includes(x.no) ? ' ✕' : ok ? ' ✓' : ''}</button>); })}</div>}
      {r && n && (off ? <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-800">Cycle {r.no} is taken off when you save. <button type="button" className="min-h-10 font-semibold underline" onClick={() => setGone((g) => g.filter((x) => x !== r.no))}>Keep it</button></p> : <div key={r.no} className="space-y-3" aria-label={`Form cycle ${r.no}`}>
        <div className="grid grid-cols-2 gap-2"><Beside c={n.before} side="before" /><Beside c={n.after} side="after" /></div>
        <When label="Started" value={r.start} min={lo} max={hi} onChange={(v) => set(nextSheet(r, { start: v }))} />
        <When label="Shut down" value={r.end} min={r.start.slice(0, 10) || lo} max={hi} onChange={(v) => set(nextSheet(r, { end: v }))} />
        <Num label="Run hours" unit="h" value={r.hours} onChange={(v) => set({ hours: v, own: true })} />
        <div className="grid grid-cols-2 gap-x-3 gap-y-2">
          <div><Num label="Height at start" unit="mm" value={r.hIn} onChange={(v) => set({ hIn: v })} />{copy(n.before?.h_out, 'mm', r.hIn, `C${n.before?.no} end`, (x) => set({ hIn: x }))}</div>
          <div><Num label="Height at end" unit="mm" value={r.hOut} onChange={(v) => set({ hOut: v })} />{copy(n.after?.h_in, 'mm', r.hOut, `C${n.after?.no} start`, (x) => set({ hOut: x }))}</div>
          <div><Num label="Weight at start" unit="ct" value={r.wIn} onChange={(v) => set({ wIn: v })} />{copy(n.before?.w_out, 'ct', r.wIn, `C${n.before?.no} end`, (x) => set({ wIn: x }))}</div>
          <div><Num label="Weight at end" unit="ct" value={r.wOut} onChange={(v) => set({ wOut: v })} />{copy(n.after?.w_in, 'ct', r.wOut, `C${n.after?.no} start`, (x) => set({ wOut: x }))}</div></div>
        <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="press flex min-h-12 w-full items-center justify-between gap-2 rounded-xl px-3 text-left text-sm ring-1 ring-inset ring-slate-300"><span className="min-w-0"><b>{[r.machine || 'machine not known', r.run, r.pieces && `${r.pieces} pcs`].filter(Boolean).join(' · ')}</b><span className="block text-xs text-slate-600">{r.note ? `Note: ${r.note}` : 'Machine, run, pieces, note'}</span></span><span className="shrink-0 font-semibold text-sky-700">{more ? 'Hide' : 'Change'}</span></button>
        {more && <div className="grid grid-cols-2 gap-3"><label className="block text-sm font-medium">Machine<select className={input} value={r.machine} onChange={(e) => set({ machine: e.target.value })}><option value="">Not known</option>{(floor?.machines ?? []).map((m) => <option key={m.id} value={m.code}>{m.code}</option>)}</select></label>
          <label className="block text-sm font-medium">Run name<input className={input} value={r.run} onChange={(e) => set({ run: e.target.value.toUpperCase() })} placeholder="FEB01-26" /></label>
          <Num label="Pieces" unit="pcs" value={r.pieces} onChange={(v) => set({ pieces: v })} /><label className="block text-sm font-medium">Note<input className={input} value={r.note} onChange={(e) => set({ note: e.target.value })} placeholder="sheet page 41" /></label></div>}
        <PhotoInput label="Photo of the sheet" kind="sheet" value={photos[r.no] ?? []} onChange={(v) => { setPhotos((x) => ({ ...x, [r.no]: v })); set({}); }} />
        {r.start && r.end && r.hours && !r.own && <p className="text-xs text-slate-600">{hoursText(Number(r.hours))} from start to shut down. Change it when the sheet shows other run hours.</p>}
        {isTyped(r.no) && <button type="button" className="press min-h-11 rounded-xl px-4 text-sm font-semibold text-red-700 ring-1 ring-inset ring-slate-300" onClick={() => setGone((g) => [...g, r.no])}>Remove this cycle</button>}
        {r.touched && !isTyped(r.no) && <button type="button" className="min-h-10 text-sm font-semibold text-slate-700 underline" onClick={() => { setErr(''); setEdits((x) => { const y = { ...x }; delete y[r.no]; return y; }); setPhotos((x) => { const y = { ...x }; delete y[r.no]; return y; }); }}>Empty this form</button>}
      </div>)}
      {!rows.length && <p className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">No cycle is missing.</p>}
      {pinEl}
    </Sheet>);
}
