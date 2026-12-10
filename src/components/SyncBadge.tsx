'use client';
import { poll } from '@/lib/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { counts, subscribe } from '@/lib/outbox';
import { useSession } from '@/lib/session';

const ago = (d: Date | null) => {
  if (!d) return 'never';
  const m = Math.round((Date.now() - d.getTime()) / 60_000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

export default function SyncBadge() {
  const { online, syncNow } = useSession(); const router = useRouter();
  const [c, setC] = useState({ pending: 0, conflict: 0, lastSync: null as Date | null });
  useEffect(() => {
    const load = () => { void counts().then(setC); };
    load(); const un = subscribe(load); const stop = poll(load, 15_000);
    return () => { un(); stop(); };
  }, []);
  const stale = c.pending > 0 && (!c.lastSync || Date.now() - c.lastSync.getTime() > 30 * 60_000);
  const color = c.conflict ? 'bg-red-600' : !online ? 'bg-slate-600' : stale ? 'bg-amber-700' : c.pending ? 'bg-sky-700' : 'bg-emerald-700';   // all ≥4.5:1 with white text (WCAG AA)
  const label = c.conflict ? `${c.conflict} need review` : !online ? `Offline · ${c.pending} waiting` : c.pending ? `${c.pending} to sync` : 'Synced';
  return (
    <button onClick={() => { void syncNow(); router.push('/sync'); }} className={`${color} press flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_6px_14px_-8px_rgba(15,23,42,0.5)]`} aria-label="Sync status" title={`Last sync ${ago(c.lastSync)}`}>
      {label}
    </button>
  );
}
