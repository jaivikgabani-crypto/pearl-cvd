'use client';
// Department, packet, first weight and last polish of a piece or a batch (0216). Reads only; shows nothing until the server answers.
import Link from 'next/link';
import { PeCode } from '@/components/PeCode';
import { useReload } from '@/lib/answer';
import { type Facts, polishedText, weightNow } from '@/lib/pieceFacts';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function StandingFacts({ piece, batch, weight, cycle, dept }: { piece?: { type: string; id: string }; batch?: string; /** the present weight, when the page has it */ weight?: number | null; cycle?: number | null; /** when the page knows it better than the server's answer */ dept?: string | null }) {
  const { online, person } = useSession();
  const key = online && (piece || batch) ? `facts:${piece?.id ?? batch}:${person?.personId}` : null;
  const f = useReload<Facts>(key, () => (piece ? supabase().rpc('piece_facts', { p_type: piece.type, p_id: piece.id }) : supabase().rpc('batch_facts', { p_batch: batch! }))).data;
  if (!f) return null;
  const w = weightNow(f, weight); const now = dept ?? f.dept; const packets = f.packets ?? (f.packet ? [{ ...f.packet, pcs: 0 }] : []);
  return (
    <div className="space-y-0.5 text-sm text-slate-900" data-facts>
      {(now || !!cycle) && <div>{[now && `Now in: ${now}`, cycle ? `Cycle ${cycle}` : null].filter(Boolean).join(' · ')}</div>}
      {packets.length > 0 && <div className="flex flex-wrap items-center gap-x-2">Packet: {packets.map((k) => <Link key={k.id} href={`/packet?id=${k.id}`} className="inline-flex min-h-11 items-center gap-1 font-semibold underline"><PeCode no={k.no} />{k.pcs ? ` · ${k.pcs} pcs` : ''}</Link>)}</div>}
      {w && <div data-weight>Weight: <b className="tabular-nums">{w.ct.toFixed(2)} ct</b> <span className="text-slate-600">({w.from === 'current' ? 'now' : w.from === 'polished' ? 'last polished' : 'first weight'})</span></div>}
      {f.initial_ct ? <div className="text-slate-600">First weight {Number(f.initial_ct).toFixed(2)} ct</div> : null}
      <div className="text-slate-600">{polishedText(f.polished)}</div>
    </div>
  );
}
