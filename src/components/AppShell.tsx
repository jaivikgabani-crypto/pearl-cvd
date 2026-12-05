'use client';
// App frame (owner 02-12-2026 redesign): a small header (site, sync, scan, who is signed in) and ONE navigation —
// bottom tab bar on phones (thumb reach), sidebar on a PC. Five places: Today · Machines · Laser · Stock · More.
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { focusNextField } from '@/lib/focus';
import { useSession } from '@/lib/session';
import PersonPicker from './PersonPicker';
import SavedAck from './SavedAck';
import SyncBadge from './SyncBadge';

const I = {
  today: 'M3 12l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  machines: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z',
  batches: 'M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5',
  laser: 'M12 2v6M12 16v6M2 12h6M16 12h6M12 12l7-7M12 12l-7 7',
  polish: 'M4 15h16M6 15l1.5-6h9L18 15M8 19h8M12 5v4',
  stock: 'M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7M12 11v10',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  scan: 'M4 7V5a1 1 0 011-1h2M17 4h2a1 1 0 011 1v2M20 17v2a1 1 0 01-1 1h-2M7 20H5a1 1 0 01-1-1v-2M7 12h10',
};
const Icon = ({ d, className = 'h-6 w-6' }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden><path d={d} /></svg>);

export default function AppShell({ children }: { children: ReactNode }) {
  const { ready, signedIn, boot, person, bootError, can, signOutPerson } = useSession();
  const path = usePathname(); const router = useRouter();
  const isSetup = path === '/setup';
  useEffect(() => { if (ready && !signedIn && !isSetup) router.replace('/setup'); }, [ready, signedIn, isSetup, router]);
  // Enter in a number box (weight, size, rate, qty…) moves to the next box, on every screen (owner 03-12-2026)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLInputElement | null;
      if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing || !t || t.tagName !== 'INPUT' || t.hasAttribute('data-own-enter')) return;
      const mode = t.getAttribute('inputmode'); if (mode !== 'decimal' && mode !== 'numeric' && t.type !== 'number') return;
      e.preventDefault(); focusNextField(t);
    };
    // phone keyboards show "Next" on the Enter key for these boxes
    const onFocus = (e: FocusEvent) => { const t = e.target as HTMLInputElement | null;
      if (t?.tagName === 'INPUT' && !t.hasAttribute('enterkeyhint') && !t.hasAttribute('data-own-enter') && /^(decimal|numeric)$/.test(t.getAttribute('inputmode') ?? '')) t.setAttribute('enterkeyhint', 'next'); };
    document.addEventListener('keydown', onKey); document.addEventListener('focusin', onFocus);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('focusin', onFocus); };
  }, []);
  // phones: load the barcode reader in the background so the first scan is instant
  useEffect(() => {
    if (!/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) return;
    const go = () => void import('./Scanner').then((m) => m.warmScanner()).catch(() => {});
    const w = window as unknown as { requestIdleCallback?: (cb: () => void) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(go); else setTimeout(go, 1500);
  }, []);
  if (isSetup) return <>{children}</>;
  if (!ready || !signedIn) return <p className="p-6 text-slate-500">Loading…</p>;

  const nav: { href: string; label: string; icon: string; on: boolean }[] = [
    { href: '/', label: 'Today', icon: I.today, on: path === '/' },
    ...(can('machines.view') ? [{ href: '/machines', label: 'Machines', icon: I.machines, on: path.startsWith('/machine') || path === '/result' }] : []),
    ...(can('machines.view') ? [{ href: '/batches', label: 'Batches', icon: I.batches, on: path.startsWith('/batch') }] : []),
    ...(can('laser.view') ? [{ href: '/laser', label: 'Laser', icon: I.laser, on: path.startsWith('/laser') }] : []),
    ...(can('polish.work') ? [{ href: '/polish', label: 'Polish', icon: I.polish, on: path.startsWith('/polish') }] : []),
    ...(can('stock.view') ? [{ href: '/stock', label: 'Stock', icon: I.stock, on: ['/stock', '/purchase', '/piece', '/labels'].some((p) => path.startsWith(p)) }] : []),
    { href: '/more', label: 'More', icon: I.more, on: ['/more', '/utilities', '/admin', '/help', '/sync', '/scan', '/hold', '/final', '/issue'].some((p) => path.startsWith(p)) },
  ];
  return (
    <div className="min-h-dvh bg-slate-50 lg:pl-60 print:pl-0">
      <header className="sticky top-0 z-40 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur">
        <Link href="/" className="mr-auto min-w-0 leading-tight">
          <span className="block truncate font-bold">Pearl CVD</span>
          <span className="block truncate text-xs text-slate-500">{boot?.site.name ?? '…'}</span>
        </Link>
        <SyncBadge />
        {person && can('stock.view') && <Link href="/scan" aria-label="Scan" className="flex h-12 items-center gap-1.5 rounded-full bg-sky-600 pl-3.5 pr-4 font-semibold text-white shadow-sm active:bg-sky-700"><Icon d={I.scan} className="h-6 w-6" /><span className="text-sm">Scan</span></Link>}
        {person && <button onClick={() => void signOutPerson()} aria-label={`${person.name} · Switch person`} title={`${person.name} · tap to switch person`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-bold text-white">
          {person.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</button>}
      </header>
      {bootError && <p className="m-4 rounded-xl bg-red-50 p-4 text-red-800">{bootError}</p>}
      {!person ? <PersonPicker /> : (
        <>
          <div className="pb-24 lg:pb-0 print:pb-0">{children}</div>
          <SavedAck />
          {/* phone: bottom tab bar · PC: left sidebar */}
          <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:inset-y-0 lg:left-0 lg:right-auto lg:w-60 lg:flex-col lg:border-r lg:border-t-0 lg:px-3 lg:pt-20" aria-label="Main">
            {nav.map((n) => (
              <Link key={n.href} href={n.href} aria-current={n.on ? 'page' : undefined}
                className={`flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-xs font-medium lg:flex-none lg:flex-row lg:justify-start lg:gap-3 lg:rounded-xl lg:px-3 lg:py-3 lg:text-sm ${n.on ? 'text-slate-900 lg:bg-slate-100' : 'text-slate-500'}`}>
                <Icon d={n.icon} className={`h-6 w-6 ${n.on ? 'stroke-[2.5]' : ''}`} />{n.label}</Link>))}
          </nav>
        </>
      )}
    </div>
  );
}
