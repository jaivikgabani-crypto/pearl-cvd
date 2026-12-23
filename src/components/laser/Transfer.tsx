'use client';
import { peShown, peText } from '@/lib/peNames';
import { PeCode } from '@/components/PeCode';
import Issued from '@/components/Issued';
import { usePinGate } from '@/components/SignOff';
import { useMemo, useState } from 'react';
import { ScanSheet } from '@/components/Scanner';
import { useTouch } from '@/lib/device';
import { act, useFloor } from '@/lib/floor';
import type { Laser } from '@/lib/laser';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { staffName, staffOf } from '@/lib/staff';
import { roleLabel } from '@/components/PersonPicker';
import { fromShortCode, normalizeScan, shortCode } from '@/lib/shortcode';

interface P { piece_type: 'seed' | 'block' | 'chocolate'; piece_id: string; piece_no: string; code: string | null; weight: number | null }
export default function Transfer({ laser, done }: { laser: Laser; done: () => void }) {
  const { person, boot } = useSession(); const { pieces } = useFloor(); const [to, setTo] = useState(''); const { gate, pinEl } = usePinGate();
  const [q, setQ] = useState(''); const [picked, setPicked] = useState<P[]>([]); const [loc, setLoc] = useState(''); const [notes, setNotes] = useState(''); const [scan, setScan] = useState(false); const touch = useTouch();
  const [sent, setSent] = useState<{ id: string; what: string } | null>(null);   // challan offer after the transfer (owner 09-12-2026)
  const results = useMemo<P[]>(() => {
    const t = q.trim().toLowerCase(); if (t.length < 2) return [];
    const code = fromShortCode(q); const taken = new Set(picked.map((p) => p.piece_id));
    const m = (no: string, bc: string | null) => no.toLowerCase().includes(t) || bc === q.trim() || bc === code || no === code;
    return [
      ...laser.chocolates.filter((c) => !taken.has(c[0]) && m(c[1], c[2])).slice(0, 10).map((c) => ({ piece_type: 'chocolate' as const, piece_id: c[0], piece_no: c[1], code: c[9], weight: c[3] })),
      ...(pieces?.blocks ?? []).filter((b) => !taken.has(b[0]) && m(b[1], b[2])).slice(0, 15).map((b) => ({ piece_type: 'block' as const, piece_id: b[0], piece_no: b[1], code: shortCode('block', b[2]), weight: b[3] })),
      ...(pieces?.seeds ?? []).filter((s) => !taken.has(s[0]) && m(s[1], s[2])).slice(0, 15).map((s) => ({ piece_type: 'seed' as const, piece_id: s[0], piece_no: s[1], code: shortCode('seed', s[2]), weight: s[3] })),
    ];
  }, [q, laser.chocolates, pieces, picked]);
  const addScanned = (raw: string) => {
    const v = normalizeScan(raw), code = fromShortCode(v), hit = (no: string, bc: string | null) => bc === v || bc === code || no === v || no === code;
    const c = laser.chocolates.find((x) => hit(x[1], x[2])); const b = (pieces?.blocks ?? []).find((x) => hit(x[1], x[2])); const sd = (pieces?.seeds ?? []).find((x) => hit(x[1], x[2]));
    const r: P | null = c ? { piece_type: 'chocolate', piece_id: c[0], piece_no: c[1], code: c[9], weight: c[3] } : b ? { piece_type: 'block', piece_id: b[0], piece_no: b[1], code: shortCode('block', b[2]), weight: b[3] }
      : sd ? { piece_type: 'seed', piece_id: sd[0], piece_no: sd[1], code: shortCode('seed', sd[2]), weight: sd[3] } : null;
    if (!r) return { ok: false, text: `${v}: not found` };
    if (picked.some((p) => p.piece_id === r.piece_id)) return { ok: false, text: `${peShown(r.piece_no).code} is already in the list` };
    setPicked((p) => [...p, r]); return { ok: true, text: `Added ${peText(peShown(r.piece_no))}` };
  };
  if (!person) return null;
  if (sent) return <Issued type="transfer" title="Transferred" ids={[sent.id]} what={sent.what} done={done} />;
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">Move pieces between departments / managers (no processing).</p>
      <div className="flex gap-2">
        <input className="h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="Scan or search" aria-label="Search pieces" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && q.trim()) { e.preventDefault(); if (addScanned(q).ok) setQ(''); } }} />
        {touch && <button type="button" onClick={() => setScan(true)} className="h-12 shrink-0 rounded-xl bg-slate-900 px-4 text-white" aria-label="Scan with camera">📷 Scan</button>}
      </div>
      {scan && <ScanSheet count={picked.length} onCode={addScanned} onClose={() => setScan(false)} />}
      {results.length > 0 && <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white">
        {results.map((r) => <li key={r.piece_id}><button className="min-h-12 w-full px-3 text-left" onClick={() => { setPicked((p) => [...p, r]); setQ(''); }}><PeCode no={r.piece_no} /> · {r.weight} ct</button></li>)}</ul>}
      <ul className="divide-y divide-slate-100 rounded-2xl bg-white shadow-sm">{picked.map((p) => <li key={p.piece_id} className="flex justify-between p-2 text-sm"><span><PeCode no={p.piece_no} /></span>
        <button className="px-2 text-red-600" onClick={() => setPicked((x) => x.filter((y) => y.piece_id !== p.piece_id))} aria-label={`Remove ${p.piece_no}`}>✕</button></li>)}</ul>
      <select className="h-12 w-full rounded-xl border border-slate-300 px-3" value={loc} onChange={(e) => setLoc(e.target.value)} aria-label="To department">
        <option value="">Move to…</option>{laser.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
      {/* the person who takes the pieces confirms on their own phone with their PIN (owner 11-12-2026) */}
      <select className="h-12 w-full rounded-xl border border-slate-300 px-3" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Hand over to">
        <option value="">Hand over to (person)…</option>{staffOf(boot).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.owner ? 'Owner' : roleLabel[p.role] ?? p.role}{p.id === person.personId ? ' (me)' : ''}</option>)}</select>
      <input className="h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
      <button disabled={!picked.length || !loc || !to} onClick={() => gate(`Transfer ${picked.length} pcs`, async () => { const id = uuid(); await act('transfer.dept', { transfer_id: id, to_location_id: loc, to_person: to, notes: notes.trim() || null, pieces: picked }, person.id); setSent({ id, what: `${picked.length} pcs to ${laser.locations.find((l) => l.id === loc)?.name ?? 'the department'}${to === person.personId ? '' : ` · ${staffName(boot, to) ?? ''} to confirm`}` }); })}
        className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white disabled:opacity-40">Transfer {picked.length} pcs</button>
      {pinEl}
    </div>
  );
}
