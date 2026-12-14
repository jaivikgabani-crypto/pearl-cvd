'use client';
// Defect report (owner 14-12-2026: "the defect report page appears when the operator or supervisor finds defects and needs to report it,
// not always when taking a reading"). Opened from the reading form or the machine screen when something is seen: what (dots, inclusion,
// cloud, crack, poly, moved, over heat, dull) and on how many pieces, which pieces on the holder, machine events, a photo, what was
// observed and the plan. Saved as 'defect.report'; the owner's run page shows it with the readings.
import { useState } from 'react';
import PhotoInput from '@/components/PhotoInput';
import { usePinGate } from '@/components/SignOff';
import { Busy } from '@/components/ui';
import { act, type Machine } from '@/lib/floor';
import { ackFor, announce } from '@/lib/saved';
import { uuid } from '@/lib/outbox';
import type { PhotoRef } from '@/lib/photos';
import { EVENTS, ISSUES } from '@/lib/runInsight';
import { useSession } from '@/lib/session';
import PlanPicker, { type Plan } from './PlanPicker';

export type Defect = { defects: Record<string, number>; cells: number[]; events: string[]; photos: PhotoRef[]; note: string };
export const NO_DEFECT: Defect = { defects: {}, cells: [], events: [], photos: [], note: '' };
export const defectEmpty = (d: Defect) => !Object.values(d.defects).some((n) => n > 0) && !d.events.length && !d.note.trim();
/** the defect.report payload; plan comes from the page's plan, or the reading's plan when it is reported with a reading */
export const defectPayload = (m: Machine, d: Defect, plan: Plan) => ({ report_id: uuid(), machine_id: m.id,
  defects: Object.fromEntries(Object.entries(d.defects).filter(([, n]) => n > 0)), cells: d.cells, events: d.events, note: d.note.trim() || null,
  plan: plan.plan, plan_hours: plan.plan === 'shut_after' && Number(plan.hours) > 0 ? Number(plan.hours) : null, photos: d.photos });

export default function DefectReport({ m, done }: { m: Machine; done: () => void }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const [d, setD] = useState<Defect>(NO_DEFECT);
  const [plan, setPlan] = useState<Plan>({ plan: null, hours: '' }); const [saving, setSaving] = useState(false); const [err, setErr] = useState('');
  if (!person) return null;
  const save = () => {
    if (defectEmpty(d)) { setErr('Tap what you saw, or write what you observed.'); return; }
    if (plan.plan === 'shut_after' && !(Number(plan.hours) > 0)) { setErr('After how many hours should it be shut?'); return; }
    setErr('');
    gate(`Report defect ${m.code}`, async () => {
      setSaving(true);
      const p = defectPayload(m, d, plan); await act('defect.report', p, person.id, undefined, null);
      const ack = ackFor('defect.report', p); if (ack) announce({ ...ack, head: `Marked for ${m.code}` });
      done();
    });
  };
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">Report what you see on {m.code}. The owner and supervisor see it on the machine&apos;s run page.</p>
      <DefectFields m={m} value={d} onChange={setD} />
      <PlanPicker value={plan} onChange={setPlan} />
      {err && <p className="text-sm font-medium text-red-700" role="alert">{err}</p>}
      <button disabled={saving} onClick={save} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white disabled:opacity-50">{saving ? <Busy>Saving…</Busy> : 'Report · sign with PIN'}</button>
      {pinEl}
    </div>);
}

/** what, which pieces, machine events, photo and note; used on the defect page and opened inside the reading form (owner 14-12-2026) */
export function DefectFields({ m, value, onChange }: { m: Machine; value: Defect; onChange: (d: Defect) => void }) {
  const { defects, cells, events, photos, note } = value;
  const set = (x: Partial<Defect>) => onChange({ ...value, ...x });
  const setDefects = (f: (d: Record<string, number>) => Record<string, number>) => set({ defects: f(defects) });
  const setCells = (f: (c: number[]) => number[]) => set({ cells: f(cells) });
  const setEvents = (f: (e: string[]) => string[]) => set({ events: f(events) });
  const setPhotos = (p: PhotoRef[]) => set({ photos: p });
  const setNote = (n: string) => set({ note: n });
  const layout = m.batch?.cells ?? [];
  const serious = ISSUES.some((i) => i.serious && (defects[i.key] ?? 0) > 0);
  const toggle = (k: string) => setDefects((d) => { const x = { ...d }; if (x[k]) delete x[k]; else x[k] = Math.max(1, cells.length); return x; });
  const step = (k: string, n: number) => setDefects((d) => ({ ...d, [k]: Math.max(1, (d[k] ?? 1) + n) }));
  const rows = [...new Set(layout.map((c) => c.row))].sort((a, b) => a - b), cols = [...new Set(layout.map((c) => c.col))].sort((a, b) => a - b);

  return (
    <>
      <section aria-label="What do you see" className="space-y-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5">
        <h3 className="font-semibold">What do you see?</h3>
        <ul className="grid grid-cols-2 gap-2">
          {ISSUES.map((i) => { const on = (defects[i.key] ?? 0) > 0;
            return <li key={i.key} className={`rounded-xl ring-1 ring-inset ${on ? (i.serious ? 'bg-red-500/10 ring-red-500/40' : 'bg-amber-400/15 ring-amber-500/40') : 'ring-slate-300'}`}>
              <button type="button" aria-pressed={on} onClick={() => toggle(i.key)} className="min-h-11 w-full px-3 text-left text-sm font-semibold">{i.label}</button>
              {on && <div className="flex items-center justify-between gap-1 px-1 pb-1">
                <button type="button" aria-label={`Fewer ${i.label}`} onClick={() => step(i.key, -1)} className="h-10 w-10 rounded-lg text-xl font-semibold ring-1 ring-inset ring-slate-300">−</button>
                <span className="tabular-nums"><b className="text-lg">{defects[i.key]}</b> <span className="text-xs">pcs</span></span>
                <button type="button" aria-label={`More ${i.label}`} onClick={() => step(i.key, 1)} className="h-10 w-10 rounded-lg text-xl font-semibold ring-1 ring-inset ring-slate-300">+</button></div>}
            </li>; })}
        </ul>
      </section>

      {layout.length > 0 && <section aria-label="Which pieces" className="space-y-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5">
        <h3 className="font-semibold">Which pieces? <span className="text-sm font-normal text-slate-600">(tap them, optional)</span></h3>
        <div className="grid justify-center gap-1" style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(0, 3rem))` }}>
          {rows.flatMap((r) => cols.map((c) => { const cell = layout.find((x) => x.row === r && x.col === c);
            if (!cell) return <span key={`${r}-${c}`} />;
            const on = cells.includes(cell.cell_no);
            return <button key={cell.cell_no} type="button" aria-pressed={on} aria-label={`Cell ${cell.cell_no}`} onClick={() => setCells((x) => on ? x.filter((n) => n !== cell.cell_no) : [...x, cell.cell_no])}
              className={`h-11 rounded-md text-xs font-semibold tabular-nums ring-1 ring-inset ${on ? 'bg-red-500/15 text-red-800 ring-red-500/50' : 'text-slate-700 ring-slate-300'}`}>{cell.cell_no}</button>; }))}
        </div>
        {cells.length > 0 && <p className="text-xs text-slate-600">{cells.length} piece{cells.length > 1 ? 's' : ''} marked: {[...cells].sort((a, b) => a - b).join(', ')}</p>}
      </section>}

      <section aria-label="Machine" className="space-y-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5">
        <h3 className="font-semibold">Machine <span className="text-sm font-normal text-slate-600">(if it happened)</span></h3>
        <div className="flex flex-wrap gap-2">{EVENTS.map((e) => { const on = events.includes(e.key);
          return <button key={e.key} type="button" aria-pressed={on} onClick={() => setEvents((x) => on ? x.filter((k) => k !== e.key) : [...x, e.key])}
            className={`min-h-10 rounded-full px-3 text-sm font-medium ring-1 ring-inset ${on ? 'bg-amber-400/15 text-amber-900 ring-amber-500/40' : 'text-slate-700 ring-slate-300'}`}>{e.label}</button>; })}</div>
      </section>

      <section aria-label="Photo and observation" className="space-y-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5">
        <PhotoInput label={serious ? 'Photo of the problem (please add one)' : 'Photo (recommended)'} kind="defect" value={photos} onChange={setPhotos} />
        <textarea className="min-h-20 w-full rounded-xl border border-slate-300 p-3" placeholder="What did you observe? (e.g. dots on the 3 corner pieces since morning)"
          aria-label="Observation" value={note} onChange={(e) => setNote(e.target.value)} />
      </section>

    </>);
}
