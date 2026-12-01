'use client';
import { useMemo, useState } from 'react';
import { act, useFloor } from '@/lib/floor';
import type { Laser } from '@/lib/laser';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { fromShortCode, shortCode } from '@/lib/shortcode';

interface P { piece_type: 'seed' | 'block' | 'chocolate'; piece_id: string; piece_no: string; code: string | null; weight: number | null }
export default function Transfer({ laser, done }: { laser: Laser; done: () => void }) {
  const { person } = useSession(); const { pieces } = useFloor();
  const [q, setQ] = useState(''); const [picked, setPicked] = useState<P[]>([]); const [loc, setLoc] = useState(''); const [notes, setNotes] = useState('');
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
  if (!person) return null;
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">Move pieces between departments / managers (no processing).</p>
      <input className="h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="Scan or type code, number or barcode" value={q} onChange={(e) => setQ(e.target.value)} />
      {results.length > 0 && <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white">
        {results.map((r) => <li key={r.piece_id}><button className="min-h-12 w-full px-3 text-left" onClick={() => { setPicked((p) => [...p, r]); setQ(''); }}><b>{r.code}</b> {r.piece_no} · {r.weight} ct</button></li>)}</ul>}
      <ul className="divide-y divide-slate-100 rounded-2xl bg-white shadow-sm">{picked.map((p) => <li key={p.piece_id} className="flex justify-between p-2 text-sm"><span><b>{p.code}</b> {p.piece_no}</span>
        <button className="px-2 text-red-600" onClick={() => setPicked((x) => x.filter((y) => y.piece_id !== p.piece_id))} aria-label={`Remove ${p.piece_no}`}>✕</button></li>)}</ul>
      <select className="h-12 w-full rounded-xl border border-slate-300 px-3" value={loc} onChange={(e) => setLoc(e.target.value)} aria-label="To department">
        <option value="">Move to…</option>{laser.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
      <input className="h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
      <button disabled={!picked.length || !loc} onClick={async () => { await act('transfer.dept', { transfer_id: uuid(), to_location_id: loc, notes: notes.trim() || null, pieces: picked }, person.id); done(); }}
        className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white disabled:opacity-40">Transfer {picked.length} pcs</button>
    </div>
  );
}
