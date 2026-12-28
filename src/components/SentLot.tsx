'use client';
// After laser or polish sent a lot (owner 27-12-2026): what went, where it waits, and the card of every packet it made, with its label to print.
import { useRouter } from 'next/navigation';
import { PacketCards } from '@/components/PacketCard';
import { Button, Page } from '@/components/ui';
import { briefLabel, type PacketBrief } from '@/lib/packetCard';
import { openLabels, usePacketCodes } from '@/lib/packets';

export interface Sent { title: string; facts: string; /** "waits for the approval of Deenanath" */ waits: string[]; packets: PacketBrief[]; /** pieces of the lot that stay here */ left: number; /** the job they stay on */ jobNo?: string | null }
export default function SentLot({ s, where, next, done }: { s: Sent; /** "laser" */ where: string; /** go on with what is left */ next?: () => void; done: () => void }) {
  const router = useRouter(); const codes = usePacketCodes(s.packets.map((p) => p.id));
  // only some went: the new packet's label is the next thing to do, so it is the main button
  const split = s.left > 0 && s.packets.length > 0;
  return (
    <Page title="Sent">
      <div role="status" className="surface space-y-2 rounded-2xl p-5 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700" aria-hidden>✓</div>
        <p className="text-lg font-semibold">{s.title}</p><p className="tabular-nums text-slate-700">{s.facts}</p>
        {s.waits.map((w) => <p key={w} className="text-sm text-slate-600">{w}</p>)}
      </div>
      {split && <section aria-label="Label of the part that left" className="surface space-y-2 rounded-2xl p-4">
        <p className="text-center text-sm text-slate-900">New packet{s.packets.length === 1 ? '' : 's'} for what left. <b>{s.left} piece{s.left === 1 ? '' : 's'} stay{s.left === 1 ? 's' : ''} on {s.jobNo ?? 'this job'}</b> at {where}.</p>
        <Button big full onClick={() => openLabels(s.packets.map((p) => briefLabel(p, codes[p.id], s.jobNo)), (h) => router.push(h))}>Print packet label{s.packets.length === 1 ? '' : `s (${s.packets.length})`} · 62 × 29 mm</Button>
      </section>}
      <PacketCards list={s.packets} job={s.jobNo} />
      {s.left > 0 && next && <Button big full kind={split ? 'secondary' : 'primary'} onClick={next}>Go on with the other {s.left} piece{s.left === 1 ? '' : 's'}</Button>}
      <Button big full kind={split || (s.left > 0 && next) ? 'secondary' : 'primary'} onClick={done}>{s.left > 0 ? `Later: ${s.left} stay${s.left === 1 ? 's' : ''} at ${where}` : 'Done'}</Button>
    </Page>);
}
