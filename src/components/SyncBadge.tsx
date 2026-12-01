'use client';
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
    load(); const un = subscribe(load); const t = setInterval(load, 15_000);
    return () => { un(); clearInterval(t); };
  }, []);
  const stale = c.pending > 0 && (!c.lastSync || Date.now() - c.lastSync.getTime() > 30 * 60_000);
  const color = c.conflict ? 'bg-red-600' : !online ? 'bg-slate-500' : stale ? 'bg-amber-500' : c.pending ? 'bg-sky-600' : 'bg-emerald-600';
  const label = c.conflict ? `${c.conflict} need review` : !online ? `Offline · ${c.pending} waiting` : c.pending ? `${c.pending} to sync` : 'Synced';
  return (
    <button onClick={() => { void syncNow(); router.push('/sync'); }} className={`${color} rounded-full px-3 py-1.5 text-left text-xs font-semibold leading-tight text-white`} aria-label="Sync status">
      {label}<span className="block text-[10px] font-normal opacity-90">last sync {ago(c.lastSync)}</span>
    </button>
  );
}
