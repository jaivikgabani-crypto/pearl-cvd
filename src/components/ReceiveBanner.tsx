'use client';
// "N to receive" strip on every screen (owner 11-12-2026): stock handed to this person waits for their PIN on /receive.
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useHandovers } from '@/lib/handover';

export default function ReceiveBanner() {
  const { mine } = useHandovers(); const path = usePathname();
  if (!mine.length || path === '/receive') return null;
  const n = mine.reduce((s, h) => s + (h.pieces?.length ?? 0), 0);
  return (
    <Link href="/receive" className="press mx-4 mt-3 flex min-h-12 items-center justify-between gap-2 rounded-2xl bg-amber-100 px-4 py-2 font-semibold text-amber-900 ring-1 ring-amber-300 print:hidden">
      <span>{mine.length} to receive{n ? ` · ${n} ${n === 1 ? 'pc' : 'pcs'}` : ''} · from {[...new Set(mine.map((h) => h.from ?? '?'))].join(', ')}</span>
      <span aria-hidden>Confirm ›</span>
    </Link>);
}
