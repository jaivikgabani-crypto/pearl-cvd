'use client';
// Laser and Polish share one place in the phone's bottom bar (owner 09-12-2026 "combine laser and polish"):
// this switch at the top of each page moves between the two. Shown only to people who may open both.
import Link from 'next/link';
import { useSession } from '@/lib/session';

export const PROC_KEY = 'pearl-proc';

export default function ProcessSwitch({ on }: { on: 'laser' | 'polish' }) {
  const { can } = useSession();
  if (!(can('laser.view') && can('polish.work'))) return null;
  const item = (k: 'laser' | 'polish', label: string) => (
    <Link href={`/${k}`} aria-current={on === k ? 'page' : undefined} onClick={() => { try { localStorage.setItem(PROC_KEY, k); } catch { /* private mode */ } }}
      className={`press flex h-10 flex-1 items-center justify-center rounded-full text-sm font-semibold ${on === k ? 'bg-white text-sky-800 shadow-sm ring-1 ring-slate-900/5' : 'text-slate-600'}`}>{label}</Link>);
  return (
    <nav aria-label="Laser or polish" className="no-print flex gap-1 rounded-full bg-slate-900/5 p-1 lg:hidden">
      {item('laser', 'Laser')}{item('polish', 'Polish')}
    </nav>);
}
