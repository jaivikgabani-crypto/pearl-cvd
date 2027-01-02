'use client';
// Gas cylinders for refilling (owner 09-12-2026: "challan for cylinder issue for refilling"): send empty cylinders to the
// gas supplier with a printed challan, and mark them received back. Sending works offline (outbox, like every entry);
// the list of what is out needs internet once and is then kept on the phone.
import { useIsOwner } from '@/components/OwnerLooks';
import Link from 'next/link';
import { useNumKeys } from '@/lib/numkeys';
import OneChallan from '@/components/OneChallan';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import Issued from '@/components/Issued';
import { usePinGate } from '@/components/SignOff';
import { Button, Empty, List, Loading, Page, Row, Section } from '@/components/ui';
import { kvSaveSoon, memGet, memLoad, memSet } from '@/lib/db';
import { actOnce } from '@/lib/floor';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Line = { id: string; type: string; qty: number; nos: string | null; back: number | null; amount?: number | null };
type Refill = { id: string; refill_no: string; challan_no?: string | null; status: 'out' | 'back'; issued_at: string; received_at: string | null; party: string | null; taken_by: string | null; vehicle_no: string | null; notes: string | null; lines: Line[] };
type Board = { types: { id: string; name: string; rate?: number | null }[]; parties: { id: string; name: string; kind: string; service?: string | null }[]; refills: Refill[] };
const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const count = (r: Refill) => r.lines.reduce((a, l) => a + l.qty, 0);
const name = (r: Refill) => (r.challan_no ? `Challan ${r.challan_no} · ${r.refill_no}` : r.refill_no);
const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
// rate: null = not touched, the type's usual amount is shown and sent
type SendRow = { key: string; t: string; qty: string; nos: string; rate: string | null };
const newRow = (): SendRow => ({ key: uuid(), t: '', qty: '1', nos: '', rate: null });

function useBoard() {
  const [b, setB] = useState<Board | null>(() => memGet<Board>('cylinders') ?? null); const [err, setErr] = useState('');
  const load = useCallback(async () => {
    const c = await memLoad<Board>('cylinders'); if (c) setB(c);
    if (!navigator.onLine) { if (!c) setErr('Needs internet the first time.'); return; }
    const { data, error } = await supabase().rpc('cylinder_board');
    if (error) { if (!c) setErr(/NOT_ALLOWED/.test(error.message) ? 'Could not load the cylinders: switch person once with internet (or you do not have the utilities right).' : 'Could not load. Try again.'); return; }
    setB(data as Board); setErr(''); memSet('cylinders', data); kvSaveSoon({ cylinders: data });
  }, []);
  useEffect(() => { void load(); }, [load]);
  /** show the change at once, before the server has it; then refresh from the server a little later */
  const local = useCallback((f: (b: Board) => Board) => { setB((x) => (x ? f(x) : x)); setTimeout(() => void load(), 4000); setTimeout(() => void load(), 12000); }, [load]);
  return { b, err, load, local };
}

function Send({ board, done }: { board: Board; done: (sent: { id: string; what: string; refill: Refill } | null) => void }) {
  const nk = useNumKeys('numeric');
  const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const gas = board.parties.filter((p) => p.service === 'gas' || p.service === 'both');
  const [party, setParty] = useState(gas.length === 1 ? gas[0].id : board.parties.length === 1 ? board.parties[0].id : '');
  const [rows, setRows] = useState(() => [newRow()]);
  const [taken, setTaken] = useState(''); const [vehicle, setVehicle] = useState(''); const [notes, setNotes] = useState(''); const [err, setErr] = useState('');
  const lines = rows.filter((r) => r.t && Number(r.qty) > 0);
  const total = lines.reduce((a, r) => a + Number(r.qty), 0);
  const set = (i: number, k: 't' | 'qty' | 'nos' | 'rate', v: string) => setRows((x) => x.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const typeOf = (r: SendRow) => board.types.find((t) => t.id === r.t);
  const rateOf = (r: SendRow) => r.rate ?? String(typeOf(r)?.rate ?? '');
  const amountOf = (r: SendRow) => (rateOf(r) === '' ? null : Number(rateOf(r)));
  const lineTotal = (r: SendRow) => { const a = amountOf(r); return a == null ? null : a * Number(r.qty || 0); };
  const grand = lines.reduce((a, r) => a + (lineTotal(r) ?? 0), 0);
  const go = () => {
    setErr('');
    if (!party) return setErr('Choose who refills the cylinders.');
    if (!lines.length) return setErr('Add at least one cylinder.');
    if (lines.some((r) => Number(r.qty) > 200)) return setErr('That is too many cylinders on one row. The amount goes in C/Amount, not in Quantity.');
    if (!person) return;
    const partyName = board.parties.find((p) => p.id === party)?.name ?? '';
    gate(`Send ${total} cylinder${total === 1 ? '' : 's'} for refilling`, async () => {
      const id = await actOnce('cylinder.issue', { party_id: party, party_name: partyName, taken_by: taken.trim() || null, vehicle_no: vehicle.trim() || null, notes: notes.trim() || null,
        // a board kept from before amounts has no usual amount: leave the key out and the server takes the type's
        lines: lines.map((r) => ({ cylinder_type_id: r.t, qty: Number(r.qty), cylinder_nos: r.nos.trim() || null, ...(r.rate !== null || typeOf(r)?.rate !== undefined ? { unit_amount: amountOf(r) } : {}) })) }, person.id, { idField: 'refill_id' });
      const refill: Refill = { id, refill_no: 'new', status: 'out', issued_at: new Date().toISOString(), received_at: null, party: partyName, taken_by: taken.trim() || null,
        vehicle_no: vehicle.trim() || null, notes: notes.trim() || null, lines: lines.map((r, k) => ({ id: `${id}-${k}`, type: typeOf(r)?.name ?? '', qty: Number(r.qty), nos: r.nos.trim() || null, back: null, amount: amountOf(r) })) };
      done({ id, what: `${total} cylinder${total === 1 ? '' : 's'} to ${partyName}`, refill });
    });
  };
  return (
    <div className="space-y-4">
      <section className="surface space-y-3 rounded-2xl p-4">
        <label className="block"><span className="mb-1 block text-sm font-semibold">Refilled by</span>
          <select className={input} value={party} onChange={(e) => setParty(e.target.value)} aria-label="Refilled by">
            <option value="">Choose the gas supplier…</option>{board.parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        {board.parties.length === 0 && <p className="text-xs text-amber-700">No supplier yet. The admin adds the gas supplier under Admin → Parties (kind: Supplier).</p>}
      </section>
      <section className="surface space-y-3 rounded-2xl p-4">
        <span className="block text-sm font-semibold">Cylinders</span>
        {rows.map((r, i) => (
          <div key={r.key} role="group" aria-label={`Row ${i + 1}`} className="space-y-2 border-b border-slate-100 pb-3 last:border-0 last:pb-0">
            <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_2.75rem] items-center gap-2">
              <select className={input} value={r.t} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, t: e.target.value, rate: null } : y)))} aria-label={`Cylinder ${i + 1}`}>
                <option value="">Cylinder…</option>{board.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
              <input className={`${input} text-center`} {...nk} value={r.qty} onChange={(e) => set(i, 'qty', e.target.value.replace(/\D/g, ''))} aria-label={`Quantity ${i + 1}`} />
              <button type="button" onClick={() => setRows((x) => (x.length === 1 ? [newRow()] : x.filter((y) => y.key !== r.key)))} aria-label={`Remove row ${i + 1}`}
                className="press h-11 w-11 rounded-full text-xl text-slate-600 ring-1 ring-inset ring-slate-300">×</button>
            </div>
            <input className={input} placeholder="Cylinder numbers (optional)" value={r.nos} onChange={(e) => set(i, 'nos', e.target.value)} aria-label={`Cylinder numbers ${i + 1}`} />
            <div className="grid grid-cols-2 items-end gap-2">
              <label className="block text-sm"><span className="mb-1 block text-slate-600">C/Amount ₹</span>
                <input className={`${input} text-right tabular-nums`} {...nk} value={rateOf(r)} onChange={(e) => set(i, 'rate', e.target.value.replace(/[^\d.]/g, '').replace(/^(\d*\.?\d{0,2}).*$/, '$1'))} aria-label={`C/Amount ${i + 1}`} /></label>
              <p className="pb-3 text-right text-sm"><span className="text-slate-600">Total </span><b className="text-base tabular-nums">{lineTotal(r) == null ? '—' : rupees(lineTotal(r)!)}</b></p>
            </div>
          </div>))}
        <button type="button" onClick={() => setRows((x) => [...x, newRow()])} className="min-h-11 text-sm font-semibold text-slate-900 underline">+ Another cylinder type</button>
        <p className="flex justify-between border-t border-slate-200 pt-3 text-sm font-semibold"><span>Total amount · {total} cylinder{total === 1 ? '' : 's'}</span><span className="text-base tabular-nums">{rupees(grand)}</span></p>
      </section>
      <section className="surface grid gap-2 rounded-2xl p-4 sm:grid-cols-2">
        <input className={input} placeholder="Taken by (driver)" value={taken} onChange={(e) => setTaken(e.target.value)} aria-label="Taken by" />
        <input className={input} placeholder="Vehicle no" value={vehicle} onChange={(e) => setVehicle(e.target.value)} aria-label="Vehicle no" />
        <input className={`${input} sm:col-span-2`} placeholder="Remarks" value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Remarks" />
      </section>
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <Button big full onClick={go}>Send {total || ''} for refilling · sign with PIN</Button>
      {pinEl}
    </div>);
}

function Receive({ r, done }: { r: Refill; done: (back: Record<string, number>) => void }) {
  const nk = useNumKeys('numeric');
  const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const [back, setBack] = useState<Record<string, string>>(() => Object.fromEntries(r.lines.map((l) => [l.id, String(l.qty)])));
  const [notes, setNotes] = useState('');
  return (
    <div className="space-y-4">
      <section className="surface space-y-3 rounded-2xl p-4">
        <p className="text-sm text-slate-600">{r.party ?? '—'} · sent {day(r.issued_at)}{r.vehicle_no ? ` · ${r.vehicle_no}` : ''}</p>
        {r.lines.map((l) => (
          <label key={l.id} className="flex items-center gap-3"><span className="min-w-0 flex-1"><b>{l.type}</b> <span className="text-sm text-slate-500">sent {l.qty}{l.nos ? ` · ${l.nos}` : ''}</span></span>
            <span className="text-sm text-slate-500">back</span>
            <input className="h-12 w-20 rounded-xl border border-slate-300 px-3 text-right" {...nk} value={back[l.id] ?? ''} aria-label={`${l.type} back`}
              onChange={(e) => setBack((b) => ({ ...b, [l.id]: e.target.value.replace(/\D/g, '') }))} /></label>))}
        <input className={input} placeholder="Remarks (e.g. 1 cylinder kept for repair)" value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Remarks" />
      </section>
      <Button big full onClick={() => person && gate(`Receive ${name(r)} back`, async () => {
        const got = Object.fromEntries(Object.entries(back).map(([k, v]) => [k, Number(v) || 0]));
        await actOnce('cylinder.receive', { refill_id: r.id, refill_no: r.refill_no, notes: notes.trim() || null, back: got }, person.id);
        done(got);
      })}>Received back · sign with PIN</Button>
      {pinEl}
    </div>);
}

function CylindersInner() {
  const sp = useSearchParams(); const router = useRouter(); const { can, person } = useSession(); const { b, err, load, local } = useBoard();
  const [mode, setMode] = useState<'list' | 'send'>(sp.get('send') !== null ? 'send' : 'list');
  const [sent, setSent] = useState<{ id: string; what: string } | null>(null);
  const receiveId = sp.get('receive');
  const close = () => { setMode('list'); setSent(null); if (sp.toString()) router.replace('/cylinders'); void load(); };
  const owner = useIsOwner(); const canWork = can('utility.entry') && !!person && !owner;
  if (sent) return <Page title="Cylinders"><Issued type="cylinder" title="Sent for refilling" ids={[sent.id]} what={sent.what} done={close} /></Page>;
  if (!b) return <Page back title="Gas cylinders">{err ? <Empty>{err}</Empty> : <Loading text="Loading…" />}</Page>;
  const rec = receiveId ? b.refills.find((r) => r.id === receiveId) : null;
  if (rec && rec.status === 'out' && canWork) return <Page title={`Receive ${rec.refill_no}`} sub={rec.challan_no ? `Challan ${rec.challan_no}` : undefined} action={<span className="flex gap-2"><Button kind="secondary" href={`/challan?type=cylinder&ids=${rec.id}&back=/cylinders`}>Challan</Button><Button kind="ghost" onClick={close}>Close</Button></span>}><Receive r={rec} done={(got) => { local((x) => ({ ...x, refills: x.refills.map((y) => (y.id === rec.id ? { ...y, status: 'back' as const, received_at: new Date().toISOString(), lines: y.lines.map((l) => ({ ...l, back: got[l.id] ?? l.qty })) } : y)) })); close(); }} /></Page>;
  if (mode === 'send' && canWork) return <Page title="Send for refilling" action={<Button kind="ghost" onClick={close}>Close</Button>}><Send board={b} done={(x) => { if (!x) return close(); local((y) => ({ ...y, refills: [x.refill, ...y.refills] })); setSent(x); }} /></Page>;
  const out = b.refills.filter((r) => r.status === 'out'); const backList = b.refills.filter((r) => r.status === 'back');
  return (
    <Page back title="Gas cylinders" sub="Sent for refilling and back">
      {canWork && <Button big full onClick={() => setMode('send')}>Send cylinders for refilling</Button>}
      {rec && rec.status === 'back' && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900" role="status">{name(rec)} is already received back.</p>}
      <Section title={`Out for refilling (${out.reduce((a, r) => a + count(r), 0)})`}>
        {out.length === 0 ? <Empty>No cylinder is out.</Empty> : <List>{out.map((r) => (
          <Row key={r.id} href={canWork ? `/cylinders?receive=${r.id}` : `/challan?type=cylinder&ids=${r.id}`} tone="amber" wrap
            title={<span>{name(r)} · {r.party ?? '—'}</span>} sub={`${r.lines.map((l) => `${l.qty} × ${l.type}`).join(', ')} · sent ${day(r.issued_at)}`} />))}</List>}
      </Section>
      <OneChallan type="cylinder" label="One challan for several lots" items={out.map((r) => ({ id: r.id, no: r.refill_no === 'new' ? null : name(r), party: r.party ?? '—', sub: r.lines.map((l) => `${l.qty} × ${l.type}`).join(', ') }))} />
      {backList.length > 0 && <Section title="Back in the last 30 days">
        <List>{backList.map((r) => (
          <Row key={r.id} href={`/challan?type=cylinder&ids=${r.id}`} tone="green" wrap title={<span>{name(r)} · {r.party ?? '—'}</span>}
            sub={`${r.lines.map((l) => `${l.back ?? l.qty}/${l.qty} × ${l.type}`).join(', ')} · back ${r.received_at ? day(r.received_at) : ''}`} />))}</List>
      </Section>}
      <p className="text-xs text-slate-500">Scan a cylinder challan (Scan, top right) to receive it. <Link href="/utilities" className="underline">Utilities</Link></p>
    </Page>
  );
}

export default function CylindersPage() { return <Suspense><CylindersInner /></Suspense>; }
