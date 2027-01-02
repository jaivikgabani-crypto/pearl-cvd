'use client';
// The Filters pill of /stock and its sheet (02-01-2027): state, box, machine, weight / height / size, idle, no weight and the order. The picks
// that are on show as chips beside the pill, one tap each to take off.
import { type Dispatch, type SetStateAction, useState } from 'react';
import RangeSlider from '@/components/RangeSlider';
import { Button } from '@/components/ui';
import Sheet from '@/components/ui/Sheet';
import { boxTitle } from '@/lib/boxRole';
import type { Box } from '@/lib/boxView';
import { MACHINES, NO_BOX, SORTS } from '@/lib/stockFilter';
import { VIEWS } from '@/lib/stockTower';

const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';
const MEAS = [['w', 'Carat', 'ct'], ['h', 'Height', 'mm'], ['l', 'Length', 'mm'], ['d', 'Width', 'mm']] as const;

export default function StockFilters({ tab, status, setStatus, statuses, countOf, band, setBand, bands, colors, f, setF, ranges, boxes, results, clear }: {
  tab: string; status: string; setStatus: (v: string) => void; statuses: string[]; countOf: (s: string) => string; band: string; setBand: (v: string) => void;
  bands: { id: string; label: string }[]; colors: { id: string; code: string }[]; f: Record<string, string>; setF: Dispatch<SetStateAction<Record<string, string>>>;
  ranges: Record<string, (number | null)[] | null>; boxes: Box[]; results: number; clear: () => void }) {
  const [open, setOpen] = useState(false); const [measures, setMeasures] = useState<string[]>([]);
  const pieces = tab !== 'packets'; const stock = tab === 'seed' || tab === 'block';
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v })); const view = f.view ?? '';
  const boxName = (no: string) => { if (no === NO_BOX) return 'No box'; const b = boxes.find((x) => x.box_no === no); return b ? `${boxTitle(b)} · ${no}` : no; };
  const on: [string, () => void][] = [
    ...(pieces && view ? [[view === 'away' ? 'At laser or polish' : view === 'old60' ? 'Idle over 60 days' : VIEWS.find(([v]) => v === view)?.[1] ?? view, () => { setStatus('available'); }] as [string, () => void]]
      : pieces && status !== 'available' && status !== 'all' ? [[`State: ${status.replace('_', ' ')}`, () => setStatus('available')] as [string, () => void]] : []),
    ...(f.box ? [[boxName(f.box), () => set('box', '')] as [string, () => void]] : []),
    ...(f.machine ? [[`Machine ${f.machine}`, () => set('machine', '')] as [string, () => void]] : []),
    ...(pieces && band ? [[`Size: ${bands.find((b) => b.id === band)?.label ?? ''}`, () => setBand('')] as [string, () => void]] : []),
    ...(pieces ? MEAS.filter(([k]) => f[`${k}min`] || f[`${k}max`]).map(([k, l, u]) => [`${l} ${f[`${k}min`] || '…'}–${f[`${k}max`] || '…'} ${u}`, () => setF((x) => ({ ...x, [`${k}min`]: '', [`${k}max`]: '' }))] as [string, () => void]) : []),
    ...(pieces && f.color ? [[`Colour: ${colors.find((c) => c.id === f.color)?.code ?? ''}`, () => set('color', '')] as [string, () => void]] : []),
    ...(pieces && f.noweight ? [['No weight', () => set('noweight', '')] as [string, () => void]] : []),
    ...(pieces && f.sort ? [[`Sort: ${SORTS.find(([v]) => v === f.sort)?.[1]}`, () => set('sort', '')] as [string, () => void]] : []),
  ];
  const toggle = (k: string) => setMeasures((ms) => { if (ms.includes(k) || f[`${k}min`] || f[`${k}max`]) { setF((x) => ({ ...x, [`${k}min`]: '', [`${k}max`]: '' })); return ms.filter((m) => m !== k); } return [...ms, k]; });
  const pill = (picked: boolean) => `h-11 rounded-full px-4 text-sm font-semibold ${picked ? 'ui-picked' : 'bg-white text-slate-700 ring-1 ring-inset ring-slate-300'}`;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={() => setOpen(true)} aria-expanded={open} className={pill(open || on.length > 0)}>Filters{on.length ? ` (${on.length})` : ''}</button>
        {on.map(([l, off]) => <button key={l} type="button" onClick={off} className="h-11 rounded-full bg-slate-500/10 px-3 text-sm font-medium text-slate-900" aria-label={`Remove filter ${l}`}>{l} ✕</button>)}
        {on.length > 0 && <button type="button" onClick={() => { clear(); setMeasures([]); }} className="h-11 px-2 text-sm text-slate-600 underline">Clear all</button>}
      </div>
      {open && <Sheet label="Filters" title="Filters" close={() => setOpen(false)} footer={<Button big onClick={() => setOpen(false)}>Show {results} result{results === 1 ? '' : 's'}</Button>}>
        <section aria-label="Filter choices" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {pieces && <label className="text-sm font-medium">Location / State<select className={`${input} mt-1`} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">{statuses.map((x) => <option key={x} value={x}>{x.replace('_', ' ')}{countOf(x)}</option>)}</select></label>}
          <label className="text-sm font-medium">Box<select className={`${input} mt-1`} value={f.box ?? ''} onChange={(e) => set('box', e.target.value)} aria-label="Box"><option value="">All boxes</option>{boxes.map((b) => <option key={b.id} value={b.box_no}>{boxName(b.box_no)}</option>)}<option value={NO_BOX}>No box</option></select></label>
          <label className="text-sm font-medium">Machine<select className={`${input} mt-1`} value={f.machine ?? ''} onChange={(e) => set('machine', e.target.value)} aria-label="Machine"><option value="">All machines</option>{MACHINES.map((m) => <option key={m} value={m}>{m}</option>)}</select></label>
          {stock && <label className="text-sm font-medium">Size<select className={`${input} mt-1`} value={band} onChange={(e) => setBand(e.target.value)} aria-label="Size"><option value="">All sizes</option>{bands.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></label>}
          {stock && <label className="text-sm font-medium">Colour<select className={`${input} mt-1`} value={f.color ?? ''} onChange={(e) => set('color', e.target.value)} aria-label="Colour"><option value="">All</option>{colors.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</select></label>}
          {pieces && <div className="space-y-2 sm:col-span-2">
            <div className="text-sm font-medium">Weight, height, size</div>
            <div className="flex flex-wrap gap-2">{MEAS.map(([k, label]) => { const picked = measures.includes(k) || !!(f[`${k}min`] || f[`${k}max`]);
              return <button key={k} type="button" onClick={() => toggle(k)} aria-pressed={picked} className={pill(picked)}>{label}</button>; })}</div>
            {MEAS.filter(([k]) => measures.includes(k) || f[`${k}min`] || f[`${k}max`]).map(([k, label, unit]) => { const stops = (ranges[k] ?? []).filter((x): x is number => x != null).map(Number);
              return <div key={k}><div className="mb-1 text-sm font-semibold">{label}</div>{stops.length ? <RangeSlider label={label} unit={unit} stops={stops} from={f[`${k}min`] ?? ''} to={f[`${k}max`] ?? ''} onChange={(lo, hi) => setF((x) => ({ ...x, [`${k}min`]: lo, [`${k}max`]: hi }))} />
                : <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">No {label.toLowerCase()} values in this stock.</p>}</div>; })}
          </div>}
          {pieces && <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="button" aria-pressed={view === 'old60'} onClick={() => { const was = view === 'old60'; setStatus('available'); if (!was) set('view', 'old60'); }} className={pill(view === 'old60')}>Idle over 60 days</button>
            <button type="button" aria-pressed={!!f.noweight} onClick={() => set('noweight', f.noweight ? '' : '1')} className={pill(!!f.noweight)}>No weight</button>
          </div>}
          {pieces && <div className="sm:col-span-2"><div className="mb-1 text-sm font-medium">Sort</div><div className="flex flex-wrap gap-2" role="group" aria-label="Sort">{SORTS.map(([v, l]) =>
            <button key={l} type="button" aria-pressed={(f.sort ?? '') === v} onClick={() => set('sort', v)} className={pill((f.sort ?? '') === v)}>{l}</button>)}</div></div>}
        </section>
      </Sheet>}
    </div>);
}
