'use client';
// Parts back from repair, one by one (owner 24-12-2026): tick what came back, say where each part goes (a machine in maintenance, spare stock, out of use),
// with its cost and a note. What is not ticked stays out on the same challan.
import { useState } from 'react';
import { usePinGate } from '@/components/SignOff';
import { Button } from '@/components/ui';
import { act } from '@/lib/floor';
import { challanName, goodsLine, isBack, mday, outFor, type Repair } from '@/lib/maintenance';
import { useNumKeys } from '@/lib/numkeys';
import { useSession } from '@/lib/session';

const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';
const chip = (on: boolean) => `press min-h-10 rounded-full px-3.5 text-sm font-medium ring-1 ring-inset ${on ? 'bg-sky-700 text-white ring-sky-700' : 'bg-white text-slate-800 ring-slate-300'}`;
type F = { on: boolean; ok: boolean; to: 'machine' | 'spare' | 'scrap'; machine_id: string; serial: string; cost: string; note: string };

export default function RepairBack({ r, machines, done }: { r: Repair; machines: { id: string; code: string; state: string }[]; done: (left: number) => void }) {
  const nk = useNumKeys(); const { person } = useSession(); const { gate, pinEl } = usePinGate(); const [now] = useState(() => Date.now());
  const out = r.lines.filter((l) => !isBack(l)); const home = r.lines.filter(isBack); const down = machines.filter((m) => m.state === 'down'); const isDown = (id?: string | null) => down.some((m) => m.id === id);
  const [f, setF] = useState<Record<string, F>>(() => Object.fromEntries(out.map((l) => [l.id, { on: out.length === 1, ok: true, to: isDown(l.machine_id) ? 'machine' : 'spare', machine_id: isDown(l.machine_id) ? l.machine_id! : '', serial: l.serial ?? '', cost: '', note: '' }])));
  const [note, setNote] = useState(''); const [err, setErr] = useState(''); const set = (id: string, v: Partial<F>) => setF((x) => ({ ...x, [id]: { ...x[id], ...v } }));
  const ticked = out.filter((l) => f[l.id]?.on); const late = outFor(r, now);
  const save = () => { const gap = !ticked.length ? 'Tick the parts that came back.' : ticked.some((l) => f[l.id].to === 'machine' && !f[l.id].machine_id) ? 'On which machine is it fitted?' : null; setErr(gap ?? ''); if (gap || !person) return;
    gate(`${challanName(r)}: ${ticked.length} part${ticked.length === 1 ? '' : 's'} back`, async (who) => {
      await act('repair.back', { v: 2, repair_id: r.id, repair_no: challanName(r), note: note.trim() || null, signed_by: who.id, lines: Object.fromEntries(ticked.map((l) => { const x = f[l.id];
        return [l.id, { to: x.to, machine_id: x.to === 'machine' ? x.machine_id : null, back_serial: x.serial.trim() || null, ok: x.ok, cost: x.cost ? Number(x.cost) : null, note: x.note.trim() || null }]; })) }, person.id);
      done(out.length - ticked.length); }); };
  return (
    <div className="space-y-4">
      <p className="px-1 text-sm text-slate-700">{r.party ?? '—'} · sent {mday(r.sent_at)} · <span className={late.late ? 'font-semibold text-red-700' : ''}>{late.text}</span></p>
      {out.length > 1 && <button type="button" className="min-h-11 px-1 text-sm font-semibold text-sky-700" onClick={() => setF((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, { ...v, on: ticked.length < out.length }])))}>{ticked.length < out.length ? `All ${out.length} came back` : 'Untick all'}</button>}
      {out.map((l) => { const x = f[l.id]; const g = goodsLine(l); return (
        <section key={l.id} aria-label={g.head} className={`surface space-y-3 rounded-2xl p-4 ${x.on ? 'ring-2 ring-sky-600/60' : ''}`}>
          <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="h-6 w-6 shrink-0" checked={x.on} onChange={(e) => set(l.id, { on: e.target.checked })} aria-label={`${g.head} came back`} />
            <span className="min-w-0"><b>{g.head}</b>{l.qty > 1 ? ` × ${l.qty}` : ''}<span className="block break-words text-sm text-slate-600">{[g.sub, l.problem].filter(Boolean).join(' · ')}</span></span></label>
          {x.on && <>
            <div className="flex flex-wrap gap-2" role="group" aria-label={`Result ${g.head}`}><button type="button" className={chip(x.ok)} aria-pressed={x.ok} onClick={() => set(l.id, { ok: true })}>Repaired</button><button type="button" className={chip(!x.ok)} aria-pressed={!x.ok} onClick={() => set(l.id, { ok: false, to: x.to === 'machine' ? 'spare' : x.to })}>Not repaired</button></div>
            <div><p className="mb-1 text-sm font-semibold">Where does it go?</p><div className="flex flex-wrap gap-2" role="group" aria-label={`Goes to ${g.head}`}>
              <button type="button" className={`${chip(x.to === 'machine')} disabled:opacity-50`} disabled={!down.length} aria-pressed={x.to === 'machine'} onClick={() => set(l.id, { to: 'machine', machine_id: x.machine_id || (isDown(l.machine_id) ? l.machine_id! : down.length === 1 ? down[0].id : '') })}>On a machine</button>
              <button type="button" className={chip(x.to === 'spare')} aria-pressed={x.to === 'spare'} onClick={() => set(l.id, { to: 'spare' })}>Spare stock</button><button type="button" className={chip(x.to === 'scrap')} aria-pressed={x.to === 'scrap'} onClick={() => set(l.id, { to: 'scrap' })}>Out of use</button></div>
              {x.to === 'machine' ? <select className={`${input} mt-2`} value={x.machine_id} onChange={(e) => set(l.id, { machine_id: e.target.value })} aria-label={`Machine for ${g.head}`}><option value="">Which machine…</option>{down.map((m) => <option key={m.id} value={m.id}>{m.code} · in maintenance</option>)}</select>
                : l.machine && !isDown(l.machine_id) && <p className="mt-1 text-xs text-slate-600">{l.machine} is not in maintenance now, so the part waits in spare stock.</p>}</div>
            <div className="grid grid-cols-2 gap-2"><input className={input} value={x.serial} onChange={(e) => set(l.id, { serial: e.target.value })} aria-label={`${l.part_name} serial back`} placeholder="Serial no back" /><input className={input} {...nk} value={x.cost} onChange={(e) => set(l.id, { cost: e.target.value.replace(/[^\d.]/g, '') })} aria-label={`${l.part_name} cost`} placeholder="Cost ₹" />
              <input className={`${input} col-span-2`} value={x.note} onChange={(e) => set(l.id, { note: e.target.value })} aria-label={`${l.part_name} note`} placeholder="What was done (optional)" /></div></>}
        </section>); })}
      {home.length > 0 && <section className="surface rounded-2xl p-4 text-sm"><p className="font-semibold">Back already ({home.length})</p>{home.map((l) => <p key={l.id} className="mt-1 text-slate-700">{goodsLine(l).head} · {l.back_to === 'machine' ? `on ${l.back_machine}` : l.back_to === 'scrap' ? 'out of use' : 'spare stock'}{l.returned_at ? ` · ${mday(l.returned_at)}` : ''}</p>)}</section>}
      <input className={input} value={note} onChange={(e) => setNote(e.target.value)} aria-label="Remarks" placeholder="Remarks for the whole challan (optional)" />
      {err && <p className="text-sm font-medium text-red-700" role="alert">{err}</p>}
      <Button big full onClick={save}>{ticked.length < out.length && ticked.length > 0 ? `${ticked.length} of ${out.length} back` : 'Received back'} · PIN</Button>
      {pinEl}
    </div>);
}
