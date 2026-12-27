'use client';
// THE card of a packet (owner 27-12-2026): the same on the card after a save, the job, the approval, Incoming and the history. The Pearl Exim
// code leads (rule of 23-12-2026), PKT-41-A beside it; blocks or seeds, pieces, ct, average height, where it was split from, and its label.
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { PeCode } from '@/components/PeCode';
import { briefLabel, lineNames, lineText, type PacketBrief, pktCt, pktHeight, pktPcs } from '@/lib/packetCard';
import { openLabels, usePacketCodes } from '@/lib/packets';
import { supabase } from '@/lib/supabase';

export const HoldsBadge = ({ holds }: { holds: 'blocks' | 'seeds' }) => <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold tracking-wide text-white ${holds === 'seeds' ? 'bg-teal-700' : 'bg-emerald-700'}`}>{holds === 'seeds' ? 'SEEDS' : 'BLOCKS'}</span>;

export default function PacketCard({ p, print = true, note }: { p: PacketBrief; print?: boolean; /** "waits for approval" */ note?: React.ReactNode }) {
  const router = useRouter(); const codes = usePacketCodes([p.id]); const line = lineText(p.line);
  return (
    <article aria-label={`Packet ${p.no}`} className="space-y-1.5 rounded-2xl border border-slate-200 bg-white p-3 text-left text-slate-900">
      <div className="flex items-start justify-between gap-2"><p className="min-w-0 text-base"><PeCode no={p.no} /></p><HoldsBadge holds={p.holds} /></div>
      <p className="text-sm font-semibold tabular-nums">{[pktPcs(p), pktCt(p), pktHeight(p)].filter(Boolean).join(' · ')}</p>
      {(line || p.parent) && <p className="text-xs text-slate-600" title={lineNames(p.line).join(' → ')}>{p.parent ? `Part of ${p.parent}` : ''}{p.parent && line ? ' · ' : ''}{line && <span className="whitespace-nowrap font-semibold tabular-nums">{line}</span>}</p>}
      {note && <p className="text-xs text-slate-600">{note}</p>}
      {print && <button type="button" onClick={() => openLabels([briefLabel(p, codes[p.id])], (h) => router.push(h))} className="press min-h-11 w-full rounded-xl px-3 text-sm font-semibold text-sky-800 ring-1 ring-inset ring-slate-300">Print label</button>}
    </article>);
}
export function PacketCards({ list, label = 'Packets', ...rest }: { list: PacketBrief[] | null | undefined; label?: string; print?: boolean; note?: React.ReactNode }) {
  if (!list?.length) return null;
  return <section aria-label={label} className={`grid gap-2 ${list.length > 1 ? 'sm:grid-cols-2' : ''}`}>{list.map((p) => <PacketCard key={p.id} p={p} {...rest} />)}</section>;
}
/** the packets by id as they are now, or those a laser / polish job took its pieces from, with the way they were split; [] until they are here */
export function usePacketCards(ids: string[], job?: string | null): PacketBrief[] {
  const key = job ? `job:${job}` : [...new Set(ids)].sort().join(','); const [got, setGot] = useState<{ key: string; list: PacketBrief[] }>({ key: '', list: [] });
  useEffect(() => { if (!key || !navigator.onLine) return; let live = true;
    void supabase().rpc('packet_card', key.startsWith('job:') ? { p_job: key.slice(4) } : { p_ids: key.split(',') }).then(({ data }) => { if (live && Array.isArray(data)) setGot({ key, list: data as PacketBrief[] }); }); return () => { live = false; }; }, [key]);
  return got.key === key ? got.list : [];
}
/** the packets of a job, wherever the job is shown */
export function JobPackets({ job, print = true }: { job: string | null | undefined; print?: boolean }) { return <PacketCards list={usePacketCards([], job)} print={print} />; }
