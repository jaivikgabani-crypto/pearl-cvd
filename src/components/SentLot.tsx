'use client';
// After laser or polish sent a lot (owner 27-12-2026): what went, where it waits, and the card of every packet it made, with its label to print.
import { PacketCards } from '@/components/PacketCard';
import { Button, Page } from '@/components/ui';
import type { PacketBrief } from '@/lib/packetCard';

export interface Sent { title: string; facts: string; /** "waits for the approval of Deenanath" */ waits: string[]; packets: PacketBrief[]; /** pieces of the lot that stay here */ left: number }
export default function SentLot({ s, where, next, done }: { s: Sent; /** "laser" */ where: string; /** go on with what is left */ next?: () => void; done: () => void }) {
  return (
    <Page title="Sent">
      <div role="status" className="surface space-y-2 rounded-2xl p-5 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700" aria-hidden>✓</div>
        <p className="text-lg font-semibold">{s.title}</p><p className="tabular-nums text-slate-700">{s.facts}</p>
        {s.waits.map((w) => <p key={w} className="text-sm text-slate-600">{w}</p>)}
      </div>
      <PacketCards list={s.packets} />
      {s.left > 0 && next && <Button big full onClick={next}>Go on with the other {s.left} piece{s.left === 1 ? '' : 's'}</Button>}
      <Button big full kind={s.left > 0 && next ? 'secondary' : 'primary'} onClick={done}>{s.left > 0 ? `Later: ${s.left} stay${s.left === 1 ? 's' : ''} at ${where}` : 'Done'}</Button>
    </Page>);
}
