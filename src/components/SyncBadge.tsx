'use client';
import { Swap } from '@/components/ui';
import { poll } from '@/lib/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { counts, subscribe } from '@/lib/outbox';
import { refreshFloor } from '@/lib/floor';
import { refreshLaser } from '@/lib/laser';
import { useSession } from '@/lib/session';

const pill = 'press flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_6px_14px_-8px_rgba(15,23,42,0.5)]';

/** Online-only (owner 16-12-2026): "Online" (tap = reload live data) or "Offline · reconnect to save". Entries still queued on this
 *  phone from before the upgrade show as a red count that opens /sync, so nothing already on a floor phone is lost. */
export default function SyncBadge() {
  const { online } = useSession();
  const [c, setC] = useState({ pending: 0, conflict: 0 });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const load = () => { void counts().then((x) => setC({ pending: x.pending, conflict: x.conflict })); };
    load(); const un = subscribe(load); const stop = poll(load, 15_000);
    return () => { un(); stop(); };
  }, []);
  const left = c.pending + c.conflict;
  return <div role="group" aria-label="Sync status" className="min-w-0">{badge()}</div>;
  function badge() {
  if (left) return <Link href="/sync" className={`${pill} bg-red-700 text-white`} aria-label={`${left} older entr${left === 1 ? 'y' : 'ies'} on this phone · open Sync`}>{left} to review</Link>;
  if (!online) return <span role="status" className={`${pill} bg-amber-700 leading-tight text-white`} aria-label="Offline · reconnect to save"><span>Offline · reconnect<span className="max-sm:sr-only"> to save</span></span></span>;
  return <button onClick={() => { setBusy(true); void Promise.all([refreshFloor(true), refreshLaser(true)]).finally(() => setBusy(false)); }}
    className={`${pill} bg-emerald-700 text-white`} aria-label="Online · tap to refresh"><Swap on={busy} busy={<span className="max-sm:sr-only">Refreshing…</span>}>Online</Swap></button>;
  }
}
