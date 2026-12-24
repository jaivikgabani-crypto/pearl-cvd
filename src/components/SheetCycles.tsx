'use client';
// Earlier cycles of a batch, typed in from the paper sheet (owner 24-12-2026): one card per missing cycle number, fill in what the sheet says, one PIN for all of them.
// History only: no clock lock, checklist, moly or hourly readings, and the live floor never sees these cycles. Admin and Owner only.
import { useState } from 'react';
import Num from '@/components/Num';
import PhotoInput from '@/components/PhotoInput';
import Sheet from '@/components/Sheet';
import { usePinGate } from '@/components/SignOff';
import { Button } from '@/components/ui';
import { act, useFloor } from '@/lib/floor';
import { fromIstInput, istInput } from '@/lib/maintenance';
import type { PhotoRef } from '@/lib/photos';
import { emptySheet, nextSheet, type SheetRow, sheetPayload, sheetProblem, sheetRow, type StoryCycle } from '@/lib/runHistory';
import { useSession } from '@/lib/session';

const input = 'mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3';
export default function SheetCycles({ batchId, name, missing, have, machine, run, pieces, close, done }: { batchId: string; name: string; /** the numbers nobody recorded */ missing: number[]; /** all cycles known now: the sheet ones can be corrected, the others say which dates fit */ have: StoryCycle[];
  machine: string | null; run: string | null; pieces: number | null; close: () => void; done: () => void }) {
  const { person } = useSession(); const { floor } = useFloor(); const { gate, pinEl } = usePinGate();
  const typed = have.filter((c) => c.era === 'sheet' && c.batch_id === batchId); const base = { machine: machine ?? '', run: run?.replace(/^.*\//, '') ?? '', pieces: pieces ? String(pieces) : '' };
  const [rows, setRows] = useState<SheetRow[]>(() => [...typed.map((c) => sheetRow(c, istInput)), ...missing.map((no) => emptySheet(no, base))].sort((a, b) => a.no - b.no));
  const [photos, setPhotos] = useState<Record<number, PhotoRef[]>>({}); const [gone, setGone] = useState<number[]>([]); const [err, setErr] = useState('');
  const [open, setOpen] = useState<number | null>(missing[0] ?? typed[0]?.no ?? null);
  const set = (no: number, o: Partial<SheetRow>) => { setErr(''); setRows((rs) => rs.map((r) => (r.no === no ? { ...r, ...o, touched: true } : r))); };
  const filled = rows.filter((r) => r.touched && !gone.includes(r.no));
  const save = () => { if (!person) return;
    for (const r of filled) { const bad = sheetProblem(r, [...have.filter((c) => !(c.era === 'sheet' && c.batch_id === batchId)), ...rows.filter((x) => x.no !== r.no && (x.touched || typed.some((t) => t.no === x.no)) && !gone.includes(x.no)).map((x) => ({ no: x.no, start: fromIstInput(x.start), end: fromIstInput(x.end) }))], fromIstInput); if (bad) { setOpen(r.no); return setErr(bad); } }
    if (!filled.length && !gone.length) return setErr('Fill in at least one cycle.');
    gate(`Cycles from the sheet · ${name}`, async (who) => { await act('history.sheet', { batch_id: batchId, cycles: filled.map((r) => ({ ...sheetPayload(r, fromIstInput), machine_id: floor?.machines.find((m) => m.code === r.machine)?.id ?? null, photos: photos[r.no] ?? [] })), remove: gone, signed_by: who.id }, person.id); done(); }); };
  return (
    <Sheet label="Cycles from the sheet" title="Cycles from the paper sheet" close={close} footer={<>{err && <p className="mb-2 text-sm font-medium text-red-700" role="alert">{err}</p>}<Button big full onClick={save}>{filled.length ? `Save ${filled.length} cycle${filled.length === 1 ? '' : 's'}` : gone.length ? `Remove ${gone.length} cycle${gone.length === 1 ? '' : 's'}` : 'Save'} · PIN</Button></>}>
      <p className="text-sm text-slate-600">{name}: copy what the sheet says. Only the start date is needed; leave the rest empty when the sheet does not show it.</p>
      {rows.map((r) => { const on = open === r.no; const was = typed.some((t) => t.no === r.no); const off = gone.includes(r.no);
        return (<section key={r.no} className="rounded-2xl bg-white ring-1 ring-inset ring-slate-200" aria-label={`Sheet cycle ${r.no}`}>
          <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : r.no)} className="flex min-h-14 w-full items-center gap-3 px-3 text-left"><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${r.touched || was ? 'bg-amber-700 text-white' : 'border-2 border-dashed border-slate-400 text-slate-600'}`}>C{r.no}</span>
            <span className="min-w-0 flex-1 text-sm"><b>Cycle {r.no}</b><span className="block truncate text-slate-600">{off ? 'will be removed' : r.start ? [r.machine, r.start.slice(0, 10).split('-').reverse().join('-'), r.hours && `${r.hours} h`, r.hOut && `${r.hOut} mm`].filter(Boolean).join(' · ') : 'not filled in yet'}</span></span><span aria-hidden className="text-slate-500">{on ? '▲' : '▼'}</span></button>
          {on && <div className="space-y-3 border-t border-slate-100 p-3">
            <div className="grid grid-cols-2 gap-3"><label className="block text-sm font-medium">Machine<select className={input} value={r.machine} onChange={(e) => set(r.no, { machine: e.target.value })}><option value="">Not known</option>{(floor?.machines ?? []).map((m) => <option key={m.id} value={m.code}>{m.code}</option>)}</select></label>
              <label className="block text-sm font-medium">Run name<input className={input} value={r.run} onChange={(e) => set(r.no, { run: e.target.value.toUpperCase() })} placeholder="FEB01-26" /></label></div>
            <label className="block text-sm font-medium">Started<input type="datetime-local" className={input} value={r.start} max={istInput(new Date().toISOString())} onChange={(e) => set(r.no, nextSheet(r, { start: e.target.value }))} /></label>
            <label className="block text-sm font-medium">Shut down<input type="datetime-local" className={input} value={r.end} min={r.start || undefined} max={istInput(new Date().toISOString())} onChange={(e) => set(r.no, nextSheet(r, { end: e.target.value }))} /></label>
            <Num label="Run hours" unit="h" value={r.hours} onChange={(v) => set(r.no, { hours: v, own: true })} />
            <div className="grid grid-cols-2 gap-3"><Num label="Height at start" unit="mm" value={r.hIn} onChange={(v) => set(r.no, { hIn: v })} /><Num label="Height at end" unit="mm" value={r.hOut} onChange={(v) => set(r.no, { hOut: v })} />
              <Num label="Weight at start" unit="ct" value={r.wIn} onChange={(v) => set(r.no, { wIn: v })} /><Num label="Weight at end" unit="ct" value={r.wOut} onChange={(v) => set(r.no, { wOut: v })} /></div>
            <Num label="Pieces" unit="pcs" value={r.pieces} onChange={(v) => set(r.no, { pieces: v })} />
            <label className="block text-sm font-medium">Note<input className={input} value={r.note} onChange={(e) => set(r.no, { note: e.target.value })} placeholder="e.g. sheet page 41" /></label>
            <PhotoInput label="Photo of the sheet" kind="sheet" value={photos[r.no] ?? []} onChange={(v) => { setPhotos((x) => ({ ...x, [r.no]: v })); set(r.no, {}); }} />
            <div className="flex flex-wrap gap-2">{rows.some((x) => x.no === r.no + 1) && <button type="button" className="press min-h-11 rounded-xl px-4 text-sm font-semibold text-sky-700 ring-1 ring-inset ring-slate-300" onClick={() => { const n = rows.find((x) => x.no === r.no + 1)!; setRows((rs) => rs.map((x) => (x.no === n.no ? { ...x, machine: x.touched ? x.machine : r.machine, run: x.touched ? x.run : r.run, hIn: x.hIn || r.hOut, wIn: x.wIn || r.wOut } : x))); setOpen(n.no); }}>Next: cycle {r.no + 1}</button>}
              {was && <button type="button" className="press min-h-11 rounded-xl px-4 text-sm font-semibold text-red-700 ring-1 ring-inset ring-slate-300" onClick={() => setGone((g) => (off ? g.filter((x) => x !== r.no) : [...g, r.no]))}>{off ? 'Keep it' : 'Remove this cycle'}</button>}</div></div>}
        </section>); })}
      {!rows.length && <p className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">No cycle is missing.</p>}
      {pinEl}
    </Sheet>);
}
