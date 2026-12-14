'use client';
import Link from 'next/link';
import { useState } from 'react';
import { BatchName, Pill } from '@/components/ui';
import { type Cell, fmtHours, hoursSince, type Machine, readingAge } from '@/lib/floor';
import { batchTag } from '@/lib/batchName';
import { usePlotUrls } from '@/lib/plots';
import { useKept } from '@/lib/keep';

/** Average height (mm) of the pieces now in the machine: this cycle's start heights, else the heights at loading. */
export function avgHeight(m: Machine): number | null {
  const hs = m.cycle?.start_heights ? Object.values(m.cycle.start_heights) : (m.batch?.cells ?? []).map((c) => c.start_height);
  const v = hs.filter((x): x is number => x != null).map(Number);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
}

/** The holder layout as dots — shown when a batch has no plotting photo yet. */
export function LayoutDots({ cells }: { cells: Cell[] }) {
  if (!cells.length) return <span className="text-sm text-slate-500">No photo</span>;
  const maxR = Math.max(...cells.map((c) => c.row)), maxC = Math.max(...cells.map((c) => c.col)), minR = Math.min(...cells.map((c) => c.row)), minC = Math.min(...cells.map((c) => c.col));
  return (
    <svg viewBox={`${minC - 1} ${minR - 1} ${maxC - minC + 2} ${maxR - minR + 2}`} className="h-full w-full p-3" aria-hidden>
      {cells.map((c) => <circle key={c.cell_no} cx={c.col} cy={c.row} r={0.38} className={c.piece_type === 'block' ? 'fill-violet-400' : 'fill-sky-400'} />)}
    </svg>);
}

/** Plotting photo, or the layout dots if there is none or it cannot be loaded (e.g. not uploaded yet from the phone). */
function CardPhoto({ src, m }: { src?: string; m: Machine }) {
  const [bad, setBad] = useState<string | null>(null);
  if (!src || bad === src) return <LayoutDots cells={m.batch?.cells ?? []} />;
  // eslint-disable-next-line @next/next/no-img-element -- signed / local photo
  return <img src={src} alt={`Plotting photo ${m.code}`} className="h-full w-full object-cover" onError={() => setBad(src)} />;
}

/** Growing batches (owner 02-12-2026): a grid of photo cards — plotting photo with the key details written under it.
 *  Tapping a card opens the batch details (not the load/start screen). From the board data, so it works offline. */
export default function GrowingBatches({ machines, now }: { machines: Machine[]; now: number }) {
  const [q, setQ] = useKept('growing.q', '');   // kept for Back (owner 14-12-2026)
  const t = q.trim().toLowerCase();
  const all = machines.filter((m) => m.batch);
  const sorted = all.filter((m) => !t || [m.code, m.batch!.batch_no, m.cycle?.run_no].some((x) => (x ?? '').toLowerCase().includes(t)))
    .sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
  const plots = usePlotUrls(all.map((m) => m.cycle?.id));
  const running = sorted.filter((m) => m.state === 'operational' && m.cycle); const waiting = sorted.filter((m) => !(m.state === 'operational' && m.cycle));
  const card = (m: Machine) => {
    const run = m.state === 'operational' && !!m.cycle; const { h: read, none } = readingAge(m, now); const late = run && (read == null || read > 4);
    const h = avgHeight(m); const src = m.cycle ? plots[m.cycle.id] : undefined;
    return (
      <li key={m.id}>
        <Link href={`/batch?id=${m.batch!.id}`} aria-label={`Batch ${m.batch!.batch_no ?? m.code}`}
          className="block overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/5 active:scale-[0.99]">
          <div className="relative flex aspect-[4/3] items-center justify-center bg-slate-100">
            <CardPhoto src={src} m={m} />
            <span className="absolute left-2 top-2 rounded-lg bg-white/90 px-2 py-0.5 text-sm font-bold shadow-sm">{m.code}</span>
            <span className="absolute right-2 top-2"><Pill tone={run ? 'green' : m.state === 'loaded' ? 'violet' : 'neutral'}>{run ? `Cycle ${m.cycle!.cycle_no}` : m.state === 'loaded' ? 'Loaded' : 'Between cycles'}</Pill></span>
          </div>
          <div className="space-y-0.5 p-3">
            <p className="flex min-w-0 items-baseline gap-2"><BatchName machine={m.code} run={batchTag(m.batch, m.code)?.run ?? m.cycle?.run_no ?? m.batch!.last_cycle?.run_no} asTitle /><span className="truncate text-xs text-slate-500">{m.batch!.batch_no ?? 'New batch'}</span></p>
            <p className="text-sm text-slate-600"><b className="text-slate-900">{m.batch!.total_pieces || m.batch!.cells.length}</b> pcs{h != null && <> · <b className="text-slate-900">{h.toFixed(2)}</b> mm</>}</p>
            <p className={`truncate text-xs ${late ? 'font-semibold text-red-700' : 'text-slate-500'}`}>
              {run ? `${fmtHours(hoursSince(m.cycle!.start_at, now))} growing · ${none ? 'no reading yet' : `read ${fmtHours(read)} ago`}` : `${m.batch!.cycles_done} cycle${m.batch!.cycles_done === 1 ? '' : 's'} done`}</p>
          </div>
        </Link>
      </li>);
  };
  const grid = 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4';
  return (
    <div className="space-y-5">
      <div className="under-bar lg-bar sticky z-30 -mx-4 px-4 py-2 lg:mx-0 lg:rounded-2xl lg:px-2"><label className="relative block">
        <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 fill-none stroke-slate-400 stroke-2" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input className="h-12 w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search growing batches" />
      </label></div>
      {!sorted.length && <p className="text-slate-500">{t ? `Nothing found for “${q}”.` : 'No batch on any machine.'}</p>}
      {running.length > 0 && <section><h2 className="mb-2 px-1 text-[15px] font-semibold text-slate-700">Growing now ({running.length})</h2>
        <ul className={grid}>{running.map(card)}</ul></section>}
      {waiting.length > 0 && <section><h2 className="mb-2 px-1 text-[15px] font-semibold text-slate-700">Between cycles ({waiting.length})</h2>
        <ul className={grid}>{waiting.map(card)}</ul></section>}
    </div>
  );
}
