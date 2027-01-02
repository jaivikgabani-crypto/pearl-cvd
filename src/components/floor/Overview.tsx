'use client';
import { PeCode } from '@/components/PeCode';
import ActIcon from '@/components/ActIcon';
import { usePinGate } from '@/components/SignOff';
import BatchHistory from './BatchHistory';
import KodllinRecord from '@/components/KodllinRecord';
import PhotoView from '@/components/PhotoView';
import { usePlotUrls } from '@/lib/plots';
import { useState } from 'react';
import { hhmm, act, actOnce, batchTitle, depositionHours, fmtHours, type Floor, hoursSince, type Machine, nextCycleNo, stoppedSince, batchHint } from '@/lib/floor';
import { plcOf, useTelemetry } from '@/lib/telemetry';
import PlcMark from './PlcMark';
import { cleaningProgress, isPlainAdmin } from '@/lib/sop';
import HandoverCard from './HandoverCard';
import PauseEdit from './PauseEdit';
import ShutdownEdit from './ShutdownEdit';
import PrepCard, { useMayPrep } from './PrepCard';
import DownCard from '@/components/maintenance/DownCard';
import HolderMap from './HolderMap';
import LeakHistory from './LeakHistory';
import { describeSaved, FAILED, machineLeakFailures, phaseName, rateU } from '@/lib/leakRules';
import { LockedLine, TimeLock, useTimeLock } from './TimeLock';
import { LOCK_OLD, lockFresh } from '@/lib/timeLock';
import { downText, REASONS } from '@/lib/maintenance';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { isOwner } from '@/lib/desk';
import { useRecipesHidden } from '@/lib/recipeLock';
import { mayRunFeed } from '@/lib/runFeed';
import { BatchName, Button, Card, List, Row, Section } from '@/components/ui';

export type View = 'overview' | 'checklist' | 'load' | 'start' | 'reading' | 'preprocess' | 'end' | 'photos' | 'running' | 'defect' | 'feed';
const fmt = (iso?: string | null) => iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

export default function Overview({ m, floor, go }: { m: Machine; floor: Floor; go: (v: View) => void }) {
  const { person, can, boot } = useSession(); const { gate, pinEl } = usePinGate(); const recipeHidden = useRecipesHidden();
  const plots = usePlotUrls([m.state === 'operational' ? m.cycle?.id : null]); const plot = m.cycle ? plots[m.cycle.id] : undefined;
  const [downReason, setDownReason] = useState(''); const [askDown, setAskDown] = useState(false); const [code, setCode] = useState('');
  const nextCycle = nextCycleNo(m.batch);
  // primary actions in the floor order: Cleaning → Load batch → Start → Readings → End
  const actions: { label: string; sub?: string; view: View; primary?: boolean; ic?: string }[] = [];
  if (m.state === 'prep_needed' && can('floor.checklist')) actions.push({ label: 'Cleaning checklist', sub: '5 steps · select & sign with PIN', view: 'checklist', ic: 'checklist', primary: true });
  if (m.state === 'cleaning' && can('floor.checklist')) actions.push({ label: `Continue checklist`, sub: `${cleaningProgress(floor.checklist_steps, m.checklist_done).done} of ${cleaningProgress(floor.checklist_steps, m.checklist_done).total} done`, view: 'checklist', ic: 'checklist', primary: true });
  // movable batches (owner 03-12-2026): a cleaned machine starts any waiting batch; batches are made in the Batches area
  const waiting = (floor.batches ?? []).filter((b) => b.id !== m.batch?.id && !b.final).length;
  if (m.state === 'available' && can('floor.start_cycle') && (m.batch || waiting)) {
    const atLaser = m.batch?.last_cycle?.chocolate?.status && m.batch.last_cycle.chocolate.status !== 'available';
    actions.push({ label: m.batch && !waiting ? `Start cycle ${nextCycle}` : 'Start cycle · pick a batch',
      sub: m.batch && atLaser ? `${batchTitle(m.batch)} chocolate is ${m.batch.last_cycle?.chocolate?.status?.replace('_', ' ')} — receive it first`
        : `${(m.batch ? 1 : 0) + waiting} batch${(m.batch ? 1 : 0) + waiting > 1 ? 'es' : ''} waiting`, view: 'start', ic: 'start', primary: true });
  }
  if (m.state === 'available' && !m.batch && can('floor.load_batch')) actions.push({ label: 'Make a new batch here', sub: 'Pick pieces by height, auto layout', view: 'load', ic: 'load', primary: !waiting });
  if (m.state === 'loaded' && can('floor.start_cycle')) actions.push({ label: 'Start cycle 1', sub: 'Plotting photo needed', view: 'start', ic: 'start', primary: true });
  if ((m.state === 'loaded' || m.state === 'available') && can('floor.reading')) actions.push({ label: 'Pre-process data', view: 'preprocess', ic: 'pre' });
  // owner 14-12-2026: End cycle in two steps: Shut down (time, reason, photo), then the result once the chamber is open
  const shut = m.state === 'operational' && !!m.cycle?.shutdown_at;
  if (shut && can('floor.end_cycle')) actions.push({ label: 'Post-cooldown · resume or result', sub: 'Resume same cycle (no result), or post-leak, lot photo, cleaning, then the result', view: 'end', ic: 'result', primary: true });
  if (m.state === 'operational' && !shut) {
    if (can('floor.reading')) actions.push({ label: 'Add reading', sub: 'Values pre-filled · photos inside', view: 'reading', ic: 'reading', primary: true });
    if (can('floor.end_cycle')) actions.push({ label: 'Mark Shut down', sub: 'One tap when the shutdown recipe ends · freezes deposition hours', view: 'end', ic: 'end' });
  }
  // owner 14-12-2026: a defect is reported on its own page when one is found
  if (m.state === 'operational' && !shut && can('floor.reading')) actions.push({ label: 'Report a defect', sub: 'Dots, inclusion, cloud, crack, over heat …', view: 'defect', ic: 'defect' });
  if (can('floor.photos')) actions.push({ label: 'Machine photos', view: 'photos', ic: 'photos' });
  // owner 14-12-2026: readings, changes, photos, who and run details for every floor role, owner and admin
  if (can('machines.view')) actions.push({ label: m.state === 'operational' ? 'This run · past readings' : 'Running data', sub: 'Readings, observations, plans, defects, photos', view: 'running', ic: 'run' });
  // owner 15-12-2026: the owner does not do floor work (cleaning, loading, start, readings, defects, shut down, photos): view only
  if (isOwner(person, boot)) actions.splice(0, actions.length, ...actions.filter((a) => a.view === 'running'));

  // half-done prep or shut-down work stands on top with its own button (owner 25-12-2026): not a second one under it
  const prep = useMayPrep(m, floor); const primary = actions.find((a) => a.primary && !(prep.may && a.view === prep.v?.view));
  // owner 14-12-2026: on a running machine the operator and supervisor see the run's past readings one tap away, under the main button
  const runView = m.state === 'operational' ? actions.find((a) => a.view === 'running') : undefined;
  const others = actions.filter((a) => a !== primary && a !== runView && !(a.primary && prep.may && a.view === prep.v?.view));
  const age = (iso?: string | null) => fmtHours(hoursSince(iso));
  const stopped = stoppedSince(m.cycle); const tel = useTelemetry(person?.personId); const plc = plcOf(tel.list, m.cycle?.id);
  const depH = m.state === 'operational' ? (plc?.growth_h || depositionHours(m.cycle)) : null;
  const head = shut ? { t: 'Shut down · result due', s: `Shut down ${fmt(m.cycle!.shutdown_at)} · deposition ${fmtHours(depH)} (frozen) · resume same cycle, or post-leak test → open the chamber → result` }
    : stopped ? { t: 'Stopped · methane off', s: `Since ${fmt(stopped)} · deposition ${fmtHours(depH)} · resume when it runs again` }
    : m.state === 'operational' ? { t: 'Growing', s: `Deposition ${fmtHours(depH)} · last reading ${m.last_reading ? `${age(m.last_reading.taken_at)} ago` : 'none'}` }
    : m.state === 'down' ? { t: 'In maintenance', s: `${m.down_reason ?? ''} · since ${fmt(m.since)} · ${fmtHours(hoursSince(m.since, Date.now()) ?? 0)}` }
    : m.state === 'prep_needed' ? { t: 'Needs cleaning', s: m.batch?.last_cycle ? `Cycle ${m.batch.last_cycle.cycle_no} ended ${fmt(m.batch.last_cycle.end_at)}` : 'Start the cleaning checklist' }
    : m.state === 'cleaning' ? { t: `Cleaning · ${cleaningProgress(floor.checklist_steps, m.checklist_done).done} of ${cleaningProgress(floor.checklist_steps, m.checklist_done).total}`, s: 'Checklist in progress' }
    : m.state === 'loaded' ? { t: 'Loaded', s: 'Ready to start cycle 1' }
    : m.batch ? { t: `Ready for cycle ${nextCycle}`, s: m.batch.last_cycle?.chocolate?.chocolate_no ? <PeCode no={m.batch.last_cycle.chocolate.chocolate_no} hint={{ machine: m.batch.ident_machine, run: m.batch.ident_run, cycle: m.batch.last_cycle.cycle_no }} /> : '' }
    : { t: 'Clean · free', s: waiting ? `${waiting} batch${waiting > 1 ? 'es' : ''} waiting — start one` : 'No batch waiting' };
  return (
    <div className="space-y-5">
      {machineLeakFailures(m).map((t) => { const d = describeSaved(t); return <p key={t.id} className="rounded-xl bg-red-500/10 p-3 text-sm font-semibold text-red-800" role="alert">
        ⚠ {FAILED} · {phaseName(t.phase)}{d.rate != null ? ` · ${rateU(d.rate)}` : ''}<span className="block font-normal">{[d.reason, t.by, fmt(t.at)].filter(Boolean).join(' · ')}</span></p>; })}
      <PrepCard m={m} floor={floor} go={go} />
      {prep.v?.kind !== 'prep' && !(m.state === 'down' && m.maintenance && !m.batch && !m.pending) && <Card>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            {/* owner 10-12-2026: run name and cycle no. stand out on a running machine */}
            {m.state === 'operational' && m.cycle && <p className="mb-1.5 flex flex-wrap items-center gap-2">
              <span className="flex min-w-0 text-xl">{m.batch ? <PeCode no={m.batch.batch_no} hint={batchHint(m.batch, m)} now serial={false} /> : <BatchName machine={m.code} run={m.cycle.run_no} asTitle />}</span>
              <span aria-label={`Cycle ${m.cycle.cycle_no}`} className="rounded-lg bg-slate-500/10 px-2.5 py-1 text-base font-semibold leading-none text-slate-800">Cycle {m.cycle.cycle_no}</span></p>}
            <p className="text-xl font-bold">{head.t}</p><p className="text-sm text-slate-500">{head.s}{plc?.growth_h && m.state === 'operational' ? <PlcMark /> : null}</p>
            {plc && m.state === 'operational' && <p className="text-xs text-slate-600">{hhmm(plc.growth_h)} growth · {hhmm(plc.treatment_h)} treatment · {hhmm(plc.total_h)} total</p>}
            {m.batch && <p className="mt-2 flex flex-wrap items-center gap-x-1 text-sm">{m.state !== 'operational' ? <PeCode no={m.batch.batch_no ?? 'New batch (number on sync)'} hint={batchHint(m.batch, m)} now /> : <span className="text-slate-500">{m.batch.batch_no ?? 'New batch (number on sync)'}</span>}
              <span className="text-slate-500"> · {m.batch.total_pieces} pcs{Number(m.cycle?.weight_entering ?? m.batch.weight_now ?? m.batch.total_weight) ? ` · ${Number(m.cycle?.weight_entering ?? m.batch.weight_now ?? m.batch.total_weight).toFixed(2)} ct` : ''}{m.cycle?.run_no && m.state !== 'operational' ? ` · ${m.cycle.run_no}` : ''}</span></p>}</div>
          {plot && <PhotoView src={plot} alt={`Plotting photo ${m.code}`} className="h-16 w-16" />}
        </div>
        {m.state === 'operational' && m.cycle && m.batch && !recipeHidden && <RecipeBox m={m} floor={floor} />}
        {!!m.pending && <p className="mt-3 rounded-lg bg-slate-500/10 p-2 text-xs text-slate-900">{m.pending} entr{m.pending > 1 ? 'ies' : 'y'} on this phone not synced yet.</p>}
      </Card>}

      <HandoverCard m={m} act />
      {m.state === 'down' && m.maintenance && <DownCard now={Date.now()} canWork={!!person && !isOwner(person, boot) && can('machine.maintenance')} canEnd={!!person && !isOwner(person, boot) && can('floor.machine_status')} onLog={() => undefined} onEnd={() => undefined} parts={[]}
        logs={m.maintenance.last ? [{ id: 'last', machine_id: m.id, maintenance_id: m.maintenance.id, blocker: null, expected_at: null, photos: [], ...m.maintenance.last }] : []}
        e={{ id: m.maintenance.id, mt_no: m.maintenance.mt_no, machine_id: m.id, machine: m.code, reason_code: '', reason_label: m.maintenance.reason, reason: m.maintenance.note, open: true, started_at: m.maintenance.started_at, ended_at: null, end_note: null, hours: 0, started_by: null, ended_by: null, blocker: m.maintenance.blocker, expected_at: m.maintenance.expected_at }} />}
      {primary && <button onClick={() => go(primary.view)} className="flex min-h-16 w-full items-center justify-between rounded-2xl btn-liquid px-5 text-left text-lg font-semibold active:opacity-90">
        <span className="flex items-center gap-3">{primary.ic && <ActIcon k={primary.ic} onDark />}<span>{primary.label}{primary.sub && <span className="block text-sm font-normal text-slate-300">{primary.sub}</span>}</span></span><span aria-hidden>→</span></button>}
      {runView && <button onClick={() => go('running')} className="press flex min-h-14 w-full items-center justify-between rounded-2xl bg-white px-5 text-left font-semibold text-slate-900 shadow-sm ring-1 ring-slate-900/5">
        <span className="flex items-center gap-3"><ActIcon k="run" /><span>{runView.label}<span className="block text-sm font-normal text-slate-600">{runView.sub}</span></span></span><span aria-hidden>→</span></button>}
      {mayRunFeed(person?.role, isOwner(person, boot)) && <button onClick={() => go('feed')} className="press flex min-h-14 w-full items-center justify-between rounded-2xl bg-white px-5 text-left font-semibold text-slate-900 shadow-sm ring-1 ring-slate-900/5">
        <span className="flex items-center gap-3"><ActIcon k="history" /><span>Run Feed<span className="block text-sm font-normal text-slate-600">This run and the ones before, with photos</span></span></span><span aria-hidden>→</span></button>}
      {m.state === 'operational' && !shut && person && !isOwner(person, boot) && can('floor.end_cycle') && <StopResume m={m} stopped={!!stopped} />}
      {actions.length === 0 && <p className="rounded-2xl bg-white p-4 text-sm text-slate-600">You can see this machine but have no actions here. Ask the admin if you need more rights.</p>}

      <HolderMap m={m} />

      {(others.length > 0 || m.batch?.batch_no || can('floor.machine_status') || can('machine.maintenance')) && (
        <Section title="More">
          <List>
            {others.map((a) => <Row key={a.label} onClick={() => go(a.view)} lead={<ActIcon k={a.ic ?? 'floor'} />} title={a.label} sub={a.sub} />)}
            {m.batch?.batch_no && <Row href={`/result?q=${encodeURIComponent(m.batch.batch_no)}`} lead={<ActIcon k="result" />} title="Result sheet" sub="Growth, weights and heights per run" />}
            {m.state === 'down' && !m.maintenance && person && !isOwner(person, boot) && can('floor.machine_status') &&
              <Row onClick={() => gate(`${m.code} back from maintenance`, async () => { await act('maintenance.end', { machine_id: m.id }, person.id); })} lead={<ActIcon k="back" />}
                title="Back from maintenance" sub={`Ready for the prep checklist · down ${fmtHours(hoursSince(m.since, Date.now()) ?? 0)}`} chevron={false} />}
            {m.state !== 'operational' && m.state !== 'down' && person && !isOwner(person, boot) && can('floor.machine_status') && (askDown
              ? <li className="space-y-2 p-3">
                  <p className="text-sm font-semibold">Why does {m.code} go into maintenance?</p>
                  {/* a drop-down, not buttons (owner 12-12-2026) */}
                  <select className="h-12 w-full rounded-xl border border-slate-300 px-3" aria-label="Maintenance reason" value={code} onChange={(e) => setCode(e.target.value)}>
                    <option value="">Choose the reason…</option>{REASONS.map(([c, l]) => <option key={c} value={c}>{l}</option>)}</select>
                  <input className="h-12 w-full rounded-xl border border-slate-300 px-3" placeholder={code === 'other' ? 'What is the problem? (needed)' : 'Details (optional)'} aria-label="Maintenance details" value={downReason} onChange={(e) => setDownReason(e.target.value)} />
                  <div className="flex gap-2"><Button kind="ghost" onClick={() => { setAskDown(false); setCode(''); setDownReason(''); }}>Cancel</Button>
                    <Button kind="danger" disabled={!code || (code === 'other' && !downReason.trim())} onClick={() => gate(`Put ${m.code} in maintenance`, async () => {
                      await actOnce('maintenance.start', { machine_id: m.id, reason_code: code, reason: downReason.trim() || null, down_text: downText(code, downReason) }, person.id, { idField: 'maintenance_id' });
                      setAskDown(false); setCode(''); setDownReason(''); })}>Put in maintenance</Button></div></li>
              : <Row onClick={() => setAskDown(true)} lead={<ActIcon k="down" />} title="Put in maintenance" sub="Vacuum issue, power, magnetron, service…" chevron={false} />)}
            {m.state === 'down' && !m.maintenance && can('machine.maintenance') && <>
              <Row href={`/maintenance?machine=${m.code}&part=${m.code}`} lead={<ActIcon k="part" />} title="Log part changed" sub="Part replaced with serial numbers, or any change on the machine" />
              <Row href={`/maintenance?machine=${m.code}&repair=${m.code}`} lead={<ActIcon k="repair" />} title="Send part for repair" sub="With a returnable challan" /></>}
            {(can('machine.maintenance') || can('floor.machine_status')) && <Row href={`/maintenance?machine=${m.code}`} lead={<ActIcon k="history" />} title="Maintenance history" sub="Parts & serial numbers, hours, repairs" />}
          </List>
        </Section>)}

      {(m.batch?.recipe || m.batch?.moly_stacking_text || m.cycle) && (
        <Section title="Details">
          <Card><dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            {m.cycle && <><dt className="text-slate-500">Started</dt><dd className="min-w-0"><StartTime m={m} /></dd></>}
            {m.cycle?.shutdown_at && <><dt className="text-slate-500">Shut down</dt><dd className="min-w-0">{fmt(m.cycle.shutdown_at)}<ShutdownEdit m={m} /></dd></>}
            {(m.cycle?.segments?.length ?? 0) > 1 && <><dt className="text-slate-500">Stops</dt><dd>{m.cycle!.segments!.filter((g) => g.end_reason === 'stop').map((g) => `${fmt(g.end_at)}${g.note ? ` · ${g.note}` : ''}`).join(' · ')}</dd></>}
            {m.cycle && <dd className="col-span-2 min-w-0 empty:hidden"><PauseEdit m={m} /></dd>}
            {m.batch?.recipe && <><dt className="text-slate-500">Recipe</dt><dd>{m.batch.recipe}</dd></>}
            {m.batch?.moly_stacking_text && <><dt className="text-slate-500">Moly</dt><dd>{m.batch.moly_stacking_text}</dd></>}
            {m.capacity_kw && <><dt className="text-slate-500">Capacity</dt><dd>{m.capacity_kw} kW</dd></>}
          </dl></Card>
        </Section>)}
      <BatchHistory code={m.code} />
      <LeakHistory machineId={m.id} title={`Leak tests · ${m.code}`} />
      <KodllinRecord type="machine" id={m.id} />
      {pinEl}
    </div>
  );
}

/** which recipe is running, its changes in this cycle, and change it while running (owner 10-12-2026); signed with the PIN */
function RecipeBox({ m, floor }: { m: Machine; floor: Floor }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const b = m.batch!; const [open, setOpen] = useState(false); const [pick, setPick] = useState<string>(''); const [note, setNote] = useState('');
  const t = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const changes = b.recipe_changes ?? [];
  // owner 14-12-2026: changing the recipe is not the operator's or supervisor's right: admin and owner only
  const canChange = !!person && person.role === 'admin' && floor.recipes.length > 0;
  return (
    <div className="mt-3 border-t border-slate-100 pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-slate-500">Recipe</span>
        <span aria-label={`Recipe ${b.recipe ?? 'not set'}`} className={`rounded-lg px-2.5 py-1 text-base font-bold leading-none ${b.recipe ? 'bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200' : 'bg-slate-100 text-slate-600'}`}>{b.recipe ?? 'not set'}</span>
        {changes.length > 0 && <span className="text-xs text-slate-500">since {t(changes[changes.length - 1].at)}</span>}
        {canChange && !open && <button type="button" onClick={() => { setOpen(true); setPick(b.recipe_id ?? ''); }} className="ml-auto h-10 rounded-xl border border-slate-300 px-3 text-sm font-semibold">Change recipe</button>}
      </div>
      {changes.length > 0 && <ol aria-label="Recipe changes this cycle" className="mt-2 space-y-0.5 text-xs text-slate-600">
        {changes.map((c, i) => <li key={i}>{t(c.at)} · {c.from ?? 'not set'} → <b>{c.to}</b>{c.by ? ` · ${c.by}` : ''}{c.note ? ` · ${c.note}` : ''}</li>)}</ol>}
      {open && <div className="mt-3 space-y-2">
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="New recipe">
          {floor.recipes.map((r) => <button key={r.id} type="button" role="radio" aria-checked={pick === r.id} onClick={() => setPick(r.id)}
            className={`min-h-11 rounded-full border px-3 text-sm font-semibold ${pick === r.id ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300 bg-white text-slate-700'}`}>{r.name}</button>)}</div>
        <input className="h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="Why? (optional)" aria-label="Reason for recipe change" value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="flex gap-2">
          <Button kind="ghost" onClick={() => { setOpen(false); setNote(''); }}>Cancel</Button>
          <Button disabled={!pick || pick === b.recipe_id} onClick={() => gate(`Change recipe on ${m.code}`, async () => {
            const name = floor.recipes.find((r) => r.id === pick)?.name ?? '';
            await act('recipe.change', { change_id: uuid(), machine_id: m.id, recipe_id: pick, recipe_name: name, note: note.trim() || null }, person!.id);
            setOpen(false); setNote(''); })}>Change to {floor.recipes.find((r) => r.id === pick)?.name ?? '…'}</Button>
        </div></div>}
      {pinEl}
    </div>);
}

/** IST wall time "YYYY-MM-DDTHH:mm" for a datetime-local box, and back to ISO */
const istInput = (iso: string) => new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 16);
const fromIst = (v: string) => new Date(`${v}:00+05:30`).toISOString();

/** start time of the cycle (owner 19-12-2026): locked; only an admin (not the owner) changes it, with PIN + a one-line reason,
 *  logged in admin_overrides for the owner (was a floor edit, 14-12-2026). The shut-down time: ShutdownEdit (0189). */
export function StartTime({ m }: { m: Machine }) {
  const { person, boot } = useSession(); const { gate, pinEl } = usePinGate();
  const c = m.cycle!; const cur = c.start_at;
  const [open, setOpen] = useState(false); const [val, setVal] = useState(''); const [note, setNote] = useState('');
  const canEdit = isPlainAdmin(person, boot) && m.state === 'operational';
  const future = !!val && new Date(fromIst(val)).getTime() > Date.now();
  return (<>
    <div className="flex flex-wrap items-center gap-2">{fmt(cur)} <span className="text-xs text-slate-500">🔒</span>
      {canEdit && !open && <button type="button" onClick={() => { setVal(istInput(cur)); setOpen(true); }} className="text-sm font-semibold text-violet-700">Admin edit</button>}</div>
    {open && <div className="mt-2 w-full space-y-2">
      <input type="datetime-local" aria-label={`New start time`} className="h-12 w-full rounded-xl border border-slate-300 px-3" value={val} max={istInput(new Date().toISOString())} onChange={(e) => setVal(e.target.value)} />
      {val && future && <p className="text-xs text-red-700">The time cannot be in the future</p>}
      <input className="h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="Why? (one line, needed)" aria-label={`Reason for start time change`} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="flex gap-2">
        <Button kind="ghost" onClick={() => { setOpen(false); setNote(''); }}>Cancel</Button>
        <Button disabled={!val || future || !note.trim() || fromIst(val) === new Date(cur).toISOString()} onClick={() => gate(`Admin: change start time on ${m.code}`, async () => {
          await act('admin.override', { override_id: uuid(), kind: 'start_at', machine_id: m.id, cycle_id: c.id, field: 'start_at', value: fromIst(val), reason: note.trim() }, person!.id);
          setOpen(false); setNote(''); })}>Save start time</Button>
      </div></div>}
    {pinEl}</>);
}

/** Resume with a time lock (owner 24-12-2026): the methane minute is ticked first, then signed; the downtime ends at that minute */
function ResumeMethane({ m }: { m: Machine }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate(); const lock = useTimeLock(); const [err, setErr] = useState<string | null>(null);
  const resume = () => {
    setErr(null); const at = lock.take(); if (!at) return setErr(LOCK_OLD);
    gate(`Resume methane on ${m.code}`, async () => { if (!lockFresh(at)) throw new Error(LOCK_OLD);
      await act('cycle.resume', { machine_id: m.id, cycle_id: m.cycle!.id, note: null, at: new Date(at).toISOString() }, person!.id); }, undefined, <LockedLine name="Locked resume time" at={at} />);
  };
  return (<div className="space-y-3">
    <TimeLock lock={lock} name="Resume time" tick="Recipe / methane is ON again now — lock resume at this time" />
    {err && !lock.old && <p className="text-sm font-medium text-red-700" role="alert">{err}</p>}
    <button onClick={resume} disabled={!lock.at} className="press flex min-h-14 w-full items-center justify-center rounded-2xl bg-emerald-700 text-lg font-semibold text-white disabled:opacity-50">Resume methane · sign with PIN</button>{pinEl}</div>);
}

/** accidental stop & resume (owner 19-12-2026, commonly ≤ 40 h, never blocked): closes the methane segment, a resume opens the next */
export function StopResume({ m, stopped }: { m: Machine; stopped: boolean }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate(); const [ask, setAsk] = useState(false); const [note, setNote] = useState('');
  if (stopped) return <ResumeMethane m={m} />;
  return (<div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5">
    {!ask ? <button type="button" onClick={() => setAsk(true)} className="h-11 w-full text-sm font-semibold text-amber-800">Accidental stop (power cut, trip…)</button>
      : <div className="space-y-2"><input className="h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="What stopped it? (optional)" aria-label="Stop reason" value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="flex gap-2"><Button kind="ghost" onClick={() => setAsk(false)}>Cancel</Button>
          <Button kind="danger" onClick={() => gate(`Stop on ${m.code}`, async () => { await act('cycle.stop', { machine_id: m.id, cycle_id: m.cycle!.id, note: note.trim() || null }, person!.id); setAsk(false); setNote(''); })}>Mark stopped now</Button></div>
        <p className="text-xs text-slate-600">Deposition hours pause until Resume. Downtime, cleaning and re-vacuum do not count.</p></div>}
    {pinEl}</div>);
}
