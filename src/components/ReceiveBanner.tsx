'use client';
// "N to receive" strip on every screen (owner 11-12-2026): stock handed to this person waits for their PIN on /receive.
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { batchName } from '@/lib/batchName';
import { DEPT_KINDS, useHandovers } from '@/lib/handover';

export default function ReceiveBanner() {
  const { mine: all } = useHandovers(); const path = usePathname();
  // Today and /receive show every hand-over in their Incoming card; /laser and /polish show only their own department's, so the strip
  // still points to the rest (e.g. a transfer waiting for a laser person on /laser)
  const dept = path === '/laser' ? DEPT_KINDS.laser : path === '/polish' ? DEPT_KINDS.polish : null;
  const mine = dept ? all.filter((h) => !dept.includes(h.kind)) : all;
  if (!mine.length || ['/receive', '/'].includes(path)) return null;
  const n = mine.reduce((s, h) => s + (h.count ?? 0), 0);
  // machine + run is how a chocolate or piece is known (owner 10-12-2026): name up to 2, then "+N more"
  const names = [...new Set(mine.flatMap((h) => (h.pieces ?? []).map((x) => (x.machine || x.run ? batchName(x.machine, x.run) : x.no))))];
  const what = names.length ? ` · ${names.slice(0, 2).join(', ')}${names.length > 2 ? ` +${names.length - 2} more` : ''}` : '';
  return (
    <Link href="/receive" className="press mx-4 mt-3 flex min-h-12 items-center justify-between gap-2 rounded-2xl bg-amber-100 px-4 py-2 font-semibold text-amber-900 ring-1 ring-amber-300 print:hidden">
      <span>{mine.length} to receive{what}{n ? ` · ${n} ${n === 1 ? 'pc' : 'pcs'}` : ''} · from {[...new Set(mine.map((h) => h.from ?? '?'))].join(', ')}</span>
      <span aria-hidden>Confirm ›</span>
    </Link>);
}
