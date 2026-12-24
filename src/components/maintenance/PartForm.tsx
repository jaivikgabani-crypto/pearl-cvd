'use client';
// A part replaced on a machine in maintenance, or any other change. Every new part says where it came from (owner 24-12-2026): spare stock, another machine
// (also a running one: owner 24-12-2026), back from repair or bought new. Both machines' parts register follow.
import { useState } from 'react';
import { usePinGate } from '@/components/SignOff';
import { Button, Tabs } from '@/components/ui';
import { act } from '@/lib/floor';
import { COMMON_PARTS, partChoices, partGap, type PartLog, type RegPart, type Source, SOURCES } from '@/lib/maintenance';
import { useNumKeys } from '@/lib/numkeys';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';

const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';
const tile = (on: boolean) => `press min-h-14 rounded-2xl px-3 py-2 text-left ring-1 ring-inset ${on ? 'bg-sky-700 text-white ring-sky-700' : 'bg-white text-slate-900 ring-slate-300'}`;
const chip = (on: boolean) => `press min-h-10 rounded-full px-3.5 text-sm font-medium ring-1 ring-inset ${on ? 'bg-sky-700 text-white ring-sky-700' : 'bg-white text-slate-800 ring-slate-300'}`;
const L = ({ t, children }: { t: string; children: React.ReactNode }) => <label className="block"><span className="mb-1 block text-sm font-semibold">{t}</span>{children}</label>;

export default function PartForm({ machines, openId, parts, machine, notDown, picker, done }: { machines: { id: string; code: string; state: string }[]; openId: (machineId: string) => string | null; parts: RegPart[]; machine: string;
  /** why this machine cannot get a part now, or null */ notDown: (id: string) => string | null; picker: (value: string, set: (v: string) => void) => React.ReactNode; done: (p: PartLog) => void }) {
  const nk = useNumKeys(); const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const [m, setM] = useState(machine); const [kind, setKind] = useState<'replaced' | 'change'>('replaced');
  const [name, setName] = useState(''); const [oldId, setOldId] = useState(''); const [oldS, setOldS] = useState(''); const [oldTo, setOldTo] = useState<'removed' | 'spare' | 'donor'>('removed');
  const [source, setSource] = useState<Source | ''>(''); const [donor, setDonor] = useState(''); const [partId, setPartId] = useState(''); const [newS, setNewS] = useState('');
  const [make, setMake] = useState(''); const [model, setModel] = useState(''); const [supplier, setSupplier] = useState(''); const [cost, setCost] = useState(''); const [note, setNote] = useState(''); const [err, setErr] = useState('');
  const fitted = parts.filter((p) => p.machine_id === m && p.status === 'fitted'); const code = machines.find((x) => x.id === m)?.code ?? ''; const donorCode = machines.find((x) => x.id === donor)?.code ?? '';
  const choices = source ? partChoices(parts, source, name, m, donor || undefined) : []; const chosen = choices.find((p) => p.id === partId);
  const pick = (s: Source) => { setSource(s); setPartId(''); setNewS(''); if (s !== 'machine') { setDonor(''); if (oldTo === 'donor') setOldTo('removed'); } };
  const blocked = m ? notDown(m) : null; const hasOld = !!oldId || !!oldS.trim();
  const go = () => {
    const gap = blocked ?? partGap({ machine: m, name, kind, source, donor, partId, serial: newS, oldPartId: oldId, oldTo }); setErr(gap ?? ''); if (gap || !person) return;
    const rep = kind === 'replaced'; const serial = chosen?.serial ?? (newS.trim() || null); const old = fitted.find((p) => p.id === oldId)?.serial ?? (oldS.trim() || null);
    const from = source === 'machine' ? ` from ${donorCode}` : source === 'new' ? ' (new)' : source === 'spare' ? ' from spare stock' : ' back from repair';
    gate(rep ? `${code}: ${name.trim()}${from}` : `${code}: change noted`, async (who) => {
      const id = uuid(); const data = source === 'new' && rep ? { make: make.trim() || null, model: model.trim() || null, supplier: supplier.trim() || null, cost: cost ? Number(cost) : null } : {};
      await act('maintenance.part', { id, machine_id: m, maintenance_id: openId(m), kind, part_name: name.trim(), note: note.trim() || null, signed_by: who.id,
        ...(rep ? { source, donor_machine_id: donor || null, part_id: partId || null, new_serial: serial, old_part_id: oldId || null, old_serial: old, old_to: hasOld ? oldTo : null, ...data } : {}) }, person.id);
      done({ id, machine_id: m, machine: code, maintenance_id: openId(m), kind, part_name: name.trim(), old_serial: rep ? old : null, new_serial: rep ? serial : null, note: note.trim() || null, at: new Date().toISOString(), by: who.name,
        source: rep ? source || null : null, other_machine: donorCode || null, old_to: rep && hasOld ? oldTo : null });
    });
  };
  const label = (p: RegPart) => [source === 'machine' && !donor ? p.machine : null, p.slot, p.serial ?? 'no serial', p.model].filter(Boolean).join(' · ');
  return (
    <div className="space-y-4">
      <section className="surface space-y-3 rounded-2xl p-4">
        {picker(m, (v) => { setM(v); setOldId(''); setOldS(''); setPartId(''); })}
        {blocked && <p className="rounded-xl bg-amber-500/10 p-3 text-sm font-medium text-amber-900" role="alert">{blocked}</p>}
        <Tabs value={kind} onChange={setKind} items={[['replaced', 'Part replaced'], ['change', 'Other change']]} />
        {kind === 'replaced' && fitted.length > 0 && <L t="1 · Which part comes out">
          <select className={input} value={oldId} aria-label="Part from register" onChange={(e) => { const p = fitted.find((x) => x.id === e.target.value); setOldId(e.target.value); if (p) { setName(p.slot); setOldS(p.serial ?? ''); } }}>
            <option value="">Choose, or type below…</option>{fitted.map((p) => <option key={p.id} value={p.id}>{p.slot} · {p.serial ?? 'no serial'}</option>)}</select></L>}
        {!(kind === 'replaced' && oldId) && <div className={kind === 'replaced' ? 'grid grid-cols-2 gap-2' : ''}>
          <L t={kind === 'replaced' ? 'Part' : 'What was changed'}><input className={input} list="common-parts" value={name} onChange={(e) => setName(e.target.value)} aria-label={kind === 'replaced' ? 'Part' : 'What was changed'}
            placeholder={kind === 'replaced' ? 'e.g. Vacuum pump' : 'e.g. Recipe pressure set to 120 torr'} /></L>
          {kind === 'replaced' && <L t="Old serial no"><input className={input} value={oldS} onChange={(e) => setOldS(e.target.value)} aria-label="Old serial no" placeholder="If known" /></L>}</div>}
        <datalist id="common-parts">{COMMON_PARTS.map((p) => <option key={p} value={p} />)}</datalist>
      </section>
      {kind === 'replaced' && <section className="surface space-y-3 rounded-2xl p-4">
        <p className="text-sm font-semibold">2 · Where does the new part come from?</p>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Source of the new part">{SOURCES.map(([k, t, s]) => <button key={k} type="button" aria-pressed={source === k} className={tile(source === k)} onClick={() => pick(k)}>
          <span className="block font-semibold">{t}</span><span className={`block text-xs ${source === k ? 'text-white' : 'text-slate-600'}`}>{s}</span></button>)}</div>
        {source === 'machine' && <L t="Taken from"><select className={input} value={donor} onChange={(e) => { setDonor(e.target.value); setPartId(''); }} aria-label="Taken from machine">
          <option value="">Choose the machine…</option>{machines.filter((x) => x.id !== m).map((x) => <option key={x.id} value={x.id}>{x.code}{x.state === 'operational' ? ' · running' : x.state === 'down' ? ' · in maintenance' : ''}</option>)}</select></L>}
        {source === 'machine' && machines.find((x) => x.id === donor)?.state === 'operational' && <p className="rounded-xl bg-amber-500/10 p-3 text-sm text-amber-900" role="status">{donorCode} is running. The part is taken off its parts list now; {donorCode} keeps running.</p>}
        {(source === 'spare' || source === 'repair' || (source === 'machine' && donor)) && (choices.length
          ? <L t="Which part goes in"><select className={input} value={partId} onChange={(e) => { setPartId(e.target.value); const p = choices.find((x) => x.id === e.target.value); if (p) { setNewS(p.serial ?? ''); if (!name.trim()) setName(p.slot); } }} aria-label="Part that goes in">
              <option value="">Choose, or type the serial below…</option>{choices.map((p) => <option key={p.id} value={p.id}>{label(p)}</option>)}</select></L>
          : <p className="text-sm text-slate-600">{source === 'machine' ? `${donorCode} has no parts in the register.` : source === 'repair' ? 'No repaired part is waiting. Receive the repair back first, or type the serial no.' : 'No spare part is in the register yet. Type the serial no: it is added.'}</p>)}
        {source && !partId && (source !== 'machine' || donor) && <L t="New serial no"><input className={input} value={newS} onChange={(e) => setNewS(e.target.value)} aria-label="New serial no" placeholder="On the part's plate" /></L>}
        {source === 'new' && <div className="grid grid-cols-2 gap-2">
          <input className={input} value={make} onChange={(e) => setMake(e.target.value)} aria-label="Make" placeholder="Make" /><input className={input} value={model} onChange={(e) => setModel(e.target.value)} aria-label="Model" placeholder="Model" />
          <input className={input} value={supplier} onChange={(e) => setSupplier(e.target.value)} aria-label="Supplier" placeholder="Bought from" /><input className={input} {...nk} value={cost} onChange={(e) => setCost(e.target.value.replace(/[^\d.]/g, ''))} aria-label="Cost" placeholder="Cost ₹" /></div>}
      </section>}
      {kind === 'replaced' && hasOld && <section className="surface space-y-2 rounded-2xl p-4"><p className="text-sm font-semibold">3 · Where does the old part go?</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Old part goes to">
          <button type="button" className={chip(oldTo === 'removed')} aria-pressed={oldTo === 'removed'} onClick={() => setOldTo('removed')}>Out of use</button><button type="button" className={chip(oldTo === 'spare')} aria-pressed={oldTo === 'spare'} onClick={() => setOldTo('spare')}>Spare stock</button>
          {source === 'machine' && donor && <button type="button" className={chip(oldTo === 'donor')} aria-pressed={oldTo === 'donor'} onClick={() => setOldTo('donor')}>Fitted on {donorCode}</button>}</div>
        <p className="text-xs text-slate-600">For repair: choose Spare stock here, then “To repair” to send it with a challan.</p></section>}
      <input className={input} value={note} onChange={(e) => setNote(e.target.value)} aria-label="Notes" placeholder="Notes (why…)" />
      {err && <p className="text-sm font-medium text-red-700" role="alert">{err}</p>}
      <Button big full onClick={go}>Save · sign with PIN</Button>
      {pinEl}
    </div>);
}
