'use client';
// The one slim line over the feed (owner 31-12-2026): the stage, the hours once, the estimated lot height and the alerts.
// Treatment and Growth are told apart only when there were treatment hours. A tap on the estimate shows how it was worked out.
import { useState } from 'react';
import { type Estimate, hm, type RateRun } from '@/lib/runEstimate';

export default function VitalStrip({ stage, hours, treatment, plc, est, source, ok, text, count }: {
  stage: string; /** growth hours */ hours: number | null; treatment: number; /** the hours are the machine's own */ plc: boolean;
  est: Estimate<RateRun> | null; /** the cycle the rate came from, named */ source: string; ok: boolean; text: string; /** alerts and defects together */ count: number }) {
  const [open, setOpen] = useState(false);
  // each part ends with its own dot, so a narrow phone never starts a line with one; the stage is named once
  const parts = treatment > 0 ? [`Treatment ${hm(treatment)}`, `Growth ${hours !== null ? hm(hours) : '—'}`] : [stage, hours !== null ? hm(hours) : '—'];
  return <div aria-label="Run health" className="surface px-2.5 py-0.5 print:hidden">
    <div className="flex min-h-11 items-center gap-2 tabular-nums text-slate-900">
      <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1 text-[12.5px] leading-tight">
        {parts.map((x, i) => <span key={x} className="whitespace-nowrap">{i === 0 ? <b className="font-semibold">{x}</b> : x}{(i < parts.length - 1 || est) && ' ·'}</span>)}
        {est && <button type="button" aria-expanded={open} onClick={() => setOpen((x) => !x)} className="press min-h-11 whitespace-nowrap font-semibold underline decoration-dotted underline-offset-4"><span className="text-[12.5px]">Est. {est.mm.toFixed(2)} mm @ {est.rate.toFixed(1)} µm/h</span></button>}
      </p>
      <span role="status" aria-label={text} title={text} className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-semibold ${ok ? 'bg-emerald-500/10 text-emerald-800' : 'bg-red-500/10 text-red-800'}`}>{ok ? 'Clean' : `⚠ ${count}`}</span>
    </div>
    {open && est && <p data-breakdown className="pb-1.5 text-xs tabular-nums text-slate-600">{est.startMm.toFixed(2)} mm start + {hm(est.hours)} growth{plc ? ' (machine log)' : ''} × {est.rate.toFixed(1)} µm/h (from {source})</p>}
  </div>;
}
