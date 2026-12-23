'use client';
// Machine maintenance (owner 09-12-2026): which machines are in maintenance and why, hours in maintenance per machine,
// parts replaced (old / new serial) and other changes, parts sent outside for repair with a returnable challan
// (RP/####, scanned to receive back). Entries work offline (outbox); the board needs internet once and is kept.
// Parts register (owner 11-12-2026, 0105): every part's serial per machine, kept up to date by part replaced and repairs.
// ?machine=<code> one machine · ?part=<code> log a part · ?repair=<code> send for repair · ?receive=<repair id>
import Link from 'next/link';
import { useNumKeys } from '@/lib/numkeys';
import { useRouter, useSearchParams } from 'next/navigation';
import { Fragment, Suspense, useCallback, useEffect, useState } from 'react';
import { useKept } from '@/lib/keep';
import Issued from '@/components/Issued';
import OneChallan from '@/components/OneChallan';
import { usePinGate } from '@/components/SignOff';
import { Button, Empty, List, Loading, Page, Row, Section, Tabs } from '@/components/ui';
import { kvGet, kvSaveSoon, memGet, memLoad, memSet } from '@/lib/db';
import { act, type Floor, type Machine, machineStatus } from '@/lib/floor';
import { COMMON_PARTS } from '@/lib/maintenance';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type MRow = { id: string; code: string; state: string; since: string | null; down_reason: string | null; hours: number; times: number; /** from the phone's floor copy (undefined = not known) */ cycle?: Machine['cycle'] };
type Ev = { id: string; mt_no: string; machine_id: string; machine: string; reason_code: string; reason_label: string; reason: string | null; open: boolean;
  started_at: string; ended_at: string | null; end_note: string | null; hours: number; started_by: string | null; ended_by: string | null };
type Part = { id: string; machine_id: string | null; machine: string | null; maintenance_id: string | null; kind: 'replaced' | 'change'; part_name: string;
  old_serial: string | null; new_serial: string | null; note: string | null; at: string; by: string | null };
type RLine = { id: string; part_name: string; serial: string | null; qty: number; problem: string | null; back_serial: string | null; back_ok: boolean | null };
type Repair = { id: string; repair_no: string; status: 'out' | 'back'; sent_at: string; back_at: string | null; machine_id: string | null; machine: string | null;
  party: string | null; taken_by: string | null; vehicle_no: string | null; expected_back: string | null; notes: string | null; back_note: string | null; cost: number | null; lines: RLine[] };
type Board = { days: number; machines: MRow[]; events: Ev[]; parts: Part[]; repairs: Repair[]; parties: { id: string; name: string; kind: string }[] };
type Days = '30' | '90' | '365';
type RegPart = { id: string; machine_id: string | null; machine: string | null; slot: string; category: string | null; description: string | null; manufacturer: string | null;
  model: string | null; serial: string | null; made: string | null; calibrated_by: string | null; medium: string | null; rating: string | null; interface: string | null;
  status: 'fitted' | 'at_repair' | 'spare' | 'removed'; since: string; note: string | null };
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
        {[...byMachine].map(([c, n], i) => <span key={c}>{i > 0 && ' · '}<Link className="font-semibold text-sky-700" href={`/maintenance?machine=${c}`}>{c}</Link> {n}</span>)}</p>}
      {(t || machine || shown.length > 0) && <div className="mt-2">{shown.length === 0 ? <Empty>{t ? `No part matches “${q.trim()}”.` : 'No parts in the register for this machine yet.'}</Empty> : (
        <ul className="surface divide-y divide-slate-100 rounded-2xl" aria-label="Parts register">{shown.map((p) => (
          <li key={p.id}><button type="button" className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left" onClick={() => setOpenId(openId === p.id ? '' : p.id)} aria-expanded={openId === p.id}>
            <span className="min-w-0 flex-1"><b>{!machine && p.machine ? `${p.machine} · ` : ''}{p.slot}</b>
              <span className="block truncate text-sm text-slate-500">{[p.manufacturer, p.model].filter(Boolean).join(' · ') || p.description}</span></span>
            <span className="text-right"><span className="block font-mono font-semibold">{p.serial ?? '—'}</span>
              {p.status !== 'fitted' && <span className={`text-xs font-semibold ${p.status === 'at_repair' ? 'text-amber-700' : p.status === 'removed' ? 'text-red-700' : 'text-slate-600'}`}>{STATUS[p.status]}</span>}</span></button>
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
function NotDown({ b, code, what }: { b: Board; code: string | null; what: string }) {
  return code ? <p className={`rounded-xl p-3 text-sm font-medium ${isRunning(b, code) ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900'}`} role="alert">{downMsg(b, code, what)}</p> : null;
}

/** a part replaced (old → new serial) or any other change on a machine */
function PartForm({ b, parts, machine, done }: { b: Board; parts: RegPart[]; machine: string; done: (p: Part | null) => void }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const [m, setM] = useState(machine); const [kind, setKind] = useState<'replaced' | 'change'>('replaced');
  const [name, setName] = useState(''); const [oldS, setOldS] = useState(''); const [newS, setNewS] = useState(''); const [note, setNote] = useState(''); const [err, setErr] = useState('');
  const fitted = parts.filter((p) => p.machine_id === m && p.status === 'fitted');
  const go = () => {
    setErr('');
    if (!m) return setErr('Choose the machine.');
    if (notDown(b, m)) return setErr(downMsg(b, notDown(b, m)!, 'log the part'));
    if (!name.trim()) return setErr(kind === 'replaced' ? 'Which part was replaced?' : 'What was changed?');
    if (!person) return;
    const code = b.machines.find((x) => x.id === m)?.code ?? '';
    gate(kind === 'replaced' ? `${code}: ${name.trim()} replaced` : `${code}: change noted`, async () => {
      const id = uuid(); const open = b.events.find((e) => e.machine_id === m && e.open);
      await act('maintenance.part', { id, machine_id: m, maintenance_id: open?.id ?? null, kind, part_name: name.trim(), old_serial: kind === 'replaced' ? oldS.trim() || null : null,
        new_serial: kind === 'replaced' ? newS.trim() || null : null, note: note.trim() || null }, person.id);
      done({ id, machine_id: m, machine: code, maintenance_id: open?.id ?? null, kind, part_name: name.trim(), old_serial: oldS.trim() || null, new_serial: newS.trim() || null,
        note: note.trim() || null, at: new Date().toISOString(), by: person.name });
    });
  };
  return (
    <div className="space-y-4">
      <section className="surface space-y-3 rounded-2xl p-4">
        <MachinePick b={b} value={m} set={setM} />
        <NotDown b={b} code={m ? notDown(b, m) : null} what="log the part" />
        <Tabs value={kind} onChange={setKind} items={[['replaced', 'Part replaced'], ['change', 'Other change']]} />
        {kind === 'replaced' && fitted.length > 0 && <label className="block"><span className="mb-1 block text-sm font-semibold">Which part (from the register)</span>
          <select className={input} value={fitted.find((p) => p.slot === name && (p.serial ?? '') === oldS)?.id ?? ''} aria-label="Part from register"
            onChange={(e) => { const p = fitted.find((x) => x.id === e.target.value); if (p) { setName(p.slot); setOldS(p.serial ?? ''); } }}>
            <option value="">Choose, or type below…</option>{fitted.map((p) => <option key={p.id} value={p.id}>{p.slot} · {p.serial ?? 'no serial'}</option>)}</select></label>}
        <label className="block"><span className="mb-1 block text-sm font-semibold">{kind === 'replaced' ? 'Part' : 'What was changed'}</span>
          <input className={input} list="common-parts" value={name} onChange={(e) => setName(e.target.value)} aria-label={kind === 'replaced' ? 'Part' : 'What was changed'}
            placeholder={kind === 'replaced' ? 'e.g. Vacuum pump' : 'e.g. Recipe pressure set to 120 torr'} />
          <datalist id="common-parts">{COMMON_PARTS.map((p) => <option key={p} value={p} />)}</datalist></label>
        {kind === 'replaced' && <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="mb-1 block text-sm font-semibold">Old serial no</span><input className={input} value={oldS} onChange={(e) => setOldS(e.target.value)} aria-label="Old serial no" placeholder="Removed" /></label>
          <label className="block"><span className="mb-1 block text-sm font-semibold">New serial no</span><input className={input} value={newS} onChange={(e) => setNewS(e.target.value)} aria-label="New serial no" placeholder="Fitted" /></label></div>}
        <input className={input} value={note} onChange={(e) => setNote(e.target.value)} aria-label="Notes" placeholder="Notes (why, who supplied it…)" />
      </section>
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <Button big full onClick={go}>Save · sign with PIN</Button>
      {pinEl}
    </div>);
}

/** machine parts sent outside for repair: one returnable challan */
function RepairSend({ b, parts, machine, done }: { b: Board; parts: RegPart[]; machine: string; done: (x: { id: string; what: string; repair: Repair } | null) => void }) {
  const nk = useNumKeys('numeric');
  const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const [m, setM] = useState(machine); const [party, setParty] = useState(b.parties.length === 1 ? b.parties[0].id : ''); const [other, setOther] = useState('');
  const [rows, setRows] = useState([{ part: '', serial: '', qty: '1', problem: '' }]);
  const [taken, setTaken] = useState(''); const [vehicle, setVehicle] = useState(''); const [back, setBack] = useState(''); const [notes, setNotes] = useState(''); const [err, setErr] = useState('');
  const lines = rows.filter((r) => r.part.trim());
  const reg = parts.filter((p) => p.serial && p.status !== 'removed' && p.status !== 'at_repair' && (!m || p.machine_id === m));
  const set = (i: number, k: 'part' | 'serial' | 'qty' | 'problem', v: string) => setRows((x) => x.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const go = () => {
    setErr('');
    const partyName = party === 'other' ? other.trim() : b.parties.find((p) => p.id === party)?.name ?? '';
    if (!partyName) return setErr('Who repairs it? Choose the party or type the name.');
    if (!lines.length) return setErr('Add at least one part.');
    if (m && notDown(b, m)) return setErr(downMsg(b, notDown(b, m)!, 'send its part for repair'));
    // a serial from the register that is fitted on a working machine
    for (const l of lines) { const p = parts.find((x) => x.serial && x.status === 'fitted' && x.machine_id && x.serial.toLowerCase() === l.serial.trim().toLowerCase());
      if (p && notDown(b, p.machine_id!)) return setErr(`${l.part.trim()} (${p.serial}) is fitted on ${p.machine}. ${downMsg(b, notDown(b, p.machine_id!)!, 'send it for repair')}`); }
    if (!person) return;
    const code = b.machines.find((x) => x.id === m)?.code ?? null;
    gate(`Send ${lines.length} part${lines.length === 1 ? '' : 's'} to ${partyName} for repair`, async () => {
      const id = uuid(); const open = m ? b.events.find((e) => e.machine_id === m && e.open) : undefined;
      const ls = lines.map((r) => ({ part_name: r.part.trim(), serial: r.serial.trim() || null, qty: Math.max(1, Number(r.qty) || 1), problem: r.problem.trim() || null }));
      await act('repair.send', { repair_id: id, machine_id: m || null, maintenance_id: open?.id ?? null, party_id: party === 'other' ? null : party, party_name: partyName,
        taken_by: taken.trim() || null, vehicle_no: vehicle.trim() || null, expected_back: back || null, notes: notes.trim() || null, lines: ls }, person.id);
      done({ id, what: `${ls.map((l) => l.part_name).join(', ')} to ${partyName}`, repair: { id, repair_no: 'new', status: 'out', sent_at: new Date().toISOString(), back_at: null, machine_id: m || null,
        machine: code, party: partyName, taken_by: taken.trim() || null, vehicle_no: vehicle.trim() || null, expected_back: back || null, notes: notes.trim() || null, back_note: null, cost: null,
        lines: ls.map((l, k) => ({ id: `${id}-${k}`, ...l, back_serial: null, back_ok: null })) } });
    });
  };
  return (
    <div className="space-y-4">
      <section className="surface space-y-3 rounded-2xl p-4">
        <MachinePick b={b} value={m} set={setM} optional />
        <NotDown b={b} code={m ? notDown(b, m) : null} what="send its part for repair" />
        <label className="block"><span className="mb-1 block text-sm font-semibold">Repaired by</span>
          <select className={input} value={party} onChange={(e) => setParty(e.target.value)} aria-label="Repaired by">
            <option value="">Choose the repair party…</option>{b.parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}<option value="other">Other (type the name)</option></select></label>
        {party === 'other' && <input className={input} value={other} onChange={(e) => setOther(e.target.value)} aria-label="Repair party name" placeholder="Repair party name" />}
        {b.parties.length === 0 && <p className="text-xs text-slate-500">Tip: add repair shops in Admin → Parties (type: Repair / service party) to have their address and GSTIN on the challan.</p>}
      </section>
      <section className="surface space-y-3 rounded-2xl p-4">
        <span className="block text-sm font-semibold">Parts</span>
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[1fr_5rem] gap-2 border-b border-slate-100 pb-3 last:border-0 last:pb-0">
            <input className={input} list="common-parts" value={r.part} onChange={(e) => set(i, 'part', e.target.value)} aria-label={`Part ${i + 1}`} placeholder="Part" />
            <input className={input} {...nk} value={r.qty} onChange={(e) => set(i, 'qty', e.target.value.replace(/\D/g, ''))} aria-label={`Quantity ${i + 1}`} />
            <input className={input} list="reg-serials" value={r.serial} aria-label={`Serial no ${i + 1}`} placeholder="Serial no"
              onChange={(e) => { const v = e.target.value; set(i, 'serial', v); const p = reg.find((x) => x.serial?.toLowerCase() === v.trim().toLowerCase()); if (p && !r.part.trim()) set(i, 'part', p.slot); }} />
            <span />
            <input className={`${input} col-span-2`} value={r.problem} onChange={(e) => set(i, 'problem', e.target.value)} aria-label={`Problem ${i + 1}`} placeholder="Problem (e.g. not holding vacuum)" />
          </div>))}
        <datalist id="common-parts">{COMMON_PARTS.map((p) => <option key={p} value={p} />)}</datalist>
        <datalist id="reg-serials">{reg.map((p) => <option key={p.id} value={p.serial ?? ''}>{`${p.machine ?? ''} ${p.slot}`.trim()}</option>)}</datalist>
        <button type="button" onClick={() => setRows((x) => [...x, { part: '', serial: '', qty: '1', problem: '' }])} className="min-h-11 text-sm font-semibold text-sky-700">+ Another part</button>
      </section>
      <section className="surface grid gap-2 rounded-2xl p-4 sm:grid-cols-2">
        <input className={input} placeholder="Taken by" value={taken} onChange={(e) => setTaken(e.target.value)} aria-label="Taken by" />
        <input className={input} placeholder="Vehicle no" value={vehicle} onChange={(e) => setVehicle(e.target.value)} aria-label="Vehicle no" />
        <label className="block text-sm"><span className="mb-1 block font-semibold">Expected back</span><input type="date" className={input} value={back} onChange={(e) => setBack(e.target.value)} aria-label="Expected back" /></label>
        <input className={`${input} sm:self-end`} placeholder="Remarks" value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Remarks" />
      </section>
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <Button big full onClick={go}>Send for repair · sign with PIN</Button>
      {pinEl}
    </div>);
}

function RepairBack({ r, done }: { r: Repair; done: () => void }) {
  const nk = useNumKeys();
  const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const [ls, setLs] = useState<Record<string, { serial: string; ok: boolean }>>(() => Object.fromEntries(r.lines.map((l) => [l.id, { serial: l.serial ?? '', ok: true }])));
  const [cost, setCost] = useState(''); const [note, setNote] = useState('');
  return (
    <div className="space-y-4">
      <section className="surface space-y-3 rounded-2xl p-4">
        <p className="text-sm text-slate-600">{r.party ?? '—'}{r.machine ? ` · ${r.machine}` : ''} · sent {day(r.sent_at)}</p>
        {r.lines.map((l) => (
          <div key={l.id} className="space-y-2 border-b border-slate-100 pb-3 last:border-0 last:pb-0">
            <p><b>{l.part_name}</b>{l.qty > 1 ? ` × ${l.qty}` : ''} <span className="text-sm text-slate-500">{l.serial ? `· ${l.serial}` : ''}{l.problem ? ` · ${l.problem}` : ''}</span></p>
            <div className="grid grid-cols-[1fr_auto] items-center gap-2">
              <input className={input} value={ls[l.id]?.serial ?? ''} onChange={(e) => setLs((x) => ({ ...x, [l.id]: { ...x[l.id], serial: e.target.value } }))} aria-label={`${l.part_name} serial back`} placeholder="Serial no back" />
              <label className="flex min-h-12 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={ls[l.id]?.ok ?? true} onChange={(e) => setLs((x) => ({ ...x, [l.id]: { ...x[l.id], ok: e.target.checked } }))} aria-label={`${l.part_name} repaired`} />Repaired</label>
            </div>
          </div>))}
        <div className="grid grid-cols-2 gap-2">
          <input className={input} {...nk} value={cost} onChange={(e) => setCost(e.target.value.replace(/[^\d.]/g, ''))} aria-label="Repair cost" placeholder="Cost ₹ (optional)" />
          <input className={input} value={note} onChange={(e) => setNote(e.target.value)} aria-label="Remarks" placeholder="Remarks" />
        </div>
      </section>
      <Button big full onClick={() => person && gate(`Receive ${r.repair_no} back`, async () => {
        await act('repair.back', { repair_id: r.id, repair_no: r.repair_no, note: note.trim() || null, cost: cost ? Number(cost) : null,
          lines: Object.fromEntries(Object.entries(ls).map(([k, v]) => [k, { back_serial: v.serial.trim() || null, ok: v.ok }])) }, person.id);
        done();
      })}>Received back · sign with PIN</Button>
      {pinEl}
    </div>);
}

function MaintenanceInner() {
  const sp = useSearchParams(); const router = useRouter(); const { can, person } = useSession();
  const [days, setDays] = useKept<Days>('maintenance.days', '30'); const { b, err, load, local } = useBoard(days); const { parts, loadParts } = useParts();
  const [mode, setMode] = useState<'list' | 'part' | 'repair'>(sp.get('part') !== null ? 'part' : sp.get('repair') !== null ? 'repair' : 'list');
  const [sent, setSent] = useState<{ id: string; what: string } | null>(null);
  const only = sp.get('machine'); const receiveId = sp.get('receive');
  const close = () => { setMode('list'); setSent(null); if (sp.get('part') !== null || sp.get('repair') !== null || receiveId) router.replace(only ? `/maintenance?machine=${only}` : '/maintenance'); void load(); setTimeout(() => void loadParts(), 4000); };
  const canWork = can('machine.maintenance') && !!person;
  if (sent) return <Page title="Maintenance"><Issued type="repair" title="Sent for repair" ids={[sent.id]} what={sent.what} done={close} /></Page>;
  if (!b) return <Page back title="Maintenance">{err ? <p className="text-red-600" role="alert">{err}</p> : <Loading text="Loading…" />}</Page>;
  const codeOf = (c: string | null) => b.machines.find((m) => m.code === c)?.id ?? '';
  if (mode === 'part' && canWork) return <Page title="Log part / change" action={<Button kind="ghost" onClick={close}>Close</Button>}><PartForm b={b} parts={parts} machine={codeOf(sp.get('part') || only)} done={(p) => { if (p) local((x) => ({ ...x, parts: [p, ...x.parts] })); close(); }} /></Page>;
  if (mode === 'repair' && canWork) return <Page title="Send for repair" action={<Button kind="ghost" onClick={close}>Close</Button>}><RepairSend b={b} parts={parts} machine={codeOf(sp.get('repair') || only)} done={(x) => { if (!x) return close(); local((y) => ({ ...y, repairs: [x.repair, ...y.repairs] })); setSent(x); }} /></Page>;
  const rec = receiveId ? b.repairs.find((r) => r.id === receiveId) : null;
  if (rec && rec.status === 'out' && canWork) return (
    <Page title={`Receive ${rec.repair_no}`} action={<span className="flex gap-2"><Button kind="secondary" href={`/challan?type=repair&ids=${rec.id}&back=/maintenance`}>Challan</Button><Button kind="ghost" onClick={close}>Close</Button></span>}>
      <RepairBack r={rec} done={() => { local((x) => ({ ...x, repairs: x.repairs.map((y) => (y.id === rec.id ? { ...y, status: 'back' as const, back_at: new Date().toISOString() } : y)) })); close(); }} /></Page>);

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
      el: <Row key={p.id} chevron={false} tone={p.kind === 'replaced' ? 'blue' : 'violet'} wrap title={<span>{p.machine ?? '—'} · {p.kind === 'replaced' ? `${p.part_name} replaced` : p.part_name}</span>}
        sub={`${p.kind === 'replaced' ? `Serial ${p.old_serial ?? '—'} → ${p.new_serial ?? '—'} · ` : ''}${day(p.at)}${p.by ? ` · ${p.by}` : ''}${p.note ? ` · ${p.note}` : ''}`} /> })),
    ...b.repairs.filter((r) => r.status === 'back' && (!mId || r.machine_id === mId)).map((r) => ({ at: r.back_at ?? r.sent_at, key: r.id,
      el: <Row key={r.id} href={`/challan?type=repair&ids=${r.id}&back=/maintenance`} tone="green" wrap title={<span>{r.repair_no} · back from {r.party ?? '—'}</span>}
        sub={`${r.lines.map((l) => `${l.part_name}${l.back_ok === false ? ' (not repaired)' : ''}`).join(', ')}${r.machine ? ` · ${r.machine}` : ''} · back ${r.back_at ? day(r.back_at) : ''}${r.cost != null ? ` · ₹${r.cost}` : ''}`} /> })),
  ].sort((a, z) => z.at.localeCompare(a.at));
  return (
    <Page back title={only ? `Maintenance · ${only}` : 'Maintenance'} sub={`${open.length} in maintenance · ${out.length} out for repair`}>
      {canWork && <div className="grid grid-cols-2 gap-2">
        <Button full onClick={() => setMode('part')}>Log part / change</Button><Button full kind="secondary" onClick={() => setMode('repair')}>Send for repair</Button></div>}
      {rec && rec.status === 'back' && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900" role="status">{rec.repair_no} is already received back.</p>}
      <Section title={`In maintenance now (${open.length})`}>
        {open.length === 0 ? <Empty>No machine is in maintenance.</Empty> : <List>{open.map((e) => (
          <Row key={e.id} href={`/machine?code=${e.machine}`} tone="red" wrap title={<span>{e.machine} · {e.reason_label}</span>}
            sub={`${e.reason ? `${e.reason} · ` : ''}since ${day(e.started_at)}${e.started_by ? ` · ${e.started_by}` : ''}`}
            right={<b className="text-red-700">{hrs(liveHours(e.started_at))}</b>} />))}</List>}
      </Section>
      <Section title={`Out for repair (${out.length})`}>
        {out.length === 0 ? <Empty>No part is out for repair.</Empty> : <List>{out.map((r) => (
          <Row key={r.id} href={canWork ? `/maintenance?receive=${r.id}` : `/challan?type=repair&ids=${r.id}&back=/maintenance`} tone="amber" wrap
            title={<span>{r.repair_no === 'new' ? 'New (no. on sync)' : r.repair_no} · {r.party ?? '—'}</span>}
            sub={`${r.lines.map((l) => `${l.part_name}${l.serial ? ` (${l.serial})` : ''}`).join(', ')}${r.machine ? ` · ${r.machine}` : ''} · sent ${day(r.sent_at)}${r.expected_back ? ` · due ${new Date(r.expected_back).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}`} />))}</List>}
      </Section>
      <OneChallan type="repair" label="One challan for several repairs" items={out.map((r) => ({ id: r.id, no: r.repair_no === 'new' ? null : r.repair_no, party: r.party ?? '—', sub: r.lines.map((l) => l.part_name).join(', ') }))} />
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
      {only && <Link href="/maintenance" className="block text-center text-sm font-semibold text-sky-700">All machines</Link>}
    </Page>);
}

export default function MaintenancePage() { return <Suspense><MaintenanceInner /></Suspense>; }
