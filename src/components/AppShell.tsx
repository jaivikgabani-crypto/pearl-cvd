'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useSession } from '@/lib/session';
import PersonPicker from './PersonPicker';
import SyncBadge from './SyncBadge';

export default function AppShell({ children }: { children: ReactNode }) {
  const { ready, signedIn, boot, person, signOutPerson, bootError, can } = useSession();
  const path = usePathname(); const router = useRouter();
  const isSetup = path === '/setup';
  useEffect(() => { if (ready && !signedIn && !isSetup) router.replace('/setup'); }, [ready, signedIn, isSetup, router]);

  if (isSetup) return <>{children}</>;
  if (!ready || !signedIn) return <p className="p-6 text-slate-500">Loading…</p>;
  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="sticky top-0 z-40 flex items-center gap-2 border-b border-slate-200 bg-white px-4 py-2">
        <Link href="/" className="mr-auto leading-tight">
          <span className="block text-base font-bold text-slate-900">Pearl CVD</span>
          <span className="text-xs text-slate-500">{boot?.site.name ?? '…'}{boot ? ` · ${boot.device.label}` : ''}</span>
        </Link>
        <SyncBadge />
        {person && (
          <button onClick={() => void signOutPerson()} className="min-h-12 rounded-xl px-2 text-right text-xs leading-tight text-slate-700">
            <span className="block font-semibold">{person.name}</span>Switch
          </button>
        )}
      </header>
      {bootError && <p className="m-4 rounded-xl bg-red-50 p-4 text-red-800">{bootError}</p>}
      {!person ? <PersonPicker /> : (
        <>
          <nav className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2 text-sm">
            {[...(can('machines.view') ? [['/', 'Machines']] : []), ...(can('laser.view') ? [['/laser', 'Laser']] : []), ...(can('utility.entry') || can('reports.view') ? [['/utilities', 'Utilities']] : []), ...(can('stock.view') ? [['/scan', 'Scan'], ['/stock', 'Stock']] : []),
              ...(can('admin.manage') ? [['/admin', 'Admin']] : []), ['/help', 'Help']].map(([href, label]) => {
              const on = href === '/' ? path === '/' || path === '/machine' : path.startsWith(href) || (href === '/stock' && (path === '/purchase' || path === '/piece' || path === '/labels'));
              return <Link key={href} href={href} className={`shrink-0 rounded-lg px-3 py-2 font-medium ${on ? 'bg-slate-900 text-white' : 'text-slate-700'}`}>{label}</Link>;
            })}
          </nav>
          {children}
        </>
      )}
    </div>
  );
}
