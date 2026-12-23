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

// owner 14-12-2026: per defect, tap the pieces on the holder that have it; the count is the number of pieces tapped.
// pieces: defect key → cell numbers (a key with [] is switched on but nothing tapped yet). Without a holder map the count is set with − / +.
export type Defect = { defects: Record<string, number>; pieces: Record<string, number[]>; cells: number[]; events: string[]; photos: PhotoRef[]; note: string };
export const NO_DEFECT: Defect = { defects: {}, pieces: {}, cells: [], events: [], photos: [], note: '' };
export const defectEmpty = (d: Defect) => !Object.values(d.defects).some((n) => n > 0) && !Object.keys(d.pieces).length && !d.events.length && !d.note.trim();
/** what the report holds, by name, for the badge on the reading form (owner 19-12-2026): "Arcing", "Dots, Cloud" … */
export const defectNames = (d: Defect) => [...ISSUES.filter((i) => (d.defects[i.key] ?? 0) > 0 || d.pieces[i.key]).map((i) => i.label), ...EVENTS.filter((e) => d.events.includes(e.key)).map((e) => e.label)];
/** the label of a defect that is switched on with no piece tapped on the holder yet, or null */
export const defectGap = (m: Machine, d: Defect) => (m.batch?.cells?.length ? ISSUES.find((i) => d.pieces[i.key] && !d.pieces[i.key].length)?.label ?? null : null);
/** the defect.report payload; plan comes from the page's plan, or the reading's plan when it is reported with a reading */
export const defectPayload = (m: Machine, d: Defect, plan: Plan) => ({ report_id: uuid(), machine_id: m.id,
  defects: Object.fromEntries(Object.entries(d.defects).filter(([, n]) => n > 0)), cells: d.cells,
  defect_cells: Object.fromEntries(Object.entries(d.pieces).filter(([, c]) => c.length).map(([k, c]) => [k, [...c].sort((a, b) => a - b)])), events: d.events, note: d.note.trim() || null,
  plan: plan.plan, plan_hours: plan.plan === 'shut_after' && Number(plan.hours) > 0 ? Number(plan.hours) : null, photos: d.photos });

export default function DefectReport({ m, done }: { m: Machine; done: () => void }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const [d, setD] = useState<Defect>(NO_DEFECT);
  const [plan, setPlan] = useState<Plan>({ plan: null, hours: '' }); const [saving, setSaving] = useState(false); const [err, setErr] = useState('');
  if (!person) return null;
  const save = () => {
    if (defectEmpty(d)) { setErr('Tap what you saw, or write what you observed.'); return; }
    const gap = defectGap(m, d); if (gap) { setErr(`Tap the pieces with ${gap} on the holder.`); return; }
    if (plan.plan === 'shut_after' && !(Number(plan.hours) > 0)) { setErr('After how many hours should it be shut?'); return; }
    setErr('');
    gate(`Report defect ${m.code}`, async () => {
      setSaving(true); try {
      const p = defectPayload(m, d, plan); await act('defect.report', p, person.id, undefined, null);
      const ack = ackFor('defect.report', p); if (ack) announce({ ...ack, head: `Marked for ${m.code}` });
      done();
      } finally { setSaving(false); }
    });
  };
  return (
    <div className="space-y-4" data-kb-context={`${m.code} · Defect report`}>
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
  const { defects, pieces, cells, events, photos, note } = value;
  const set = (x: Partial<Defect>) => onChange({ ...value, ...x });
  const layout = m.batch?.cells ?? [];
  const map = layout.length > 0;
  const [pick, setPick] = useState<string | null>(null);
  const on = (k: string) => (map ? k in pieces : (defects[k] ?? 0) > 0);
  const serious = ISSUES.some((i) => i.serious && on(i.key));
  // with a holder map the counts and the marked cells come from the taps
  const setPieces = (p: Record<string, number[]>) => set({ pieces: p, defects: Object.fromEntries(Object.entries(p).map(([k, c]) => [k, c.length])),
    cells: [...new Set(Object.values(p).flat())].sort((a, b) => a - b) });
  const toggle = (k: string) => {
    if (map) { if (k in pieces && pick === k) { const x = { ...pieces }; delete x[k]; setPieces(x); setPick(Object.keys(x)[0] ?? null); }
      else { if (!(k in pieces)) setPieces({ ...pieces, [k]: [] }); setPick(k); } return; }
    const x = { ...defects }; if (x[k]) delete x[k]; else x[k] = 1; set({ defects: x });
  };
  const step = (k: string, n: number) => set({ defects: { ...defects, [k]: Math.max(1, (defects[k] ?? 1) + n) } });
  const tapCell = (no: number) => { if (!pick) return; const c = pieces[pick] ?? [];
    setPieces({ ...pieces, [pick]: c.includes(no) ? c.filter((x) => x !== no) : [...c, no] }); };
  const active = ISSUES.find((i) => i.key === pick);
  const rows = [...new Set(layout.map((c) => c.row))].sort((a, b) => a - b), cols = [...new Set(layout.map((c) => c.col))].sort((a, b) => a - b);
  const tone = (k: string) => (ISSUES.find((i) => i.key === k)?.serious ? 'red' : 'amber');

  return (
    <>
      <section aria-label="What do you see" className="space-y-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5">
        <h3 className="font-semibold">What do you see?</h3>
        {map && <p className="text-xs text-slate-600">Tap a defect, then tap the pieces that have it on the holder below. Tap it again to remove it.</p>}
        <ul className="grid grid-cols-2 gap-2">
          {ISSUES.map((i) => { const isOn = on(i.key), cur = map && pick === i.key;
            return <li key={i.key} className={`rounded-xl ring-inset ${cur ? 'ring-2' : 'ring-1'} ${isOn ? (i.serious ? 'bg-red-500/10 ring-red-500/50' : 'bg-amber-400/15 ring-amber-500/50') : 'ring-slate-300'}`}>
              <button type="button" aria-pressed={isOn} onClick={() => toggle(i.key)} className="flex min-h-11 w-full items-center justify-between gap-1 px-3 text-left text-sm font-semibold">
                <span>{i.label}</span>
                {map && isOn && <span className="text-xs font-medium tabular-nums">{pieces[i.key].length ? `${pieces[i.key].length} pcs` : 'tap pieces'}{cur ? ' ✎' : ''}</span>}
              </button>
              {!map && isOn && <div className="flex items-center justify-between gap-1 px-1 pb-1">
                <button type="button" aria-label={`Fewer ${i.label}`} onClick={() => step(i.key, -1)} className="h-10 w-10 rounded-lg text-xl font-semibold ring-1 ring-inset ring-slate-300">−</button>
                <span className="tabular-nums"><b className="text-lg">{defects[i.key]}</b> <span className="text-xs">pcs</span></span>
                <button type="button" aria-label={`More ${i.label}`} onClick={() => step(i.key, 1)} className="h-10 w-10 rounded-lg text-xl font-semibold ring-1 ring-inset ring-slate-300">+</button></div>}
            </li>; })}
        </ul>
      </section>

      {map && Object.keys(pieces).length > 0 && <section aria-label="Which pieces" className="space-y-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5">
        <h3 className="font-semibold">{active ? <>Tap the pieces with <span className={active.serious ? 'text-red-700' : 'text-amber-800'}>{active.label}</span></> : 'Pick a defect above'}</h3>
        <div className="flex flex-wrap gap-1.5">{ISSUES.filter((i) => i.key in pieces).map((i) =>
          <button key={i.key} type="button" aria-pressed={pick === i.key} onClick={() => setPick(i.key)}
            className={`min-h-9 rounded-full px-3 text-xs font-semibold ring-1 ring-inset ${pick === i.key ? (i.serious ? 'bg-red-600 text-white ring-red-600' : 'bg-amber-500 text-slate-950 ring-amber-500') : 'text-slate-700 ring-slate-300'}`}>
            {i.label} · {pieces[i.key].length}</button>)}</div>
        <div className="grid justify-center gap-1" style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(0, 3rem))` }}>
          {rows.flatMap((r) => cols.map((c) => { const cell = layout.find((x) => x.row === r && x.col === c);
            if (!cell) return <span key={`${r}-${c}`} />;
            const has = Object.keys(pieces).filter((k) => pieces[k].includes(cell.cell_no));
            const mine = !!pick && has.includes(pick);
            const t = mine ? tone(pick!) : has.length ? tone(has[0]) : null;
            return <button key={cell.cell_no} type="button" aria-pressed={mine} aria-label={`Cell ${cell.cell_no}${has.length ? `: ${has.map((k) => ISSUES.find((i) => i.key === k)?.label).join(', ')}` : ''}`} onClick={() => tapCell(cell.cell_no)}
              className={`relative h-11 rounded-md text-xs font-semibold tabular-nums ring-inset ${mine ? (t === 'red' ? 'bg-red-600 text-white ring-2 ring-red-600' : 'bg-amber-500 text-slate-950 ring-2 ring-amber-500')
                : t ? (t === 'red' ? 'bg-red-500/10 text-red-800 ring-1 ring-red-500/40' : 'bg-amber-400/15 text-amber-900 ring-1 ring-amber-500/40') : 'text-slate-700 ring-1 ring-slate-300'}`}>
              {cell.cell_no}{has.length > (mine ? 1 : 0) && <span aria-hidden className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-current" />}</button>; }))}
        </div>
        {cells.length > 0 && <ul className="space-y-0.5 text-xs text-slate-600">{ISSUES.filter((i) => pieces[i.key]?.length).map((i) =>
          <li key={i.key}><b className="text-slate-800">{i.label}</b> ({pieces[i.key].length}): {[...pieces[i.key]].sort((a, b) => a - b).join(', ')}</li>)}</ul>}
      </section>}

      <section aria-label="Machine" className="space-y-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5">
        <h3 className="font-semibold">Machine <span className="text-sm font-normal text-slate-600">(if it happened)</span></h3>
        <div className="flex flex-wrap gap-2">{EVENTS.map((e) => { const isOn = events.includes(e.key);
          return <button key={e.key} type="button" aria-pressed={isOn} onClick={() => set({ events: isOn ? events.filter((k) => k !== e.key) : [...events, e.key] })}
            className={`min-h-10 rounded-full px-3 text-sm font-medium ring-1 ring-inset ${isOn ? 'bg-amber-400/15 text-amber-900 ring-amber-500/40' : 'text-slate-700 ring-slate-300'}`}>{e.label}</button>; })}</div>
      </section>

      <section aria-label="Photo and observation" className="space-y-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5">
        <PhotoInput label={serious ? 'Photo of the problem (please add one)' : 'Photo (recommended)'} kind="defect" value={photos} onChange={(p) => set({ photos: p })} />
        <textarea className="min-h-20 w-full rounded-xl border border-slate-300 p-3" placeholder="What did you observe? (e.g. dots on the 3 corner pieces since morning)"
          aria-label="Observation" value={note} onChange={(e) => set({ note: e.target.value })} />
      </section>

    </>);
}
