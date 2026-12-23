'use client';
import { peShown, peText } from '@/lib/peNames';
import { PeCode } from '@/components/PeCode';
import Issued from '@/components/Issued';
import { usePinGate } from '@/components/SignOff';
import { useMemo, useState } from 'react';
import RouteLine from '@/components/RouteLine';
import { replyOf, type ScanReply } from '@/components/ScanChoice';
import ScanField from '@/components/ScanField';
import { factsText } from '@/lib/facts';
import { useChocPcs } from '@/lib/lotFacts';
import { useBoxOf } from '@/lib/packets';
import { boxPlace, boxPlaces, place, type Route, routeText } from '@/lib/route';
import { askScan } from '@/lib/scanAsk';
import { act, type Pieces, useFloor } from '@/lib/floor';
import type { ChocRow, Laser } from '@/lib/laser';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { staffName, staffOf } from '@/lib/staff';
import { roleLabel } from '@/components/PersonPicker';
import { fromShortCode, shortCode } from '@/lib/shortcode';

interface P { piece_type: 'seed' | 'block' | 'chocolate'; piece_id: string; piece_no: string; code: string | null; weight: number | null; /** shown here, not sent */ height?: number | null; box?: string | null }
const choc = (c: ChocRow): P => ({ piece_type: 'chocolate', piece_id: c[0], piece_no: c[1], code: c[9], weight: c[3], height: c[6], box: c[12] });
const loose = (t: 'block' | 'seed', r: Pieces['blocks'][number]): P => ({ piece_type: t, piece_id: r[0], piece_no: r[1], code: shortCode(t, r[2]), weight: r[3], height: r[6] });
export default function Transfer({ laser, done }: { laser: Laser; done: () => void }) {
  const { person, boot } = useSession(); const { pieces } = useFloor(); const [to, setTo] = useState(''); const { gate, pinEl } = usePinGate();
  const [q, setQ] = useState(''); const [picked, setPicked] = useState<P[]>([]); const [loc, setLoc] = useState(''); const [notes, setNotes] = useState('');
  const [sent, setSent] = useState<{ id: string; what: string; route: Route } | null>(null);   // challan offer after the transfer (owner 09-12-2026)
  const results = useMemo<P[]>(() => {
    const t = q.trim().toLowerCase(); if (t.length < 2) return [];
    const code = fromShortCode(q); const taken = new Set(picked.map((p) => p.piece_id));
    const m = (no: string, bc: string | null) => no.toLowerCase().includes(t) || bc === q.trim() || bc === code || no === code;
    return [
      ...laser.chocolates.filter((c) => !taken.has(c[0]) && m(c[1], c[2])).slice(0, 10).map(choc),
      ...(pieces?.blocks ?? []).filter((b) => !taken.has(b[0]) && m(b[1], b[2])).slice(0, 15).map((b) => loose('block', b)),
      ...(pieces?.seeds ?? []).filter((s) => !taken.has(s[0]) && m(s[1], s[2])).slice(0, 15).map((s) => loose('seed', s)),
    ];
  }, [q, laser.chocolates, pieces, picked]);
  const boxOf = useBoxOf(); const from = (p: P) => boxPlace(p.box ?? boxOf(p.piece_id));
  const pcs = useChocPcs([...results, ...picked].filter((x) => x.piece_type === 'chocolate').map((x) => x.piece_id));
  const facts = (p: P, where = true) => factsText({ one: p.piece_type !== 'chocolate', pcs: pcs(p.piece_id), h: p.height, ct: p.weight, where: where ? from(p) : null });
  const route = (where: string): Route => ({ from: where, to: place(laser.locations.find((l) => l.id === loc)?.name ?? 'choose the department', staffName(boot, to)), purpose: 'Department transfer' });
  const addScanned = async (raw: string): Promise<ScanReply> => {
    const all = [...laser.chocolates.map((c) => ({ p: choc(c), bar: c[2], machine: c[11], run: c[14] })), ...(pieces?.blocks ?? []).map((b) => ({ p: loose('block', b), bar: b[2], machine: b[8], run: b[9] })), ...(pieces?.seeds ?? []).map((b) => ({ p: loose('seed', b), bar: b[2], machine: b[8], run: b[9] }))];
    const found = await askScan(raw, { pieces: all.map(({ p, bar, machine, run }) => ({ id: p.piece_id, no: p.piece_no, type: p.piece_type, barcode: bar, code: p.code, machine, run })) });
    return replyOf(found, (h) => { const p = all.find((x) => x.p.piece_id === h.id)!.p; return { key: h.id, no: p.piece_no, facts: facts(p), pick: () => {
      const name = peText(peShown(p.piece_no)); if (picked.some((x) => x.piece_id === p.piece_id)) return { ok: false, text: `${name} is already in the list` };
      setPicked((x) => (x.some((y) => y.piece_id === p.piece_id) ? x : [...x, p])); return { ok: true, text: `Added ${name} · ${facts(p, false)} · ${routeText(route(from(p)))}` }; } }; }, 'not found in stock');
  };
  if (!person) return null;
  if (sent) return <Issued type="transfer" title="Transferred" ids={[sent.id]} what={sent.what} route={sent.route} done={done} />;
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">Move pieces between departments / managers (no processing).</p>
      <ScanField onCode={addScanned} count={picked.length} value={q} onText={setQ} placeholder="Scan or search" label="Search pieces" />
      {results.length > 0 && <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white">
        {results.map((r) => <li key={r.piece_id}><button className="min-h-12 w-full px-3 text-left" onClick={() => { setPicked((p) => [...p, r]); setQ(''); }}><PeCode no={r.piece_no} /><span className="block break-words pb-1 text-sm text-slate-600">{facts(r)}</span></button></li>)}</ul>}
      <ul className="divide-y divide-slate-100 rounded-2xl bg-white shadow-sm">{picked.map((p) => <li key={p.piece_id} className="flex justify-between gap-2 p-2 text-sm"><span className="min-w-0"><PeCode no={p.piece_no} /><span className="block break-words text-slate-600">{facts(p)}</span></span>
        <button className="px-2 text-red-600" onClick={() => setPicked((x) => x.filter((y) => y.piece_id !== p.piece_id))} aria-label={`Remove ${p.piece_no}`}>✕</button></li>)}</ul>
      <select className="h-12 w-full rounded-xl border border-slate-300 px-3" value={loc} onChange={(e) => setLoc(e.target.value)} aria-label="To department">
        <option value="">Move to…</option>{laser.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
      {/* the person who takes the pieces confirms on their own phone with their PIN (owner 11-12-2026) */}
      <select className="h-12 w-full rounded-xl border border-slate-300 px-3" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Hand over to">
        <option value="">Hand over to (person)…</option>{staffOf(boot).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.owner ? 'Owner' : roleLabel[p.role] ?? p.role}{p.id === person.personId ? ' (me)' : ''}</option>)}</select>
      <input className="h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
      {picked.length > 0 && <div aria-label="Route"><RouteLine r={route(boxPlaces(picked.map((p) => p.box ?? boxOf(p.piece_id))))} /></div>}
      <button disabled={!picked.length || !loc || !to} onClick={() => gate(`Transfer ${picked.length} pcs`, async () => { const id = uuid(); await act('transfer.dept', { transfer_id: id, to_location_id: loc, to_person: to, notes: notes.trim() || null, pieces: picked.map(({ piece_type, piece_id, piece_no, code, weight }) => ({ piece_type, piece_id, piece_no, code, weight })) }, person.id); setSent({ id, route: route(boxPlaces(picked.map((p) => p.box ?? boxOf(p.piece_id)))), what: `${picked.length} pcs to ${laser.locations.find((l) => l.id === loc)?.name ?? 'the department'}${to === person.personId ? '' : ` · ${staffName(boot, to) ?? ''} to confirm`}` }); })}
        className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white disabled:opacity-40">Transfer {picked.length} pcs</button>
      {pinEl}
    </div>
  );
}
