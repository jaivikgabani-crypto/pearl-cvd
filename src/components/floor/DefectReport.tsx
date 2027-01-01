'use client';
// Defect report (owner 14-12-2026: "the defect report page appears when the operator or supervisor finds defects and needs to report it,
// not always when taking a reading"). Opened from the reading form or the machine screen when something is seen: what (dots, inclusion,
// cloud, crack, poly, moved, over heat, dull) and on how many pieces, which pieces on the holder, machine events, a photo, what was
// observed and the plan. Saved as 'defect.report'; the owner's run page shows it with the readings.
import { useState } from 'react';
import DraftBar from '@/components/DraftBar';
import HolderGrid, { type HolderCell } from '@/components/HolderGrid';
import PhotoInput from '@/components/PhotoInput';
import { usePinGate } from '@/components/SignOff';
import { Swap } from '@/components/ui';
import { act, type Machine } from '@/lib/floor';
import { useDraftState } from '@/lib/drafts';
import { defectLabel, isSerious, layoutVer, type PieceState, pieceStates, placeCells, tagOf, tagText, verKey } from '@/lib/layout';
import { ackFor, announce } from '@/lib/saved';
import { uuid } from '@/lib/outbox';
import type { PhotoRef } from '@/lib/photos';
import { EVENTS, ISSUES } from '@/lib/runInsight';
import { isOwner } from '@/lib/desk';
import { useSession } from '@/lib/session';
import { useDefectTypes } from '@/lib/useDefectTypes';
import AddDefectType from './AddDefectType';
import PlanPicker from './PlanPicker';
import { NO_PLAN, type Plan, planGap, planPayload } from '@/lib/shiftHandover';

// owner 14-12-2026: per defect, tap the pieces on the holder that have it; the count is the number of pieces tapped.
// pieces: defect key → cell numbers (a key with [] is switched on but nothing tapped yet). Without a holder map the count is set with − / +.
export type Defect = { defects: Record<string, number>; pieces: Record<string, number[]>; cells: number[]; events: string[]; photos: PhotoRef[]; note: string };
export const NO_DEFECT: Defect = { defects: {}, pieces: {}, cells: [], events: [], photos: [], note: '' };
export const defectEmpty = (d: Defect) => !Object.values(d.defects).some((n) => n > 0) && !Object.keys(d.pieces).length && !d.events.length && !d.note.trim();
/** what the report holds, by name, for the badge on the reading form (owner 19-12-2026): "Arcing", "Dots, Cloud" … */
export const defectNames = (d: Defect) => [...ISSUES.filter((i) => (d.defects[i.key] ?? 0) > 0 || d.pieces[i.key]).map((i) => i.label), ...EVENTS.filter((e) => d.events.includes(e.key)).map((e) => e.label)];
/** the label of a defect that is switched on with no piece tapped on the holder yet, or null */
export const defectGap = (m: Machine, d: Defect) => (m.batch?.cells?.length ? ISSUES.find((i) => d.pieces[i.key] && !d.pieces[i.key].length)?.label ?? null : null);
/** the defect.report payload; no plan when it is reported with a reading (the reading saves it) */
export const defectPayload = (m: Machine, d: Defect, plan?: Plan) => ({ report_id: uuid(), machine_id: m.id, layout_version: layoutVer(m.batch),
  defects: Object.fromEntries(Object.entries(d.defects).filter(([, n]) => n > 0)), cells: d.cells,
  defect_cells: Object.fromEntries(Object.entries(d.pieces).filter(([, c]) => c.length).map(([k, c]) => [k, [...c].sort((a, b) => a - b)])), events: d.events, note: d.note.trim() || null,
  ...(plan?.items.length ? planPayload(plan) : { plan: null, plan_hours: null, plans: [] }), photos: d.photos });

/** the form keeps the holder it was opened with (0153): if the numbers change meanwhile, what was tapped still means the same pieces and the
 *  server puts it on them. New reports of others still show. */
export function useSameHolder(m: Machine): Machine { const [batch] = useState(m.batch); return batch && m.batch?.id === batch.id ? { ...m, batch } : m; }
/** what is typed is kept on this phone until it is saved (owner 23-12-2026) */
export const defectDraft = (m: Machine) => verKey(`defect:${m.cycle?.id ?? m.id}`, m.batch);

export default function DefectReport({ m: live, done }: { m: Machine; done: () => void }) {
  const m = useSameHolder(live); const DK = defectDraft(m);
  const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const [d, setD] = useDraftState<Defect>(DK, 'defect', NO_DEFECT);
  const [plan, setPlan] = useDraftState<Plan>(DK, 'plans', NO_PLAN); const [saving, setSaving] = useState(false); const [err, setErr] = useState('');
  if (!person) return null;
  const save = () => {
    if (defectEmpty(d)) { setErr('Tap what you saw, or write what you observed.'); return; }
    const gap = defectGap(m, d); if (gap) { setErr(`Tap the pieces with ${gap} on the holder.`); return; }
    const pg = planGap(plan.items); if (pg) { setErr(pg); return; }
    setErr('');
    gate(`Report defect ${m.code}`, async () => {
      setSaving(true); try {
      const p = defectPayload(m, d, plan); await act('defect.report', p, person.id, undefined, null, { draft: DK });
      const ack = ackFor('defect.report', p); if (ack) announce({ ...ack, head: `Marked for ${m.code}` });
      done();
      } finally { setSaving(false); }
    });
  };
  return (
    <div className="space-y-4">
      <DraftBar draft={DK} />
      <p className="text-sm text-slate-600">Report what you see on {m.code}. The owner and supervisor see it on the machine&apos;s run page.</p>
      <DefectFields m={m} value={d} onChange={setD} />
      {m.state === 'operational' && <PlanPicker m={{ ...m, handover: null }} value={plan} onChange={setPlan} title="What next?" />}
      {err && <p className="text-sm font-medium text-red-700" role="alert">{err}</p>}
      <button disabled={saving} onClick={save} className="h-14 w-full rounded-2xl btn-liquid text-lg font-semibold disabled:opacity-50"><Swap on={saving} busy="Saving…">Report · sign with PIN</Swap></button>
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
  useDefectTypes();   // the Admin's list (0208)
  const { person, boot } = useSession(); const mayAdd = person?.role === 'admin' || isOwner(person, boot);
  const offered = ISSUES.filter((i) => (i.active && !i.replaced_by) || on(i.key));   // and what this form already holds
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
  const active = ISSUES.find((i) => i.key === pick); const states = pieceStates(m.cycle); const [hint, setHint] = useState(false);
  // on the holder: solid with ✓ = tapped now, light with a short code = already reported in this cycle
  const holder = map ? placeCells(layout, m.batch!) : null; const old = (c: { id?: string }): PieceState | undefined => (c.id ? states.get(c.id) : undefined);
  const tiles: HolderCell[] = (holder?.cells ?? []).map((c) => {
    const has = Object.keys(pieces).filter((k) => pieces[k].includes(c.cell_no)); const mine = !!pick && has.includes(pick); const was = old(c)?.now ?? [];
    const lead = mine ? pick! : has.find(isSerious) ?? has[0]; const base = { row: c.row, col: c.col, x: c.x, y: c.y, no: c.cell_no, pressed: mine };
    const said = [...has.map((k) => `${defectLabel(k)} tapped now`), ...was.map((k) => `${defectLabel(k)} already reported`)].join(', ');
    return { ...base, aria: `Cell ${c.cell_no}${said ? `: ${said}` : ''}`, tag: lead ? `✓${tagOf(lead)}${has.length > 1 ? `+${has.length - 1}` : ''}` : was.length ? tagText(was) : null,
      piece: true, look: lead ? (isSerious(lead) ? 'newRed' : 'newAmber') : old(c)?.tone ?? 'empty' };
  });
  const again = pick ? (holder?.cells ?? []).filter((c) => old(c)?.now.includes(pick)).map((c) => c.cell_no) : [];

  return (
    <>
      <section aria-label="What do you see" className="space-y-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5">
        <h3 className="font-semibold">What do you see?</h3>
        {map && <p className="text-xs text-slate-600">Tap a defect, then tap the pieces that have it on the holder below. Tap it again to remove it.</p>}
        <ul className="grid grid-cols-2 gap-2">
          {offered.map((i) => { const isOn = on(i.key), cur = map && pick === i.key;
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
        {mayAdd && <AddDefectType />}
      </section>

      {map && holder && <section aria-label="Which pieces" className="space-y-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5">
        <h3 className="font-semibold">{active ? <>Tap the pieces with <span className={active.serious ? 'text-red-700' : 'text-amber-800'}>{active.label}</span></> : 'Which pieces'}</h3>
        {Object.keys(pieces).length > 0 && <div className="flex flex-wrap gap-1.5">{ISSUES.filter((i) => i.key in pieces).map((i) =>
          <button key={i.key} type="button" aria-pressed={pick === i.key} onClick={() => setPick(i.key)}
            className={`min-h-11 rounded-full px-3 text-xs font-semibold ring-1 ring-inset ${pick === i.key ? (i.serious ? 'bg-red-600 text-white ring-red-600' : 'bg-amber-500 text-slate-950 ring-amber-500') : 'text-slate-700 ring-slate-300'}`}>
            {i.label} · {pieces[i.key].length}</button>)}</div>}
        <HolderGrid D={holder.D} known={holder.known} size={holder.size} cells={tiles} label="Holder" className="mx-auto w-full max-w-[420px]" onTap={() => setHint(!pick)}
          pickDrag={pick ? { picked: pieces[pick] ?? [], set: (nos) => setPieces({ ...pieces, [pick]: nos }) } : undefined} />
        {pick && <p className="text-center text-xs text-slate-600">Tap a piece, or drag across several.</p>}
        {hint && !pick && <p role="status" className="text-sm font-medium text-amber-800">Tap the defect above first, then its pieces.</p>}
        {again.length > 0 && <p className="text-sm text-slate-700"><b>{active!.label}</b> is already reported on {again.join(', ')}. Tap a piece again only if you see it again.</p>}
        {[...states.values()].some((x) => x.now.length) && <p className="text-xs text-slate-600">Solid with ✓ = tapped now. Light with a code = already reported in this cycle: {[...new Set([...states.values()].flatMap((x) => x.now))].map((k) => `${tagOf(k)} ${defectLabel(k).toLowerCase()}`).join(', ')}.</p>}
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
