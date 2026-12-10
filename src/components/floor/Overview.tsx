'use client';
import { usePinGate } from '@/components/SignOff';
import BatchHistory from './BatchHistory';
import KodllinRecord from '@/components/KodllinRecord';
import PhotoView from '@/components/PhotoView';
import { usePlotUrls } from '@/lib/plots';
import { useState } from 'react';
import { act, fmtHours, type Floor, hoursSince, type Machine } from '@/lib/floor';
import { downText, REASONS } from '@/lib/maintenance';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { Button, Card, List, Row, Section } from '@/components/ui';

export type View = 'overview' | 'checklist' | 'load' | 'start' | 'reading' | 'preprocess' | 'end' | 'photos';
const fmt = (iso?: string | null) => iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

export default function Overview({ m, floor, go }: { m: Machine; floor: Floor; go: (v: View) => void }) {
  const { person, can } = useSession(); const { gate, pinEl } = usePinGate();
  const plots = usePlotUrls([m.state === 'operational' ? m.cycle?.id : null]); const plot = m.cycle ? plots[m.cycle.id] : undefined;
  const [downReason, setDownReason] = useState(''); const [askDown, setAskDown] = useState(false); const [code, setCode] = useState('');
  const nextCycle = (m.batch?.cycles_done ?? 0) + 1;
  // primary actions in the floor order: Cleaning → Load batch → Start → Readings → End
  const actions: { label: string; sub?: string; view: View; primary?: boolean }[] = [];
  if (m.state === 'prep_needed' && can('floor.checklist')) actions.push({ label: 'Cleaning checklist', sub: '8 steps, each signed with PIN', view: 'checklist', primary: true });
  if (m.state === 'cleaning' && can('floor.checklist')) actions.push({ label: `Continue checklist`, sub: `${m.checklist_done.length} of ${floor.checklist_steps.length} done`, view: 'checklist', primary: true });
  // movable batches (owner 03-12-2026): a cleaned machine starts any waiting batch; batches are made in the Batches area
  const waiting = (floor.batches ?? []).filter((b) => b.id !== m.batch?.id).length;
  if (m.state === 'available' && can('floor.start_cycle') && (m.batch || waiting)) {
    const atLaser = m.batch?.last_cycle?.chocolate?.status && m.batch.last_cycle.chocolate.status !== 'available';
    actions.push({ label: m.batch && !waiting ? `Start cycle ${nextCycle}` : 'Start cycle · pick a batch',
      sub: m.batch && atLaser ? `${m.batch.batch_no} chocolate is ${m.batch.last_cycle?.chocolate?.status?.replace('_', ' ')} — receive it first`
        : `${(m.batch ? 1 : 0) + waiting} batch${(m.batch ? 1 : 0) + waiting > 1 ? 'es' : ''} waiting`, view: 'start', primary: true });
  }
  if (m.state === 'available' && !m.batch && can('floor.load_batch')) actions.push({ label: 'Make a new batch here', sub: 'Pick pieces by height, auto layout', view: 'load', primary: !waiting });
  if (m.state === 'loaded' && can('floor.start_cycle')) actions.push({ label: 'Start cycle 1', sub: 'Plotting photo needed', view: 'start', primary: true });
  if ((m.state === 'loaded' || m.state === 'available') && can('floor.reading')) actions.push({ label: 'Pre-process data', view: 'preprocess' });
  if (m.state === 'operational') {
    if (can('floor.reading')) actions.push({ label: 'Add reading', sub: 'Values pre-filled · photos inside', view: 'reading', primary: true });
    if (can('floor.end_cycle')) actions.push({ label: 'End cycle', sub: 'Heights, chocolate, result photo', view: 'end' });
  }
  if (can('floor.photos')) actions.push({ label: 'Machine photos', view: 'photos' });

  const primary = actions.find((a) => a.primary); const others = actions.filter((a) => a !== primary);
  const age = (iso?: string | null) => fmtHours(hoursSince(iso));
  const head = m.state === 'operational' ? { t: 'Growing', s: `${age(m.cycle?.start_at)} · last reading ${m.last_reading ? `${age(m.last_reading.taken_at)} ago` : 'none'}` }
    : m.state === 'down' ? { t: 'In maintenance', s: `${m.down_reason ?? ''} · since ${fmt(m.since)} · ${fmtHours(hoursSince(m.since, Date.now()) ?? 0)}` }
    : m.state === 'prep_needed' ? { t: 'Needs cleaning', s: m.batch?.last_cycle ? `Cycle ${m.batch.last_cycle.cycle_no} ended ${fmt(m.batch.last_cycle.end_at)}` : 'Start the cleaning checklist' }
    : m.state === 'cleaning' ? { t: `Cleaning · ${m.checklist_done.length} of ${floor.checklist_steps.length}`, s: 'Checklist in progress' }
    : m.state === 'loaded' ? { t: 'Loaded', s: 'Ready to start cycle 1' }
    : m.batch ? { t: `Ready for cycle ${nextCycle}`, s: m.batch.last_cycle?.chocolate?.chocolate_no ? `Chocolate ${m.batch.last_cycle.chocolate.chocolate_no}` : '' }
    : { t: 'Clean · free', s: waiting ? `${waiting} batch${waiting > 1 ? 'es' : ''} waiting — start one` : 'No batch waiting' };
  return (
    <div className="space-y-5">
      <Card>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            {/* owner 10-12-2026: run name and cycle no. stand out on a running machine */}
            {m.state === 'operational' && m.cycle && <p className="mb-1.5 flex flex-wrap items-center gap-2">
              {m.cycle.run_no && <span aria-label={`Run ${m.cycle.run_no}`} className="rounded-lg bg-indigo-50 px-2.5 py-1 text-lg font-bold leading-none text-indigo-800 ring-1 ring-inset ring-indigo-200">{m.cycle.run_no}</span>}
              <span aria-label={`Cycle ${m.cycle.cycle_no}`} className="rounded-lg bg-slate-900 px-2.5 py-1 text-lg font-bold leading-none text-white">Cycle {m.cycle.cycle_no}</span></p>}
            <p className="text-xl font-bold">{head.t}</p><p className="text-sm text-slate-500">{head.s}</p>
            {m.batch && <p className="mt-2 text-sm"><span className="font-semibold">{m.batch.batch_no ?? 'New batch (number on sync)'}</span>
              <span className="text-slate-500"> · {m.batch.total_pieces} pcs · {Number(m.batch.total_weight).toFixed(2)} ct{m.cycle?.run_no && m.state !== 'operational' ? ` · ${m.cycle.run_no}` : ''}</span></p>}</div>
          {plot && <PhotoView src={plot} alt={`Plotting photo ${m.code}`} className="h-16 w-16" />}
        </div>
        {!!m.pending && <p className="mt-3 rounded-lg bg-sky-50 p-2 text-xs text-sky-900">{m.pending} entr{m.pending > 1 ? 'ies' : 'y'} on this phone not synced yet.</p>}
      </Card>

      {primary && <button onClick={() => go(primary.view)} className="flex min-h-16 w-full items-center justify-between rounded-2xl bg-slate-900 px-5 text-left text-lg font-semibold text-white shadow-sm active:opacity-90">
        <span>{primary.label}{primary.sub && <span className="block text-sm font-normal text-slate-300">{primary.sub}</span>}</span><span aria-hidden>→</span></button>}
      {actions.length === 0 && <p className="rounded-2xl bg-white p-4 text-sm text-slate-600">You can see this machine but have no actions here. Ask the admin if you need more rights.</p>}

      {(others.length > 0 || m.batch?.batch_no || can('floor.machine_status') || can('machine.maintenance')) && (
        <Section title="More">
          <List>
            {others.map((a) => <Row key={a.label} onClick={() => go(a.view)} title={a.label} sub={a.sub} />)}
            {m.batch?.batch_no && <Row href={`/result?q=${encodeURIComponent(m.batch.batch_no)}`} title="Result sheet" sub="Growth, weights and heights per run" />}
            {m.state === 'down' && person && can('floor.machine_status') &&
              <Row onClick={() => gate(`${m.code} back from maintenance`, async () => { await act('maintenance.end', { machine_id: m.id }, person.id); })} tone="green"
                title="Back from maintenance" sub={`Ready for the prep checklist · down ${fmtHours(hoursSince(m.since, Date.now()) ?? 0)}`} chevron={false} />}
            {m.state !== 'operational' && m.state !== 'down' && person && can('floor.machine_status') && (askDown
              ? <li className="space-y-2 p-3">
                  <p className="text-sm font-semibold">Why does {m.code} go into maintenance?</p>
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Maintenance reason">
                    {REASONS.map(([c, l]) => <button key={c} type="button" role="radio" aria-checked={code === c} onClick={() => setCode(c)}
                      className={`min-h-11 rounded-full border px-3 text-sm font-semibold ${code === c ? 'border-red-600 bg-red-600 text-white' : 'border-slate-300 bg-white text-slate-700'}`}>{l}</button>)}</div>
                  <input className="h-12 w-full rounded-xl border border-slate-300 px-3" placeholder={code === 'other' ? 'What is the problem? (needed)' : 'Details (optional)'} aria-label="Maintenance details" value={downReason} onChange={(e) => setDownReason(e.target.value)} />
                  <div className="flex gap-2"><Button kind="ghost" onClick={() => { setAskDown(false); setCode(''); setDownReason(''); }}>Cancel</Button>
                    <Button kind="danger" disabled={!code || (code === 'other' && !downReason.trim())} onClick={() => gate(`Put ${m.code} in maintenance`, async () => {
                      await act('maintenance.start', { maintenance_id: uuid(), machine_id: m.id, reason_code: code, reason: downReason.trim() || null, down_text: downText(code, downReason) }, person.id);
                      setAskDown(false); setCode(''); setDownReason(''); })}>Put in maintenance</Button></div></li>
              : <Row onClick={() => setAskDown(true)} tone="red" title="Put in maintenance" sub="Vacuum issue, power, magnetron, service…" chevron={false} />)}
            {m.state === 'down' && can('machine.maintenance') && <>
              <Row href={`/maintenance?part=${m.code}`} title="Log part changed" sub="Part replaced with serial numbers, or any change on the machine" />
              <Row href={`/maintenance?repair=${m.code}`} title="Send part for repair" sub="With a returnable challan" /></>}
            {(can('machine.maintenance') || can('floor.machine_status')) && <Row href={`/maintenance?machine=${m.code}`} title="Maintenance history" sub="Hours in maintenance, parts changed, repairs" />}
          </List>
        </Section>)}

      {(m.batch?.recipe || m.batch?.moly_stacking_text || m.cycle) && (
        <Section title="Details">
          <Card><dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            {m.cycle && <><dt className="text-slate-500">Started</dt><dd>{fmt(m.cycle.start_at)}</dd></>}
            {m.batch?.recipe && <><dt className="text-slate-500">Recipe</dt><dd>{m.batch.recipe}</dd></>}
            {m.batch?.moly_stacking_text && <><dt className="text-slate-500">Moly</dt><dd>{m.batch.moly_stacking_text}</dd></>}
            {m.capacity_kw && <><dt className="text-slate-500">Capacity</dt><dd>{m.capacity_kw} kW</dd></>}
          </dl></Card>
        </Section>)}
      <BatchHistory code={m.code} />
      <KodllinRecord type="machine" id={m.id} />
      {pinEl}
    </div>
  );
}
