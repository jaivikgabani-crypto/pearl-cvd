'use client';
import { usePinGate } from '@/components/SignOff';
import Link from 'next/link';
import BatchHistory from './BatchHistory';
import PhotoView from '@/components/PhotoView';
import { usePlotUrls } from '@/lib/plots';
import { useState } from 'react';
import { act, fmtHours, type Floor, hoursSince, type Machine } from '@/lib/floor';
import { useSession } from '@/lib/session';

export type View = 'overview' | 'checklist' | 'load' | 'start' | 'reading' | 'preprocess' | 'end' | 'photos';
const big = 'flex min-h-16 w-full items-center justify-between rounded-2xl px-5 text-left text-lg font-semibold shadow-sm active:opacity-80';
const fmt = (iso?: string | null) => iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

export default function Overview({ m, floor, go }: { m: Machine; floor: Floor; go: (v: View) => void }) {
  const { person, can } = useSession(); const { gate, pinEl } = usePinGate();
  const plots = usePlotUrls([m.state === 'operational' ? m.cycle?.id : null]); const plot = m.cycle ? plots[m.cycle.id] : undefined;
  const [downReason, setDownReason] = useState(''); const [askDown, setAskDown] = useState(false);
  const nextCycle = (m.batch?.cycles_done ?? 0) + 1;
  // primary actions in the floor order: Cleaning → Load batch → Start → Readings → End
  const actions: { label: string; sub?: string; view: View; primary?: boolean }[] = [];
  if (m.state === 'prep_needed' && can('floor.checklist')) actions.push({ label: 'Cleaning checklist', sub: '8 steps, each signed with PIN', view: 'checklist', primary: true });
  if (m.state === 'cleaning' && can('floor.checklist')) actions.push({ label: `Continue checklist`, sub: `${m.checklist_done.length} of ${floor.checklist_steps.length} done`, view: 'checklist', primary: true });
  if (m.state === 'available' && !m.batch && can('floor.load_batch')) actions.push({ label: 'Load batch', sub: 'Pick pieces by height, auto layout', view: 'load', primary: true });
  if (m.state === 'available' && m.batch && can('floor.start_cycle')) {
    const atLaser = m.batch.last_cycle?.chocolate?.status && m.batch.last_cycle.chocolate.status !== 'available';
    actions.push({ label: `Start cycle ${nextCycle}`, sub: atLaser ? `Chocolate is ${m.batch.last_cycle?.chocolate?.status?.replace('_', ' ')} — receive it first` : `Chocolate ${m.batch.last_cycle?.chocolate?.chocolate_no ?? ''} goes back in`, view: 'start', primary: !atLaser });
  }
  if (m.state === 'loaded' && can('floor.start_cycle')) actions.push({ label: 'Start cycle 1', sub: 'Plotting photo needed', view: 'start', primary: true });
  if ((m.state === 'loaded' || m.state === 'available') && can('floor.reading')) actions.push({ label: 'Pre-process data', view: 'preprocess' });
  if (m.state === 'operational') {
    if (can('floor.reading')) actions.push({ label: 'Add reading', sub: 'Values pre-filled · photos inside', view: 'reading', primary: true });
    if (can('floor.end_cycle')) actions.push({ label: 'End cycle', sub: 'Heights, chocolate, result photo', view: 'end' });
  }
  if (can('floor.photos')) actions.push({ label: 'Machine photos', view: 'photos' });

  return (
    <div className="space-y-4">
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <dt className="text-slate-500">Batch</dt><dd className="font-semibold">{m.batch ? (m.batch.batch_no ?? 'New (number on sync)') : '—'}{m.batch?.batch_no && <Link href={`/result?q=${encodeURIComponent(m.batch.batch_no)}`} className="ml-2 text-sm font-medium text-sky-700 underline">Result sheet</Link>}</dd>
          {m.batch && <><dt className="text-slate-500">Pieces · weight</dt><dd>{m.batch.total_pieces} pcs · {Number(m.batch.total_weight).toFixed(2)} ct</dd></>}
          {m.batch?.recipe && <><dt className="text-slate-500">Recipe</dt><dd>{m.batch.recipe}</dd></>}
          {m.batch?.moly_stacking_text && <><dt className="text-slate-500">Moly stack</dt><dd>{m.batch.moly_stacking_text}</dd></>}
          {m.cycle && <><dt className="text-slate-500">Cycle</dt><dd className="font-semibold">C{m.cycle.cycle_no} · {m.cycle.run_no ?? ''}</dd>
            <dt className="text-slate-500">Started</dt><dd>{fmt(m.cycle.start_at)} ({fmtHours(hoursSince(m.cycle.start_at))})</dd></>}
          {m.batch?.last_cycle && !m.cycle && <><dt className="text-slate-500">Last cycle</dt><dd>C{m.batch.last_cycle.cycle_no} ended {fmt(m.batch.last_cycle.end_at)}</dd></>}
          <dt className="text-slate-500">Last reading</dt><dd>{m.last_reading ? `${fmtHours(hoursSince(m.last_reading.taken_at))} ago` : 'none'}</dd>
          <dt className="text-slate-500">State since</dt><dd>{fmt(m.since)}</dd>
          {m.state === 'down' && <><dt className="text-slate-500">Down reason</dt><dd className="font-semibold text-red-700">{m.down_reason}</dd></>}
        </dl>
        {!!m.pending && <p className="mt-3 rounded-lg bg-sky-50 p-2 text-xs text-sky-900">{m.pending} entr{m.pending > 1 ? 'ies' : 'y'} on this phone not synced yet.</p>}
      </section>

      <div className="space-y-2">
        {actions.length === 0 && <p className="rounded-2xl bg-white p-4 text-sm text-slate-600">You can see this machine but have no actions here. Ask the admin if you need more rights.</p>}
        {actions.map((a) => (
          <button key={a.label} onClick={() => go(a.view)} className={`${big} ${a.primary ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}`}>
            <span>{a.label}{a.sub && <span className={`block text-xs font-normal ${a.primary ? 'text-slate-300' : 'text-slate-500'}`}>{a.sub}</span>}</span><span aria-hidden>→</span>
          </button>))}
      </div>

      {m.state !== 'operational' && person && can('floor.machine_status') && (
        m.state === 'down'
          ? <button className="h-12 w-full rounded-xl border border-emerald-600 font-semibold text-emerald-700" onClick={() => gate(`${m.code} back up`, async () => { await act('machine.up', { machine_id: m.id }, person.id); })}>Machine back up</button>
          : askDown
            ? <div className="flex gap-2"><input className="h-12 flex-1 rounded-xl border border-slate-300 px-3" placeholder="Why is it down?" value={downReason} onChange={(e) => setDownReason(e.target.value)} />
                <button disabled={!downReason.trim()} className="h-12 rounded-xl bg-red-600 px-4 font-semibold text-white disabled:opacity-40"
                        onClick={() => gate(`Mark ${m.code} down`, async () => { await act('machine.down', { machine_id: m.id, reason: downReason.trim() }, person.id); setAskDown(false); })}>Mark down</button></div>
            : <button className="h-12 w-full rounded-xl border border-red-300 text-red-700" onClick={() => setAskDown(true)}>Mark machine down</button>)}
      {plot && <section className="flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm"><PhotoView src={plot} alt={`Plotting photo ${m.code}`} className="h-20 w-20" /><span className="text-sm text-slate-600">Plotting photo of this cycle · tap to open</span></section>}
      <BatchHistory code={m.code} />
      {pinEl}
    </div>
  );
}
