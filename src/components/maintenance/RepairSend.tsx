'use client';
// Parts sent out for repair on one returnable challan (owner 24-12-2026): parts of several machines and the spare shelf together. Tap the machine, tap the part:
// name, serial, model and range fill themselves. The challan number runs from 147; a number used on paper in between can be typed.
import { useState } from 'react';
import { usePinGate } from '@/components/SignOff';
import { Button } from '@/components/ui';
import { actOnce } from '@/lib/floor';
import { COMMON_PARTS, FAULTS, goodsLine, lineFromPart, machineTag, type RegPart, type Repair, type SendLine, todayIst } from '@/lib/maintenance';
import { useNumKeys } from '@/lib/numkeys';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';

const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';
const chip = (on: boolean) => `press min-h-9 rounded-full px-3 text-sm font-medium ring-1 ring-inset ${on ? 'ui-picked' : 'bg-white text-slate-800 ring-slate-300'}`;
type M = { id: string; code: string; state: string };

export default function RepairSend({ machines, parts, parties, next, machine, done }: { machines: M[]; parts: RegPart[]; parties: { id: string; name: string }[]; next: number | null; machine: string; done: (x: { id: string; what: string; repair: Repair }) => void }) {
  const nk = useNumKeys('numeric'); const { person } = useSession(); const { gate, pinEl } = usePinGate(); const [today] = useState(() => todayIst());
  const [party, setParty] = useState(parties.length === 1 ? parties[0].id : ''); const [other, setOther] = useState(''); const [lines, setLines] = useState<SendLine[]>([]); const [from, setFrom] = useState(machine);
  const [no, setNo] = useState(''); const [taken, setTaken] = useState(''); const [vehicle, setVehicle] = useState(''); const [back, setBack] = useState(''); const [notes, setNotes] = useState(''); const [err, setErr] = useState('');
  const src = machines.find((m) => m.id === from); const used = new Set(lines.map((l) => l.part_id));
  const here = parts.filter((p) => !used.has(p.id) && (from === 'spare' ? p.status === 'spare' : p.machine_id === from && (p.status === 'fitted' || p.status === 'removed')));
  const running = src && src.state !== 'down'; const pick = here.filter((p) => !(running && p.status === 'fitted'));
  const set = (k: string, v: Partial<SendLine>) => setLines((x) => x.map((l) => (l.key === k ? { ...l, ...v } : l)));
  const typed = () => setLines((x) => [...x, { key: uuid(), part_id: null, machine_id: src?.id ?? null, machine: src?.code ?? null, part_name: '', serial: '', make: '', model: '', rating: '', qty: '1', value: '', problem: '', loose: !!running }]);
  const partyName = party === 'other' ? other.trim() : parties.find((p) => p.id === party)?.name ?? '';
  const go = () => {
    const gap = !partyName ? 'Who repairs it? Choose the party or type the name.' : !lines.length ? 'Add at least one part.' : lines.some((l) => !l.part_name.trim()) ? 'Name every part, or remove the empty line.' : null;
    setErr(gap ?? ''); if (gap || !person) return; const n = lines.length; const num = Number(no) || null;
    gate(`Challan ${num ?? next ?? ''}: ${n} part${n === 1 ? '' : 's'} to ${partyName}`, async (who) => {
      const ls = lines.map((l) => ({ part_id: l.part_id, machine_id: l.machine_id, part_name: l.part_name.trim(), serial: l.serial.trim() || null, make: l.make.trim() || null, model: l.model.trim() || null, rating: l.rating.trim() || null,
        qty: Math.max(1, Number(l.qty) || 1), value: l.value ? Number(l.value) : null, problem: l.problem.trim() || null, loose: l.loose }));
      const id = await actOnce('repair.send', { v: 2, challan_no: num && num !== next ? num : null, party_id: party === 'other' ? null : party, party_name: partyName, taken_by: taken.trim() || null, vehicle_no: vehicle.trim() || null, expected_back: back || null, notes: notes.trim() || null, lines: ls, signed_by: who.id }, person.id, { idField: 'repair_id' });
      done({ id, what: `${n} part${n === 1 ? '' : 's'} to ${partyName}`, repair: { id, repair_no: 'new', challan_no: num ?? next, status: 'out', sent_at: new Date().toISOString(), back_at: null, machine_id: null, machine: null, party: partyName, taken_by: taken.trim() || null, vehicle_no: vehicle.trim() || null,
        expected_back: back || null, notes: notes.trim() || null, back_note: null, cost: null, lines: ls.map((l, k) => ({ ...l, id: `${id}-${k}`, machine: lines[k].machine, back_serial: null, back_ok: null, returned_at: null })) } });
    });
  };
  return (
    <div className="space-y-4">
      <section className="surface space-y-3 rounded-2xl p-4">
        <div className="grid grid-cols-[1fr_7rem] gap-2">
          <label className="block"><span className="mb-1 block text-sm font-semibold">Repaired by</span><select className={input} value={party} onChange={(e) => setParty(e.target.value)} aria-label="Repaired by">
            <option value="">Choose the party…</option>{parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}<option value="other">Other (type the name)</option></select></label>
          <label className="block"><span className="mb-1 block text-sm font-semibold">Challan no.</span><input className={`${input} text-center font-semibold tabular-nums`} {...nk} value={no} onChange={(e) => setNo(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder={next ? String(next) : 'auto'} aria-label="Challan number" /></label></div>
        {party === 'other' && <input className={input} value={other} onChange={(e) => setOther(e.target.value)} aria-label="Repair party name" placeholder="Repair party name" />}
        <p className="text-xs text-slate-600">{next ? `The next number is ${next}. Type another one only when a paper challan was used in between.` : 'The number is given when it is saved.'}</p>
      </section>

      <section className="space-y-2" aria-label="Parts on this challan"><h2 className="px-1 text-[15px] font-semibold text-slate-700">Parts on this challan ({lines.length})</h2>
        {lines.map((l, i) => { const g = goodsLine(l); return (
          <div key={l.key} className="surface space-y-2 rounded-2xl p-3" aria-label={`Line ${i + 1}`}>
            <div className="flex items-start gap-2"><span className="w-5 shrink-0 pt-0.5 text-right text-sm font-semibold text-slate-600">{i + 1}</span>
              <div className="min-w-0 flex-1">{l.part_id ? <><p className="font-semibold">{g.head || '—'}</p><p className="break-words text-sm text-slate-600">{g.sub}</p></>
                : <div className="grid grid-cols-2 gap-2"><input className={input} list="common-parts" value={l.part_name} onChange={(e) => set(l.key, { part_name: e.target.value })} aria-label={`Part ${i + 1}`} placeholder={`Part ${machineTag(l.machine)}`} />
                  <input className={input} value={l.serial} onChange={(e) => set(l.key, { serial: e.target.value })} aria-label={`Serial no ${i + 1}`} placeholder="Serial no" /><input className={input} value={l.model} onChange={(e) => set(l.key, { model: e.target.value })} aria-label={`Model ${i + 1}`} placeholder="Model" />
                  <input className={input} value={l.rating} onChange={(e) => set(l.key, { rating: e.target.value })} aria-label={`Range ${i + 1}`} placeholder="Range" /></div>}</div>
              <button type="button" onClick={() => setLines((x) => x.filter((y) => y.key !== l.key))} aria-label={`Remove line ${i + 1}`} className="press h-9 w-9 shrink-0 rounded-full text-lg text-slate-600 ring-1 ring-inset ring-slate-300">×</button></div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Fault of line ${i + 1}`}>{FAULTS.map((f) => <button key={f} type="button" className={chip(l.problem === f)} aria-pressed={l.problem === f} onClick={() => set(l.key, { problem: l.problem === f ? '' : f })}>{f}</button>)}</div>
            <div className="grid grid-cols-[1fr_4rem_6rem] gap-2"><input className={input} value={l.problem} onChange={(e) => set(l.key, { problem: e.target.value })} aria-label={`Fault or purpose ${i + 1}`} placeholder="Fault or purpose" />
              <input className={`${input} text-center`} {...nk} value={l.qty} onChange={(e) => set(l.key, { qty: e.target.value.replace(/\D/g, '') })} aria-label={`Quantity ${i + 1}`} /><input className={input} {...nk} value={l.value} onChange={(e) => set(l.key, { value: e.target.value.replace(/[^\d.]/g, '') })} aria-label={`Value ${i + 1}`} placeholder="Value ₹" /></div>
          </div>); })}
        <div className="surface space-y-2 rounded-2xl p-3"><p className="text-sm font-semibold">+ Add a part</p>
          <select className={input} value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Part is from"><option value="">From which machine?</option><option value="spare">Spare stock / shelf</option>
            {machines.map((m) => <option key={m.id} value={m.id}>{m.code}{m.state === 'down' ? ' · in maintenance' : m.state === 'operational' ? ' · running' : ''}</option>)}</select>
          {from && <ul className="divide-y divide-slate-100" aria-label="Parts to add">{pick.map((p) => { const g = goodsLine({ ...p, part_name: p.slot, make: p.manufacturer }); return (
            <li key={p.id}><button type="button" onClick={() => setLines((x) => [...x, lineFromPart(p, uuid())])} className="press flex min-h-12 w-full items-center gap-2 py-1.5 text-left"><span className="min-w-0 flex-1"><b>{p.slot}</b><span className="block truncate text-xs text-slate-600">{g.sub}{p.status === 'removed' ? ' · taken out' : ''}</span></span>
              <span className="shrink-0 rounded-full bg-slate-500/10 px-3 py-1.5 text-sm font-semibold text-slate-900">+ Add</span></button></li>); })}</ul>}
          {running && <p className="rounded-xl bg-amber-500/10 p-3 text-sm text-amber-900" role="status">{src.code} is not in maintenance: its fitted parts cannot be sent. A part that is out of it already can: type it.</p>}
          {from && <button type="button" onClick={typed} className="min-h-11 text-sm font-semibold text-slate-900 underline">{pick.length ? 'Not in the list? Type it' : 'Type the part'}</button>}</div>
      </section>
      <datalist id="common-parts">{COMMON_PARTS.map((p) => <option key={p} value={p} />)}</datalist>
      <section className="surface grid gap-2 rounded-2xl p-4 sm:grid-cols-2">
        <label className="block text-sm"><span className="mb-1 block font-semibold">Expected back</span><input type="date" className={input} value={back} min={today} onChange={(e) => setBack(e.target.value)} aria-label="Expected back" /></label>
        <input className={`${input} sm:self-end`} placeholder="Taken by" value={taken} onChange={(e) => setTaken(e.target.value)} aria-label="Taken by" />
        <input className={input} placeholder="Vehicle no" value={vehicle} onChange={(e) => setVehicle(e.target.value)} aria-label="Vehicle no" /><input className={input} placeholder="Remarks" value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Remarks" />
      </section>
      {err && <p className="text-sm font-medium text-red-700" role="alert">{err}</p>}
      <Button big full onClick={go}>Send for repair · sign with PIN</Button>
      {pinEl}
    </div>);
}
