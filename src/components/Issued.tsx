'use client';
// After stock is issued for a process: offer the challan (owner 09-12-2026). The issue is already saved.
import Link from 'next/link';
import { Button } from '@/components/ui';

export type ChallanType = 'laser' | 'polish' | 'transfer' | 'cylinder' | 'repair';
/** where "Done" on the challan goes back to */
export const CHALLAN_BACK: Record<ChallanType, string> = { laser: '/laser', polish: '/polish', transfer: '/laser', cylinder: '/cylinders', repair: '/maintenance' };

export default function Issued({ type, ids, what, done, title = 'Issued' }: { type: ChallanType; ids: string[]; what: string; done: () => void; title?: string }) {
  return (
    <div role="status" className="surface space-y-4 rounded-2xl p-6 text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700" aria-hidden>✓</div>
      <div><p className="text-lg font-semibold">{title}</p><p className="text-slate-600">{what}</p></div>
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
        <Link href={`/challan?type=${type}&ids=${ids.join(',')}&back=${CHALLAN_BACK[type]}`} className="press flex h-14 items-center justify-center rounded-2xl bg-slate-900 px-6 text-lg font-semibold text-white">Print challan</Link>
        <Button big onClick={done} kind="secondary">Done</Button>
      </div>
      <p className="text-xs text-slate-500">You can print it later too: open it again and tap Challan.</p>
    </div>);
}
