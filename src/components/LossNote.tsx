'use client';
// Ct and height that came off, side by side, and a clear word when the two do not fit (owner 24-12-2026, 0173). Never a stop.
import { ctOff, type Loss, mmOff } from '@/lib/passes';

export default function LossNote({ l, on = 'send' }: { l: Loss | null; /** who reads it: the one who enters it, or the one who accepts it */ on?: 'send' | 'accept' }) {
  if (!l) return null;
  return (<>
    {l.ct > 0 && <dl className="grid grid-cols-2 gap-2 text-sm tabular-nums" aria-label="What came off">
      <div className="rounded-xl bg-slate-500/5 p-2"><dt className="text-xs text-slate-600">Ct off</dt><dd className="font-semibold">{ctOff(l)}</dd></div>
      <div className="rounded-xl bg-slate-500/5 p-2"><dt className="text-xs text-slate-600">Height off, average</dt><dd className="font-semibold">{mmOff(l) ?? '—'}</dd></div></dl>}
    {l.warn && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><b>Check it.</b> {l.warn} {on === 'send' ? 'You can still send it.' : 'If it is wrong, tap Reject / Mismatch.'}</p>}
  </>);
}
