'use client';
// After stock is issued for a process: offer the challan (owner 09-12-2026). The issue is already saved.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { JobPackets } from '@/components/PacketCard';
import RouteLine from '@/components/RouteLine';
import { Button } from '@/components/ui';
import type { Route } from '@/lib/route';
import { openLabels, type PktLabel } from '@/lib/packets';

export type ChallanType = 'laser' | 'polish' | 'transfer' | 'cylinder' | 'repair';
/** where "Done" on the challan goes back to */
export const CHALLAN_BACK: Record<ChallanType, string> = { laser: '/laser', polish: '/polish', transfer: '/laser', cylinder: '/cylinders', repair: '/maintenance' };

type Lbl = PktLabel & { group: string; part: 'issued' | 'kept' | 'whole' };
export default function Issued({ type, ids, what, route, done, title = 'Issued', labels = [], warn }: { type: ChallanType; ids: string[]; what: string; route?: Route; done: () => void; title?: string; labels?: Lbl[]; /** saved, but something after it was not */ warn?: string | null }) {
  const router = useRouter(); const print = (ls: Lbl[]) => openLabels(ls, (h) => router.push(h));
  const groups = [...new Set(labels.map((l) => l.group))];
  return (
    <div role="status" className="surface space-y-4 rounded-2xl p-6 text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700" aria-hidden>✓</div>
      <div><p className="text-lg font-semibold">{title}</p><p className="text-slate-600">{what}</p>{route && <RouteLine r={route} className="mt-1 text-sm" />}</div>
      {warn && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-left text-sm font-medium text-amber-900">{warn}</p>}
      {(type === 'laser' || type === 'polish') && <JobPackets job={ids[0]} print={!labels.length} />}
      {/* print right away (owner 20-12-2026): both labels of a split (-A issued, -B stays) or the packet label, on the Brother 62 × 28.9 mm */}
      {groups.map((g) => { const ls = labels.filter((l) => l.group === g); const whole = ls.find((l) => l.part === 'whole');
        return <div key={g} className="space-y-2 rounded-2xl bg-slate-500/10 p-3 text-left" aria-label="Packet labels">
          <p className="text-sm font-semibold text-slate-900">{whole ? `${whole.code} · issued whole` : `Split: ${ls.map((l) => l.code).join('  ·  ')}`}</p>
          {whole ? <Button full onClick={() => print([whole])}>Print packet label</Button> : <>
            <Button full onClick={() => print(ls)}>Print both labels</Button>
            <div className="grid grid-cols-2 gap-2">{ls.map((l) => <Button key={l.code} kind="secondary" full onClick={() => print([l])}>Print {l.tag.split('· ').pop()} · {l.part === 'issued' ? 'issued' : 'stays'}</Button>)}</div></>}
        </div>; })}
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
        <Link href={`/challan?type=${type}&ids=${ids.join(',')}&back=${CHALLAN_BACK[type]}`} className="press flex h-14 items-center justify-center rounded-2xl btn-liquid px-6 text-lg font-semibold">Print challan</Link>
        <Button big onClick={done} kind="secondary">Done</Button>
      </div>
      <p className="text-xs text-slate-500">You can print it later too: open it again and tap Challan.</p>
    </div>);
}
