'use client';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { hhmm } from '@/lib/floor';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

/* eslint-disable @typescript-eslint/no-explicit-any -- batch_result returns a nested report */
const d = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: '2-digit' }) : '');
const t = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase() : '');
const n2 = (v: unknown, unit = '') => (v == null || v === '' ? '' : `${Number(v).toFixed(2)}${unit}`);

/** Result Data sheet (owner 02-12-2026): one column per run, worked out from the app — plus the final-height drawing. Printable. */
function ResultInner() {
  const q = useSearchParams().get('q') ?? ''; const { online } = useSession();
  const [r, setR] = useState<any>(undefined); const [err, setErr] = useState<string | null>(null); const [sel, setSel] = useState(0);
  useEffect(() => {
    if (!online || !q) return;
    void supabase().rpc('batch_result', { p_q: q }).then(({ data, error }) => { if (error) setErr(error.message); else { setR(data); setSel(Math.max(0, ((data as any)?.cycles?.length ?? 1) - 1)); } });
  }, [q, online]);
  if (!online) return <p className="p-6">The result sheet needs internet.</p>;
  if (err) return <p className="p-6 text-red-600">{err}</p>;
  if (r === undefined) return <p className="p-6 text-slate-500">Loading {q}…</p>;
  if (r === null) return <p className="p-6">No batch found for <b>{q}</b>.</p>;
  const cyc: any[] = r.cycles;
  const cols = cyc.map((_, i) => (i === 0 ? 'Main run' : `Re growth ${i}`));
  const rows: [string, (c: any) => string][] = [
    ['Start date', (c) => d(c.start_at)], ['Start time', (c) => t(c.start_at)], ['Approved by', (c) => c.started_by ?? ''],
    ['Close date', (c) => d(c.end_at)], ['Close time', (c) => t(c.end_at)], ['Approved by', (c) => c.ended_by ?? ''],
    ['Top moly', () => r.moly_stacking_text ?? ''], ['Moly dia', () => r.moly_dia ?? ''], ['Moly height', () => r.moly_height ?? ''],
    ['Initial wt.', (c) => n2(c.initial_wt, ' ct')], ['Avg initial Hg', (c) => n2(c.avg_initial_hg)], ['Avg final Hg', (c) => n2(c.avg_final_hg)],
    ['Avg growth Hg', (c) => n2(c.avg_growth_hg)], ['Total run hrs', (c) => (c.run_hours != null ? hhmm(Number(c.run_hours)) : '')],
    ['Growth rate', (c) => n2(c.growth_rate)], ['Final wt.', (c) => n2(c.final_wt, ' ct')], ['Total pcs', () => String(r.total_pieces ?? '')], ['Hold pcs', (c) => (c.hold_pcs ? String(c.hold_pcs) : '—')], ['Add pcs', (c) => (c.add_pcs ? String(c.add_pcs) : '—')],
    ['Run pcs', (c) => (c.run_pcs ? String(c.run_pcs) : '')], ['Result', (c) => [c.end_reason, c.chocolate_no].filter(Boolean).join(' · ')],
  ];
  const c = cyc[sel]; const cells: any[] = r.cells;
  const maxR = Math.max(...cells.map((x) => x.row), 1), maxC = Math.max(...cells.map((x) => x.col), 1), minR = Math.min(...cells.map((x) => x.row)), minC = Math.min(...cells.map((x) => x.col));
  const fin = (id: string) => c?.heights?.[id]?.[1];
  const finals = cells.map((x) => fin(x.id)).filter((v) => v != null).map(Number);
  const lo = Math.min(...finals), hi = Math.max(...finals);
  return (
    <main className="mx-auto max-w-6xl space-y-4 p-3 sm:p-4 print:p-0">
      <style>{'@media print { header, nav, .no-print { display: none !important } @page { size: A4 landscape; margin: 8mm } main { max-width: none !important } }'}</style>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h1 className="mr-auto text-xl font-bold">Result data · {r.batch_no}</h1>
        <button onClick={() => window.print()} className="no-print h-11 rounded-xl bg-slate-900 px-4 font-semibold text-white">Print</button>
      </div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-2xl bg-white p-3 text-sm shadow-sm sm:grid-cols-4">
        <span><span className="text-slate-500">Run no </span><b>{cyc[0]?.run_no ?? '—'}</b></span>
        <span><span className="text-slate-500">Seed size &amp; qty </span><b>{r.seed_size ?? '—'} · {r.total_pieces}</b></span>
        <span><span className="text-slate-500">Seed make </span><b>{r.seed_make ?? '—'}</b></span>
        <span><span className="text-slate-500">Purpose / recipe </span><b>{r.recipe ?? '—'}{r.separation ? ` · ${r.separation === 'side_dlc' ? 'Side DLC' : 'All separate'}` : ''}</b></span>
      </div>
      <div className="overflow-x-auto rounded-2xl bg-white shadow-sm">
        <table className="min-w-full border-collapse text-sm">
          <thead><tr className="bg-slate-100 text-left">
            <th className="sticky left-0 w-8 bg-slate-100 px-2 py-2 text-xs">S No</th><th className="sticky left-8 bg-slate-100 px-2">Description</th>
            {cols.map((h, i) => <th key={h} className={`whitespace-nowrap px-3 ${i === sel ? 'text-sky-700' : ''}`}><button className="no-print font-semibold underline-offset-2 hover:underline" onClick={() => setSel(i)}>{h}</button><span className="hidden print:inline">{h}</span></th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">{rows.map(([label, f], i) => (
            <tr key={i}><td className="sticky left-0 bg-white px-2 py-1.5 text-xs text-slate-400">{i + 1}</td><td className="sticky left-8 whitespace-nowrap bg-white px-2 font-medium">{label}</td>
              {cyc.map((cc, j) => <td key={j} className={`whitespace-nowrap px-3 tabular-nums ${j === sel ? 'bg-sky-50/60' : ''}`}>{f(cc)}</td>)}</tr>))}</tbody>
        </table>
      </div>
      {c && finals.length > 0 && (
        <section className="rounded-2xl bg-white p-3 shadow-sm print:break-inside-avoid">
          <h2 className="mb-2 font-bold">Final heights · {cols[sel]}</h2>
          <div className="flex flex-wrap items-start gap-6">
            <div><p className="text-center text-[11px] font-bold text-slate-500">(L) LOWER</p>
            <div className="grid gap-0.5" style={{ gridTemplateColumns: `repeat(${maxC - minC + 1}, minmax(2.6rem, 1fr))` }} aria-label="Final heights">
              {Array.from({ length: (maxR - minR + 1) * (maxC - minC + 1) }, (_, k) => {
                const row = minR + Math.floor(k / (maxC - minC + 1)), col = minC + (k % (maxC - minC + 1));
                const cell = cells.find((x) => x.row === row && x.col === col); const v = cell ? fin(cell.id) : null;
                const tone = v == null || hi <= lo ? 0.5 : (Number(v) - lo) / (hi - lo);
                return cell ? <div key={k} title={`Cell ${cell.cell_no}`} className="flex h-10 items-center justify-center rounded border border-slate-300 text-xs font-semibold tabular-nums"
                  style={{ background: v == null ? '#f1f5f9' : `hsl(199, 89%, ${92 - tone * 30}%)` }}>{v != null ? Number(v).toFixed(2) : '—'}</div> : <div key={k} />;
              })}
            </div>
            <p className="text-center text-[11px] font-bold text-slate-500">(F) FRONT</p></div>
            <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-1 text-sm">
              <dt className="text-slate-500">I.H</dt><dd className="font-semibold">{n2(c.avg_initial_hg, ' mm')}</dd>
              <dt className="text-slate-500">F.H</dt><dd className="font-semibold">{n2(c.avg_final_hg, ' mm')}</dd>
              <dt className="text-slate-500">G.H</dt><dd className="font-semibold">{n2(c.avg_growth_hg, ' mm')}</dd>
              <dt className="text-slate-500">G.R</dt><dd className="font-semibold">{n2(c.growth_rate, ' µm/h')}</dd>
              <dt className="text-slate-500">T.W</dt><dd className="font-semibold">{n2(c.final_wt, ' ct')}</dd>
              <dt className="text-slate-500">T.H</dt><dd className="font-semibold">{c.run_hours != null ? `${hhmm(Number(c.run_hours))} h` : ''}</dd>
              <dt className="text-slate-500">Max / min</dt><dd className="font-semibold">{n2(c.max_rate)} / {n2(c.min_rate)}</dd>
            </dl>
          </div>
        </section>)}
    </main>
  );
}
export default function ResultPage() { return <Suspense fallback={<p className="p-6 text-slate-500">Loading…</p>}><ResultInner /></Suspense>; }
