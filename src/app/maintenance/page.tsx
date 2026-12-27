'use client';
// Machine maintenance (owner 09-12-2026): which machines are in maintenance and why, hours in maintenance per machine,
// parts replaced (old / new serial) and other changes, parts sent outside for repair with a returnable challan
// (number from 147, RP/#### in the code, scanned to receive back line by line). Entries work offline (outbox); the board needs internet once and is kept.
// Parts register (owner 11-12-2026, 0105): every part's serial per machine, kept up to date by part replaced and repairs.
// ?machine=<code> one machine · ?part=<code> log a part · ?repair=<code> send for repair · ?receive=<repair id>
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Fragment, Suspense, useCallback, useEffect, useState } from 'react';
import { useKept } from '@/lib/keep';
import Issued from '@/components/Issued';
import OneChallan from '@/components/OneChallan';
import { Button, Empty, List, Loading, Page, Row, Section, Tabs } from '@/components/ui';
import { kvGet, kvSaveSoon, memGet, memLoad, memSet } from '@/lib/db';
import { type Floor, type Machine, machineStatus } from '@/lib/floor';
import { isOwner } from '@/lib/desk';
import { challanName, goodsLine, isBack, type MEvent, type Missing, partLine, type PartLog, readyText, type RegPart, type Repair, outFor, todayIst, type WorkLog } from '@/lib/maintenance';
import DownCard from '@/components/maintenance/DownCard';
import PartForm from '@/components/maintenance/PartForm';
import RepairBack from '@/components/maintenance/RepairBack';
import RepairSend from '@/components/maintenance/RepairSend';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type MRow = { id: string; code: string; state: string; since: string | null; down_reason: string | null; hours: number; times: number; /** from the phone's floor copy (undefined = not known) */ cycle?: Machine['cycle'] };
type Ev = MEvent; type Part = PartLog;
type Board = { days: number; machines: MRow[]; events: Ev[]; parts: Part[]; repairs: Repair[]; logs?: WorkLog[]; missing?: Missing[]; next_challan?: number | null; parties: { id: string; name: string; kind: string }[] };
type Days = '30' | '90' | '365';
type Hist = { at: string; what: string; machine: string | null; part: string; serial: string | null; other: string | null; note: string | null; by: string | null };
const STATUS: Record<RegPart['status'], string> = { fitted: 'Fitted', at_repair: 'At repair', spare: 'Spare', removed: 'Removed' };

const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';
const day = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const hrs = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} days`);
const liveHours = (iso: string) => (Date.now() - new Date(iso).getTime()) / 3_600_000;

/** the open cycle of each machine from the phone's floor copy, so 'running' means the same as on the board (machineStatus, audit P1-6) */
async function withCycles(b: Board): Promise<Board> {
  const f = await kvGet<Floor>('floor').catch(() => undefined); if (!f) return b;
  return { ...b, machines: b.machines.map((m) => { const fm = f.machines.find((x) => x.id === m.id); return fm ? { ...m, cycle: fm.cycle ?? null } : m; }) };
}
/** machineStatus for a maintenance row; without the floor copy an operational machine counts as running (as before) */
const rowStatus = (m: MRow) => (m.cycle === undefined ? (m.state === 'down' ? 'down' : m.state === 'operational' ? 'running' : 'idle') : machineStatus({ state: m.state as Machine['state'], cycle: m.cycle }));
function useBoard(days: Days) {
  const [b, setB] = useState<Board | null>(() => memGet<Board>(`maintenance-${days}`) ?? null); const [err, setErr] = useState('');
  const load = useCallback(async () => {
    const key = `maintenance-${days}`; const c0 = await memLoad<Board>(key); const c = c0 ? await withCycles(c0) : c0; if (c) setB(c);
    if (!navigator.onLine) { if (!c) setErr('Needs internet the first time.'); return; }
    const { data, error } = await supabase().rpc('maintenance_board', { p_days: Number(days) });
    if (error) { if (!c) setErr(/NOT_ALLOWED/.test(error.message) ? 'Could not load maintenance: switch person once with internet.' : 'Could not load. Try again.'); return; }
    setB(await withCycles(data as Board)); setErr(''); memSet(key, data); kvSaveSoon({ [key]: data });
  }, [days]);
  useEffect(() => { void load(); }, [load]);
  const local = useCallback((f: (b: Board) => Board) => { setB((x) => (x ? f(x) : x)); setTimeout(() => void load(), 4000); setTimeout(() => void load(), 12000); }, [load]);
  return { b, err, load, local };
}

function useParts() {
  const [parts, setParts] = useState<RegPart[]>(() => memGet<RegPart[]>('machine-parts') ?? []);
  const load = useCallback(async () => {
    const c = await memLoad<RegPart[]>('machine-parts'); if (c) setParts(c);
    if (!navigator.onLine) return;
    const { data, error } = await supabase().rpc('machine_parts_list');
    if (!error && Array.isArray(data)) { setParts(data as RegPart[]); memSet('machine-parts', data); kvSaveSoon({ 'machine-parts': data }); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return { parts, loadParts: load };
}

/** the parts register: one machine's parts with serials, or a serial search over all machines */
function PartsRegister({ parts, machine }: { parts: RegPart[]; machine: string | null }) {
  const [q, setQ] = useState(''); const [openId, setOpenId] = useState(''); const [hist, setHist] = useState<Hist[] | null>(null); const [herr, setHerr] = useState('');
  const t = q.replace(/\s+/g, '').toLowerCase(); const key = (v: string | null) => v?.replace(/\s+/g, '').toLowerCase() ?? '';
  const live = parts.filter((p) => p.status !== 'removed');
  const shown = t ? parts.filter((p) => [p.serial, p.slot, p.model, p.machine].some((v) => key(v).includes(t)))
    : machine ? live.filter((p) => p.machine_id === machine) : live.filter((p) => p.status !== 'fitted');
  const history = async () => {
    setHerr(''); setHist(null);
    if (!navigator.onLine) return setHerr('Needs internet.');
    const { data, error } = await supabase().rpc('part_history', { p_q: q.trim() });
    if (error) return setHerr('Could not load the history.');
    setHist(data as Hist[]);
  };
  const byMachine = new Map<string, number>(); for (const p of live) if (p.machine && p.status === 'fitted') byMachine.set(p.machine, (byMachine.get(p.machine) ?? 0) + 1);
  return (
    <Section title={machine ? `Parts & serial numbers (${shown.length})` : 'Parts & serial numbers'}>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <input className={input} value={q} onChange={(e) => { setQ(e.target.value); setHist(null); }} aria-label="Find serial no" placeholder="Find serial no, part or model" />
        <Button kind="secondary" onClick={() => void history()} disabled={q.trim().length < 3}>History</Button></div>
      {herr && <p className="mt-2 text-sm text-red-600" role="alert">{herr}</p>}
      {hist && <div className="mt-2">{hist.length === 0 ? <Empty>No history for “{q.trim()}”.</Empty> : <List>{hist.map((h, i) => (
        <Row key={i} chevron={false} wrap tone={h.what.startsWith('Fitted') ? 'blue' : h.what.startsWith('Removed') ? 'red' : h.what.startsWith('Sent') ? 'amber' : 'green'}
          title={<span>{h.what} · {h.serial ?? '—'}</span>}
          sub={[h.machine, h.part, h.other ? (h.what === 'Fitted' ? `replaced ${h.other}` : h.what === 'Removed' ? `new ${h.other}` : `was ${h.other}`) : null, h.note, day(h.at), h.by].filter(Boolean).join(' · ')} />))}</List>}</div>}
      {!t && !machine && byMachine.size > 0 && <p className="mt-2 text-sm text-slate-600">
        {[...byMachine].map(([c, n], i) => <span key={c}>{i > 0 && ' · '}<Link className="font-semibold text-slate-900 underline" href={`/maintenance?machine=${c}`}>{c}</Link> {n}</span>)}</p>}
      {(t || machine || shown.length > 0) && <div className="mt-2">{shown.length === 0 ? <Empty>{t ? `No part matches “${q.trim()}”.` : 'No parts in the register for this machine yet.'}</Empty> : (
        <ul className="surface divide-y divide-slate-100 rounded-2xl" aria-label="Parts register">{shown.map((p) => (
          <li key={p.id}><button type="button" className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left" onClick={() => setOpenId(openId === p.id ? '' : p.id)} aria-expanded={openId === p.id}>
            <span className="min-w-0 flex-1"><b>{!machine && p.machine ? `${p.machine} · ` : ''}{p.slot}</b>
              <span className="block truncate text-sm text-slate-500">{[p.manufacturer, p.model].filter(Boolean).join(' · ') || p.description}</span></span>
            <span className="text-right"><span className="block font-mono font-semibold">{p.serial ?? '—'}</span>
              {p.status !== 'fitted' && <span className={`text-xs font-semibold ${p.status === 'at_repair' ? 'text-amber-700' : p.status === 'removed' ? 'text-red-700' : 'text-slate-600'}`}>{p.repaired ? 'Spare · repaired' : STATUS[p.status]}</span>}</span></button>
            {openId === p.id && <dl className="grid grid-cols-[7rem_1fr] gap-x-2 gap-y-1 px-4 pb-3 text-sm">
              {([['Part', p.description], ['Make', p.manufacturer], ['Model', p.model], ['Date / Rev', p.made], ['Calibrated by', p.calibrated_by], ['Gas / medium', p.medium],
                ['Rating', p.rating], ['Fittings', p.interface], ['Status', `${STATUS[p.status]} since ${day(p.since)}`], ['Note', p.note]] as const)
                .filter(([, v]) => v).map(([k, v]) => <Fragment key={k}><dt className="text-slate-500">{k}</dt><dd className="break-words">{v}</dd></Fragment>)}</dl>}</li>))}</ul>)}</div>}
    </Section>);
}

function MachinePick({ b, value, set, optional }: { b: Board; value: string; set: (v: string) => void; optional?: boolean }) {
  return (
    <label className="block"><span className="mb-1 block text-sm font-semibold">Machine</span>
      <select className={input} value={value} onChange={(e) => set(e.target.value)} aria-label="Machine">
        <option value="">{optional ? 'Not for one machine (spare / general)' : 'Choose the machine…'}</option>
        {b.machines.map((m) => <option key={m.id} value={m.id} disabled={m.state !== 'down'}>{m.code}{rowStatus(m) === 'down' ? ' · in maintenance' : rowStatus(m) === 'running' ? ' · running' : rowStatus(m) === 'shut' ? ' · shut down' : ' · not in maintenance'}</option>)}</select></label>);
}
// owner 14-12-2026: a machine's parts are changed or sent for repair only while the machine is in maintenance, never while it works
// a running machine is told so; an idle one is told to go into maintenance first (owner 14-12-2026)
const notDown = (b: Board, id: string) => { const x = b.machines.find((y) => y.id === id); return x && x.state !== 'down' ? x.code : null; };
const isRunning = (b: Board, code: string) => { const m = b.machines.find((y) => y.code === code); return !!m && rowStatus(m) === 'running'; };
const downMsg = (b: Board, code: string, what: string) => isRunning(b, code)
  ? `${code} is running right now. A part cannot be changed or sent for repair while the machine is running.`
  : `${code} is not in maintenance. Put it in maintenance first (machine screen → Put in maintenance), then ${what}.`;
function MaintenanceInner() {
  const sp = useSearchParams(); const router = useRouter(); const { can, person, boot } = useSession();
  const [days, setDays] = useKept<Days>('maintenance.days', '30'); const { b, err, load, local } = useBoard(days); const { parts, loadParts } = useParts();
  // the address says which form is open (owner 26-12-2026: Change part / To repair did nothing from this screen), so the phone's Back closes it too
  const mode = sp.get('part') !== null ? 'part' : sp.get('repair') !== null ? 'repair' : 'list';
  const [sent, setSent] = useState<{ id: string; what: string } | null>(null); const [now, setNow] = useState(() => Date.now()); useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const only = sp.get('machine'); const receiveId = sp.get('receive');
  if (sent && mode !== 'repair') setSent(null);   // left with Back: the finished form is not kept
  const link = (form: 'part' | 'repair', code: string) => `/maintenance?${only ? `machine=${only}&` : ''}${form}=${code}`;
  const close = () => { setSent(null); if (mode !== 'list' || receiveId) router.replace(only ? `/maintenance?machine=${only}` : '/maintenance'); void load(); setTimeout(() => void loadParts(), 4000); };
  const canWork = can('machine.maintenance') && !!person && !isOwner(person, boot);
  if (sent) return <Page title="Maintenance"><Issued type="repair" title="Sent for repair" ids={[sent.id]} what={sent.what} done={close} /></Page>;
  if (!b) return <Page back title="Maintenance">{err ? <p className="text-red-600" role="alert">{err}</p> : <Loading text="Loading…" />}</Page>;
  const codeOf = (c: string | null) => b.machines.find((m) => m.code === c)?.id ?? '';
  if (mode === 'part' && canWork) return <Page title="Log part / change" action={<Button kind="ghost" onClick={close}>Close</Button>}><PartForm key={sp.get('part')} machines={b.machines} parts={parts} machine={codeOf(sp.get('part') || only)} openId={(id) => b.events.find((e) => e.machine_id === id && e.open)?.id ?? null}
    notDown={(id) => { const c = notDown(b, id); return c ? downMsg(b, c, 'log the part') : null; }} picker={(v, set) => <MachinePick b={b} value={v} set={set} />} done={(p) => { local((x) => ({ ...x, parts: [p, ...x.parts] })); close(); }} /></Page>;
  if (mode === 'repair' && canWork) return <Page title="Send for repair" action={<Button kind="ghost" onClick={close}>Close</Button>}><RepairSend key={sp.get('repair')} machines={b.machines} parts={parts} parties={b.parties} next={b.next_challan ?? null} machine={codeOf(sp.get('repair') || only)} done={(x) => { local((y) => ({ ...y, repairs: [x.repair, ...y.repairs] })); setSent({ id: x.id, what: x.what }); }} /></Page>;
  const rec = receiveId ? b.repairs.find((r) => r.id === receiveId) : null;
  if (rec && rec.status === 'out' && canWork) return (
    <Page title={`${challanName(rec)} back`} action={<span className="flex gap-2"><Button kind="secondary" href={`/challan?type=repair&ids=${rec.id}&back=/maintenance`}>Challan</Button><Button kind="ghost" onClick={close}>Close</Button></span>}>
      <RepairBack r={rec} machines={b.machines} done={(left) => { if (!left) local((x) => ({ ...x, repairs: x.repairs.map((y) => (y.id === rec.id ? { ...y, status: 'back' as const, back_at: new Date().toISOString() } : y)) })); close(); }} /></Page>);

  const mId = only ? codeOf(only) : null;
  const machines = mId ? b.machines.filter((m) => m.id === mId) : b.machines;
  const open = b.events.filter((e) => e.open && (!mId || e.machine_id === mId));
  const out = b.repairs.filter((r) => r.status === 'out' && (!mId || r.machine_id === mId));
  const hours = machines.filter((m) => m.hours > 0 || m.times > 0).sort((a, z) => z.hours - a.hours); const maxH = Math.max(1, ...hours.map((m) => m.hours));
  const total = hours.reduce((a, m) => a + Number(m.hours), 0);
  // history: closed maintenance, parts and changes, repairs back — newest first
  type H = { at: string; key: string; el: React.ReactNode };
  const hist: H[] = [
    ...b.events.filter((e) => !e.open && (!mId || e.machine_id === mId)).map((e) => ({ at: e.started_at, key: e.id,
      el: <Row key={e.id} chevron={false} tone="red" wrap title={<span>{e.machine} · {e.reason_label}{e.reason ? ` · ${e.reason}` : ''}</span>}
        sub={`${day(e.started_at)} → ${e.ended_at ? day(e.ended_at) : ''} · ${e.mt_no}${e.started_by ? ` · ${e.started_by}` : ''}${e.end_note ? ` · ${e.end_note}` : ''}`} right={<b>{hrs(Number(e.hours))}</b>} /> })),
    ...b.parts.filter((p) => !mId || p.machine_id === mId).map((p) => ({ at: p.at, key: p.id,
      el: <Row key={p.id} chevron={false} tone={p.kind === 'replaced' ? 'blue' : p.kind === 'taken' ? 'amber' : 'violet'} wrap title={<span>{p.machine ?? '—'} · {partLine(p).title}</span>} sub={[partLine(p).sub, day(p.at), p.by].filter(Boolean).join(' · ')} /> })),
    ...(b.logs ?? []).filter((l) => (!mId || l.machine_id === mId) && l.work && !open.some((e) => e.id === l.maintenance_id)).map((l) => ({ at: l.at, key: l.id,
      el: <Row key={l.id} chevron={false} tone="neutral" wrap title={<span>{l.machine} · {l.work}</span>} sub={[day(l.at), l.by].filter(Boolean).join(' · ')} /> })),
    ...b.repairs.filter((r) => r.status === 'back' && (!mId || r.machine_id === mId)).map((r) => ({ at: r.back_at ?? r.sent_at, key: r.id,
      el: <Row key={r.id} href={`/challan?type=repair&ids=${r.id}&back=/maintenance`} tone="green" wrap title={<span>{challanName(r)} · back from {r.party ?? '—'}</span>}
        sub={`${r.lines.map((l) => `${goodsLine(l).head}${l.back_ok === false ? ' (not repaired)' : ''}`).join(', ')} · back ${r.back_at ? day(r.back_at) : ''}${r.cost != null ? ` · ₹${r.cost}` : ''}`} /> })),
  ].sort((a, z) => z.at.localeCompare(a.at));
  return (
    <Page back title={only ? `Maintenance · ${only}` : 'Maintenance'} sub={`${open.length} in maintenance · ${out.length} out for repair`}>
      {!only && <div className="grid grid-cols-4 gap-2" aria-label="Maintenance now">{([[open.length, 'Down now', open.length ? 'text-red-700' : 'text-slate-900'], [open.filter((e) => e.blocker).length, 'Waiting', 'text-amber-800'],
        [open.filter((e) => !e.expected_at || readyText(e.expected_at, now)?.late).length, 'No / late date', 'text-amber-800'], [out.length, 'At repair', 'text-slate-900']] as const).map(([n, t, c]) => (
        <div key={t} className="surface rounded-2xl px-1 py-2 text-center"><p className={`text-xl font-bold tabular-nums ${n ? c : 'text-slate-500'}`}>{n}</p><p className="text-[11px] leading-tight text-slate-600">{t}</p></div>))}</div>}
      <div className="grid grid-cols-2 gap-2"><Button full kind="secondary" href={`/maintenance/report?day=${todayIst(now)}`}>Daily report</Button>
        {canWork ? <Button full kind="secondary" href={link('repair', only ?? '')}>Send for repair</Button> : <Button full kind="secondary" href="/machines">Machines</Button>}</div>
      {rec && rec.status === 'back' && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900" role="status">{challanName(rec)} is already received back.</p>}
      <Section title={`In maintenance now (${open.length})`}>
        {open.length === 0 ? <Empty>No machine is in maintenance.</Empty> : <div className="grid gap-3">{[...open].sort((a, z) => a.started_at.localeCompare(z.started_at)).map((e) => (
          <DownCard key={e.id} e={e} now={now} logs={(b.logs ?? []).filter((l) => l.maintenance_id === e.id)} parts={b.parts.filter((p) => p.maintenance_id === e.id)} link={link} canWork={canWork} canEnd={!!person && can('floor.machine_status') && !isOwner(person, boot)}
            startLog={sp.get('log') === e.machine} onLog={(l) => local((x) => ({ ...x, logs: [l, ...(x.logs ?? [])], events: x.events.map((y) => (y.id === e.id ? { ...y, blocker: l.blocker === null ? y.blocker : l.blocker || null, expected_at: l.expected_at ?? y.expected_at } : y)) }))}
            onEnd={(note) => local((x) => ({ ...x, events: x.events.map((y) => (y.id === e.id ? { ...y, open: false, ended_at: new Date().toISOString(), end_note: note || null, hours: liveHours(y.started_at) } : y)) }))} />))}</div>}
      </Section>
      {(b.missing ?? []).filter((x) => !mId || x.machine_id === mId).length > 0 && <Section title="Parts missing on a machine"><List>{(b.missing ?? []).filter((x) => !mId || x.machine_id === mId).map((x) => (
        <Row key={`${x.machine}${x.slot}`} href={b.machines.find((y) => y.id === x.machine_id)?.state === 'down' ? link('part', x.machine) : `/machine?code=${x.machine}`} tone="amber" wrap title={<span>{x.machine} has no {x.slot}</span>} sub={`Given to ${x.to ?? 'another machine'} on ${day(x.at)}${x.serial ? ` · ${x.serial}` : ''}`} />))}</List></Section>}
      <Section title={`Out for repair (${out.length})`}>
        {out.length === 0 ? <Empty>No part is out for repair.</Empty> : <div className="grid gap-3">{[...out].sort((a, z) => outFor(z, now).late - outFor(a, now).late || a.sent_at.localeCompare(z.sent_at)).map((r) => { const o = outFor(r, now); const got = r.lines.filter(isBack).length; return (
          <article key={r.id} aria-label={challanName(r)} className={`surface rounded-2xl border-l-4 p-4 ${o.late ? 'border-red-500' : 'border-amber-500'}`}>
            <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="font-bold">{challanName(r)}</h3><p className="truncate text-sm text-slate-700">{r.party ?? '—'}</p></div>
              <p className={`shrink-0 text-right text-sm font-semibold ${o.late ? 'text-red-700' : 'text-slate-800'}`}>{o.late ? `${o.late} day${o.late === 1 ? '' : 's'} overdue` : `${o.days} day${o.days === 1 ? '' : 's'} out`}<span className="block text-xs font-normal text-slate-600">{o.late ? `${o.days} days out` : r.expected_back ? `due ${new Date(r.expected_back).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : 'no date'}</span></p></div>
            <ul className="mt-2 space-y-1 text-sm">{r.lines.map((l) => <li key={l.id} className="flex items-baseline gap-2"><span className={`w-4 shrink-0 text-center ${isBack(l) ? 'text-emerald-700' : 'text-slate-500'}`} aria-label={isBack(l) ? 'Back' : 'Out'}>{isBack(l) ? '✓' : '·'}</span>
              <span className="min-w-0"><b>{goodsLine(l).head}</b>{l.serial ? ` · ${l.serial}` : ''}{l.problem ? <span className="text-slate-600"> · {l.problem}</span> : ''}</span></li>)}</ul>
            {got > 0 && <p className="mt-1 text-xs font-medium text-emerald-800">{got} of {r.lines.length} back</p>}
            <div className="mt-3 grid grid-cols-2 gap-2">{canWork && <Button full href={`/maintenance?receive=${r.id}`}>Receive back</Button>}<Button full kind="secondary" href={`/challan?type=repair&ids=${r.id}&back=/maintenance`}>Challan</Button></div></article>); })}</div>}
      </Section>
      <OneChallan type="repair" label="One challan for several repairs" items={out.map((r) => ({ id: r.id, no: r.repair_no === 'new' ? null : challanName(r), party: r.party ?? '—', sub: r.lines.map((l) => l.part_name).join(', ') }))} />
      <PartsRegister parts={parts} machine={mId} />
      <Section title="Hours in maintenance" action={<span className="text-sm text-slate-500">{hrs(total)} total</span>}>
        <Tabs value={days} onChange={setDays} items={[['30', '30 days'], ['90', '90 days'], ['365', '1 year']]} />
        {hours.length === 0 ? <Empty>No maintenance in the last {days} days.</Empty> : (
          <ul className="surface mt-2 divide-y divide-slate-100 rounded-2xl" aria-label="Maintenance hours per machine">{hours.map((m) => (
            <li key={m.id}><Link href={`/maintenance?machine=${m.code}`} className="flex min-h-14 items-center gap-3 px-4 py-2">
              <span className="w-14 font-semibold">{m.code}</span>
              <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-red-500" style={{ width: `${(Number(m.hours) / maxH) * 100}%` }} /></span>
              <span className="w-28 text-right text-sm"><b>{hrs(Number(m.hours))}</b> <span className="text-slate-500">· {m.times}×</span></span></Link></li>))}</ul>)}
      </Section>
      <Section title="History">
        {hist.length === 0 ? <Empty>Nothing in the last {days} days.</Empty> : <List>{hist.map((h) => h.el)}</List>}
      </Section>
      {only && <Link href="/maintenance" className="block text-center text-sm font-semibold text-slate-900 underline">All machines</Link>}
    </Page>);
}

export default function MaintenancePage() { return <Suspense><MaintenanceInner /></Suspense>; }
