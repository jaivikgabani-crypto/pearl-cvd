'use client';
// The plan for the run (owner 24-12-2026, first version 14-12-2026): one tap each. "Continue running" is the usual answer and is ticked by itself;
// a shut-down time, a value to change, pieces to watch or a maintenance check stay on for the next shift until they are done (lib/shiftHandover).
import { useEffect, useState } from 'react';
import HolderGrid from '@/components/HolderGrid';
import { uuid } from '@/lib/outbox';
import type { Machine } from '@/lib/floor';
import { byLine, CHECKS, cellNos, clock, countdown, dueText, NO_PLAN, nextAt, type Plan, PLAN_CHIPS, PLAN_PARAMS, type PlanItem, type PlanKind, planLabel, WATCH } from '@/lib/shiftHandover';
import { placeCells } from '@/lib/layout';
import { useNumKeys } from '@/lib/numkeys';

const chip = (on: boolean, wide = false) => `min-h-11 rounded-full px-3.5 text-sm font-semibold ring-1 ring-inset ${wide ? 'grow' : ''} ${on ? 'ui-picked' : 'bg-white text-slate-800 ring-slate-300'}`;
const box = 'h-11 rounded-xl border border-slate-300 bg-white px-2 text-center text-base tabular-nums';

export default function PlanPicker({ m, value, onChange, title = 'Plan' }: { m: Machine; value: Plan; onChange: (p: Plan) => void; title?: string }) {
  const nk = useNumKeys(); const [now, setNow] = useState(() => Date.now()); const [grid, setGrid] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const open = m.handover?.plans ?? []; const of = (k: PlanKind) => value.items.find((p) => p.kind === k); const nos = cellNos(m.batch?.cells);
  const put = (p: PlanItem) => onChange({ ...value, items: value.items.some((x) => x.id === p.id) ? value.items.map((x) => (x.id === p.id ? p : x)) : [...value.items, p] });
  const toggle = (k: PlanKind) => { const p = of(k); if (p) onChange({ ...value, items: value.items.filter((x) => x.kind !== k) }); else put({ id: uuid(), kind: k, data: {} }); };
  const shut = of('shut'), param = of('param'), watch = of('watch'), check = of('check');
  const inH = (h: number) => put({ ...shut!, due_at: new Date(Date.now() + h * 3_600_000).toISOString() });
  const what = (p: PlanItem, w: string) => { const l = p.data?.what ?? []; put({ ...p, data: { ...p.data, what: l.includes(w) ? l.filter((x) => x !== w) : [...l, w] } }); };
  const cells = m.batch?.cells ?? []; const holder = watch && grid && cells.length ? placeCells(cells, m.batch!) : null; const hours = shut?.due_at ? Math.max(0, (Date.parse(shut.due_at) - now) / 3_600_000) : null;
  /** the pieces ticked on the holder, by number: kept as cell ids, so a changed layout keeps the same pieces (0153) */
  const watchNos = (holder?.cells ?? []).filter((c) => watch?.data?.cell_ids?.includes(c.id ?? '')).map((c) => c.cell_no);
  const setWatch = (picked: number[]) => { if (!watch) return; const on = new Set(picked); const here = new Set((holder?.cells ?? []).map((c) => c.id));
    const ids = [...(watch.data?.cell_ids ?? []).filter((i) => !here.has(i)), ...(holder?.cells ?? []).filter((c) => c.id && on.has(c.cell_no)).map((c) => c.id!)];
    put({ ...watch, data: { ...watch.data, cell_ids: ids, cells: ids.map((i) => nos.get(i)).filter((x): x is number => x != null).sort((a, b) => a - b) } }); };
  const note = (p: PlanItem, ph: string) => <input className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base" placeholder={ph} aria-label={ph} value={p.note ?? ''} onChange={(e) => put({ ...p, note: e.target.value })} />;
  return (
    <section aria-label="Plan" className="space-y-2.5 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5">
      <h3 className="font-semibold">{title}</h3>
      {open.length > 0 && <ul aria-label="Plans still on" className="space-y-1.5">{open.map((p) => { const how = value.close[p.id]; const c = p.due_at ? countdown(p.due_at, now) : null;
        const set = (h: 'done' | 'cancelled') => { const x = { ...value.close }; if (x[p.id] === h) delete x[p.id]; else x[p.id] = h; onChange({ ...value, close: x }); };
        return <li key={p.id} className="rounded-xl bg-slate-500/10 px-3 py-2 text-sm">
          <p className={`font-semibold text-slate-900 ${how ? 'line-through' : ''}`}>{planLabel(p, now, nos)}{c && <span className="font-normal"> · {c.t}</span>}</p>
          <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-xs text-slate-600">{how ? (how === 'done' ? 'Marked done with this save' : 'Cancelled with this save') : `Still on · ${byLine(p)}`}</span>
            {p.kind !== 'shut' && <button type="button" aria-pressed={how === 'done'} onClick={() => set('done')} className={`min-h-9 rounded-lg px-3 text-sm font-semibold ${how === 'done' ? 'bg-emerald-700 text-white' : 'text-emerald-800 ring-1 ring-inset ring-emerald-600/40'}`}>Done</button>}
            <button type="button" aria-pressed={how === 'cancelled'} onClick={() => set('cancelled')} className={`min-h-9 rounded-lg px-3 text-sm font-semibold ${how === 'cancelled' ? 'ui-picked' : 'text-slate-700 ring-1 ring-inset ring-slate-300'}`}>Cancel</button></div></li>; })}</ul>}
      <div className="flex flex-wrap gap-2" role="group" aria-label="What next">
        <button type="button" aria-pressed={!value.items.length} onClick={() => onChange({ ...value, items: NO_PLAN.items })} className={`min-h-11 rounded-full px-3.5 text-sm font-semibold ring-1 ring-inset ${!value.items.length ? 'bg-emerald-700 text-white ring-emerald-700' : 'bg-white text-slate-800 ring-slate-300'}`}>{!value.items.length ? '✓ ' : ''}{open.length ? 'Nothing new' : 'Continue running'}</button>
        {PLAN_CHIPS.map((p) => <button key={p.kind} type="button" aria-pressed={!!of(p.kind)} onClick={() => toggle(p.kind)} className={chip(!!of(p.kind))}>{p.label}</button>)}</div>

      {shut && <div aria-label="Shut-down time" className="space-y-2 rounded-xl bg-slate-50 p-2.5">
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">{([[0, 'Now'], [2, '2 h'], [4, '4 h'], [6, '6 h'], [8, '8 h'], [12, '12 h']] as const).map(([h, l]) => <button key={h} type="button" onClick={() => inH(h)} className={`${chip(hours !== null && Math.abs(hours - h) < 0.02, true)} px-2.5`}>{l}</button>)}</div>
        <div className="grid grid-cols-2 gap-2 text-sm font-medium">
          <label className="block">In hours<input {...nk} className={`${box} mt-1 w-full`} aria-label="Shut down in hours" defaultValue="" placeholder="e.g. 30" onChange={(e) => { const h = Number(e.target.value.replace(/[^\d.]/g, '')); if (h > 0) inH(h); }} /></label>
          <label className="block">Or at (factory time)<input type="time" className={`${box} mt-1 w-full`} aria-label="Shut down at" value={shut.due_at && hours !== null && hours < 24 ? clock(shut.due_at) : ''} onChange={(e) => { const at = nextAt(e.target.value); if (at) put({ ...shut, due_at: at }); }} /></label></div>
        <p className="text-sm text-slate-800" role="status">{shut.due_at ? <>Shut down at <b>{dueText(shut.due_at, now)}</b> · {countdown(shut.due_at, now).t}</> : 'Tap the hours, or pick the time.'}</p>
      </div>}
      {param && <div aria-label="Parameter to change" className="space-y-2 rounded-xl bg-slate-50 p-2.5">
        <div className="flex flex-wrap gap-2">{PLAN_PARAMS.map((p) => <button key={p.key} type="button" aria-pressed={param.data?.param === p.key} onClick={() => put({ ...param, data: { param: p.key, to: null } })} className={chip(param.data?.param === p.key)}>{p.label}</button>)}</div>
        {param.data?.param && (() => { const u = PLAN_PARAMS.find((p) => p.key === param.data!.param)!; const last = m.last_reading?.[u.key]; return <label className="flex flex-wrap items-center gap-2 text-sm font-medium">{u.label} to
          <input {...nk} className={`${box} w-28`} aria-label={`New ${u.label}`} value={param.data.to ?? ''} onChange={(e) => { const v = e.target.value.replace(/[^\d.]/g, ''); put({ ...param, data: { ...param.data, to: v === '' ? null : (v as unknown as number) } }); }} />{u.unit}
          {last != null && <span className="font-normal text-slate-600">now {String(last)}</span>}</label>; })()}
        {note(param, 'When or why (optional)')}
      </div>}
      {watch && <div aria-label="Pieces to watch" className="space-y-2 rounded-xl bg-slate-50 p-2.5">
        <div className="flex flex-wrap gap-2">{WATCH.map((w) => <button key={w} type="button" aria-pressed={!!watch.data?.what?.includes(w)} onClick={() => what(watch, w)} className={chip(!!watch.data?.what?.includes(w))}>{w}</button>)}</div>
        {cells.length > 0 && <button type="button" aria-expanded={grid} onClick={() => setGrid((x) => !x)} className="min-h-11 text-sm font-semibold text-slate-900 underline">{watch.data?.cells?.length ? `Pieces ${(watch.data.cells ?? []).join(', ')}` : 'Which pieces? (optional)'} {grid ? '▴' : '▾'}</button>}
        {holder && <HolderGrid D={holder.D} size={holder.size} label="Pieces to watch" className="mx-auto max-w-xs" pickDrag={{ picked: watchNos, set: setWatch }}
          cells={holder.cells.map((c) => { const on = !!watch.data?.cell_ids?.includes(c.id ?? ''); return { row: c.row, col: c.col, x: c.x, y: c.y, no: c.cell_no, piece: true, pressed: on, look: on ? 'newAmber' as const : 'empty' as const, aria: `Piece ${c.cell_no}${on ? ', to watch' : ''}` }; })} />}
        {note(watch, 'Note (optional)')}
      </div>}
      {check && <div aria-label="What to check" className="space-y-2 rounded-xl bg-slate-50 p-2.5">
        <div className="flex flex-wrap gap-2">{CHECKS.map((w) => <button key={w} type="button" aria-pressed={!!check.data?.what?.includes(w)} onClick={() => what(check, w)} className={chip(!!check.data?.what?.includes(w))}>{w}</button>)}</div>
        {note(check, 'Note (optional)')}
      </div>}
    </section>);
}
