'use client';
// App frame (owner 02-12-2026 redesign): a small header (site, sync, scan, who is signed in) and ONE navigation —
// bottom tab bar on phones (thumb reach), sidebar on a PC. Five places: Today · Machines · Laser · Stock · More.
import { Button } from '@/components/ui/Button';
import Sheet from '@/components/ui/Sheet';
import { SCAN_AGAIN } from '@/lib/gun';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useScrollKeep } from '@/lib/keep';
import { usePageTitle } from '@/lib/usePageTitle';
import dynamic from 'next/dynamic';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { slideLens } from '@/lib/motion';
import { applyTheme, setTheme, watchSystemTheme } from '@/lib/theme';
import { fieldBeside, focusNextField, plainBox, watchKeyboard } from '@/lib/focus';
import { openFreshNext } from '@/lib/freshPage';
import { warmTabs } from '@/lib/warm';
import { DESK_PLACES, deskOf, mayBoxes, packetLink, stationAllows, stationOf } from '@/lib/desk';
import { counts, subscribe } from '@/lib/outbox';
import { DEVICE_OFF, useSession } from '@/lib/session';
import PersonPicker from './PersonPicker';
import LockScreen from './passkey/LockScreen';
import PasskeyOffer from './passkey/PasskeyOffer';
import ReceiveBanner from './ReceiveBanner';
import SavedAck from './SavedAck';
import CropHost from './CropHost';
import SyncBadge from './SyncBadge';
import { PROC_KEY } from './ProcessSwitch';
import { Loading } from '@/components/ui';
// loaded at the first tap only: the search and what it reads stay out of the start of every page
const SearchSheet = dynamic(() => import('./SearchSheet'), { ssr: false });

const I = {
  today: 'M3 12l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  machines: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z',
  batches: 'M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5',
  laser: 'M12 2v6M12 16v6M2 12h6M16 12h6M12 12l7-7M12 12l-7 7',
  polish: 'M4 15h16M6 15l1.5-6h9L18 15M8 19h8M12 5v4',
  stock: 'M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7M12 11v10',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  admin: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
  sun: 'M12 4V2M12 22v-2M4.9 4.9 3.5 3.5M20.5 20.5l-1.4-1.4M4 12H2M22 12h-2M4.9 19.1l-1.4 1.4M20.5 3.5l-1.4 1.4M12 17a5 5 0 100-10 5 5 0 000 10z',
  moon: 'M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z',
  scan: 'M4 7V5a1 1 0 011-1h2M17 4h2a1 1 0 011 1v2M20 17v2a1 1 0 01-1 1h-2M7 20H5a1 1 0 01-1-1v-2M7 12h10',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4',
};
const MAP = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" preserveAspectRatio="none">'
  + '<defs><linearGradient id="r" x1="0" x2="1"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#000"/></linearGradient>'
  + '<linearGradient id="g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#0f0"/><stop offset="1" stop-color="#000"/></linearGradient>'
  + '<filter id="b"><feGaussianBlur stdDeviation="7"/></filter></defs>'
  + '<rect width="200" height="100" fill="url(#r)"/><rect width="200" height="100" fill="url(#g)" style="mix-blend-mode:screen"/>'
  + '<rect x="14" y="14" width="172" height="72" rx="36" fill="rgb(128,128,0)" filter="url(#b)"/></svg>');
/** the lens filter used by .lg-refract (globals.css); only Chromium runs it inside backdrop-filter */
const RefractFilter = () => (
  <svg aria-hidden width="0" height="0" className="pointer-events-none absolute" style={{ position: 'absolute' }}>
    <filter id="lg-refract" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
      <feImage href={MAP} x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="map" />
      <feDisplacementMap in="SourceGraphic" in2="map" scale="36" xChannelSelector="R" yChannelSelector="G" />
    </filter>
  </svg>);
const LAST_PERSON = 'pearl-last-person';
const Icon = ({ d, className = 'h-6 w-6' }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden><path d={d} /></svg>);

export default function AppShell({ children }: { children: ReactNode }) {
  const { ready, signedIn, boot, person, bootError, can, signOutPerson, signOutDevice, passkey } = useSession();
  const [searching, setSearching] = useState(false);
  const [askOut, setAskOut] = useState(false);
  const path = usePathname(); const router = useRouter();
  useScrollKeep(path);   // Back returns to the same place in a list (owner 14-12-2026)
  usePageTitle(path);
  // the tapped place lights up at once, before its screen has loaded (owner 09-12-2026: "Batches does not respond"); cleared when the page changes
  const [tapped, setTapped] = useState<{ href: string; from: string } | null>(null);
  useEffect(() => { if (!tapped) return; const t = setTimeout(() => setTapped(null), 10_000); return () => clearTimeout(t); }, [tapped]);
  const isSetup = path === '/setup';
  // to the device sign-in. The iPhone Home Screen app has its own storage (signed out there) and its in-app move could wait for ever on a
  // hung screen file (floor 21-12-2026): it opens /setup in full at once; elsewhere the in-app move gets 3 s, then the page opens in full.
  useEffect(() => {
    if (!ready || signedIn || isSetup) return;
    if (isStandalone()) { window.location.replace('/setup'); return; }
    router.replace('/setup');
    const t = setTimeout(() => { if (window.location.pathname !== '/setup') window.location.replace('/setup'); }, 3000);
    return () => clearTimeout(t);
  }, [ready, signedIn, isSetup, router]);
  // laser / polish people stay in their own workspace (owner 20-12-2026): any other page opens their workspace
  // one shared route table (STATION_ROUTES in desk.ts); a page outside it, opened by URL or an old link, says so in one line (audit P1-8)
  const station = stationOf(person, boot);
  const [bounced, setBounced] = useState<string | null>(null);
  // the boxes are for the Admin, the owner and the shift incharge (owner 27-12-2026); an old link to a packet opens the packet
  const shut = !!person && ((!!station && !stationAllows(station, path)) || (path === '/boxes' && !mayBoxes(person, boot)));
  useEffect(() => { if (!shut) return; const pk = path === '/boxes' ? packetLink(window.location.search) : null; if (!pk) setBounced(path); router.replace(pk ?? `/${station ?? ''}`); }, [shut, station, path, router]);
  useEffect(() => { if (!bounced) return; const t = setTimeout(() => setBounced(null), 8000); return () => clearTimeout(t); }, [bounced]);
  useEffect(() => { if (bounced && path !== `/${station ?? ''}` && path !== bounced) setBounced(null); }, [path, bounced, station]);
  // a different person signed in on this phone: open their own desk (Today), not the screen the last person left open (audit F5)
  useEffect(() => {
    if (!person) return;
    let last: string | null = null; try { last = localStorage.getItem(LAST_PERSON); localStorage.setItem(LAST_PERSON, person.personId); } catch { /* storage blocked */ }
    if (last && last !== person.personId && window.location.pathname !== '/') router.replace('/');
  }, [person?.personId]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => watchKeyboard(), []);   // the box being filled stays above the phone keyboard (owner 14-12-2026)
  // Enter in a number box (weight, size, rate, qty…) moves to the next box, on every screen (owner 03-12-2026); a text box too, outside a <form> that sends itself (23-12-2026)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLInputElement | null;
      if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing || !t || t.tagName !== 'INPUT' || t.hasAttribute('data-own-enter')) return;
      const mode = t.getAttribute('inputmode'); const num = mode === 'decimal' || mode === 'numeric' || t.type === 'number';
      if (!num && (t.type !== 'text' || !!t.closest('form') || plainBox(t))) return;
      e.preventDefault(); focusNextField(t);
    };
    // phone keyboards show "Next" ("Done" on the last box) on the Enter key, and no list of old answers over the form
    const onFocus = (e: FocusEvent) => { const t = e.target as HTMLInputElement | null;
      if (t?.tagName !== 'INPUT') return;
      if (!t.hasAttribute('autocomplete') && !t.hasAttribute('list') && !/^(password|email)$/.test(t.type)) t.setAttribute('autocomplete', 'off');
      if (plainBox(t) || t.closest('form') || (t.hasAttribute('enterkeyhint') && !t.hasAttribute('data-kb-hint'))) return;
      t.setAttribute('data-kb-hint', ''); t.setAttribute('enterkeyhint', fieldBeside(t, 1) ? 'next' : 'done'); };
    document.addEventListener('keydown', onKey); document.addEventListener('focusin', onFocus);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('focusin', onFocus); };
  }, []);
  // phones: the top bar slides away while scrolling down a long list and comes back as soon as you scroll up (owner 06-12-2026)
  const [barHidden, setBarHidden] = useState(false);
  useEffect(() => {
    let last = window.scrollY; let ticking = false;
    const onScroll = () => {
      if (ticking) return; ticking = true;
      requestAnimationFrame(() => {
        const y = window.scrollY; const d = y - last;
        if (y < 64) setBarHidden(false);                   // near the top: always shown
        else if (d > 8) setBarHidden(true);                // scrolling down
        else if (d < -8) setBarHidden(false);              // scrolling up
        if (Math.abs(d) > 8 || y < 64) last = y;
        ticking = false;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => { setBarHidden(false); }, [path]);
  // Laser ⇄ Polish swap (ProcessSwitch) turns the page fade off; any other screen gets it back
  useEffect(() => { if (!/^\/(laser|polish)/.test(path)) document.documentElement.removeAttribute('data-proc-swap'); }, [path]);
  const [lastProc, setLastProc] = useState<string | null>(null);   // which of Laser / Polish the shared tab opens
  useEffect(() => {
    const k = path.startsWith('/polish') ? 'polish' : path.startsWith('/laser') ? 'laser' : null;
    try { if (k) localStorage.setItem(PROC_KEY, k); setLastProc(k ?? localStorage.getItem(PROC_KEY)); } catch { if (k) setLastProc(k); }
  }, [path]);   // a new screen always starts with the bar
  // pages with their own sticky bar (Batches stages) sit right under the top bar, or at the very top while it is hidden
  useEffect(() => { document.documentElement.toggleAttribute('data-bar-hidden', barHidden); }, [barHidden]);
  // light / dark: keep the chosen look, follow the phone when the choice is System
  const [dark, setDark] = useState(false);
  useEffect(() => {
    applyTheme(); const sync = () => setDark(document.documentElement.dataset.theme === 'dark'); sync();
    const mo = new MutationObserver(sync); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const stop = watchSystemTheme(); return () => { mo.disconnect(); stop(); };
  }, []);
  // real refraction on Android (Chromium runs SVG filters in backdrop-filter; iPhone Safari and Firefox do not)
  useEffect(() => {
    const ua = navigator.userAgent; const chromium = /Chrome\/\d+/.test(ua) && !/Edg\/|OPR\/|SamsungBrowser/.test(ua) && !/iPhone|iPad|iPod/.test(ua);
    const reduced = matchMedia('(prefers-reduced-transparency: reduce)').matches;
    document.documentElement.toggleAttribute('data-refract', chromium && !reduced);
  }, []);
  // phones: load the barcode reader in the background so the first scan is instant
  useEffect(() => {
    if (!/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) return;
    const go = () => void import('./Scanner').then((m) => m.warmScanner()).catch(() => {});
    const w = window as unknown as { requestIdleCallback?: (cb: () => void) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(go); else setTimeout(go, 1500);
  }, []);
  useEffect(() => { if (person) return warmTabs(can); }, [person?.personId]);   // eslint-disable-line react-hooks/exhaustive-deps -- once per person
  // the lens slides (and stretches) to the open place on a spring — transform only, run by the GPU
  const pill = useRef<HTMLDivElement>(null); const lens = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const box = pill.current; const l = lens.current; if (!box || !l) return;
    const place = () => { const a = box.querySelector<HTMLElement>('a[aria-current="page"]'); if (a) slideLens(l, a.offsetLeft, a.offsetWidth); };
    place(); const ro = new ResizeObserver(place); ro.observe(box); return () => ro.disconnect();
  });
  if (isSetup) return <>{children}</>;
  if (!ready || !signedIn) return <StartLoading />;
  // a personal phone with Face ID / Fingerprint: its own lock screen, with nothing of the app around or behind it (PR 163)
  const owner = passkey && boot?.people.find((p) => p.id === passkey.personId);
  if (!person && passkey && owner && owner.has_pin && bootError !== DEVICE_OFF) return <LockScreen who={owner} passkey={passkey} />;

  // every place this person may open; the bottom bar shows the ones of their working screen (owner 08-12-2026), the rest are under More
  const all: { href: string; label: string; icon: string; on: boolean; aria?: string }[] = [
    { href: '/', label: 'Today', icon: I.today, on: path === '/' },
    ...(can('machines.view') ? [{ href: '/machines', label: 'Machines', icon: I.machines, on: path.startsWith('/machine') || path === '/result' }] : []),
    ...(can('machines.view') ? [{ href: '/batches', label: 'Batches', icon: I.batches, on: path.startsWith('/batch') }] : []),
    ...(can('laser.view') ? [{ href: '/laser', label: 'Laser', icon: I.laser, on: path.startsWith('/laser') }] : []),
    ...(can('polish.work') ? [{ href: '/polish', label: 'Polish', icon: I.polish, on: path.startsWith('/polish') }] : []),
    ...(can('stock.view') ? [{ href: '/stock', label: 'Stock', icon: I.stock, on: ['/stock', '/purchase', '/piece', '/labels'].some((p) => path.startsWith(p)) }] : []),
    ...(can('admin.manage') ? [{ href: '/admin', label: 'Admin', icon: I.admin, on: path.startsWith('/admin') }] : []),
  ];
  const going = tapped && tapped.from === path ? tapped.href : null;
  // Laser and Polish share one place in the bottom bar (owner 09-12-2026); it opens the one used last, the page has a switch
  const desk = DESK_PLACES[deskOf(person, boot)].map((h) => all.find((n) => n.href === h)).filter((n): n is (typeof all)[number] => !!n)
    .filter((n) => !station || stationAllows(station, n.href));   // a station person's bar never shows a place that would send them back
  // owner 14-12-2026: anyone who can open both shares one Laser·Polish place (label "Laser/P", 22-12-2026: "Laser·Poli…" clipped at 360–390 px), whatever their working screen (Polish is not left in More)
  const both = desk.some((n) => n.href === '/laser') && all.some((n) => n.href === '/polish');
  const procHref = path.startsWith('/polish') || (!path.startsWith('/laser') && lastProc === 'polish') ? '/polish' : '/laser';
  const places = (both ? desk.filter((n) => n.href !== '/polish').map((n) => (n.href === '/laser'
      ? { href: procHref, label: 'Laser/P', aria: 'Laser and Polish', icon: I.laser, on: path.startsWith('/laser') || path.startsWith('/polish') } : n)) : desk)
    .map((n) => (going ? { ...n, on: n.href === going } : n));
  const onIdx = places.findIndex((n) => n.on);
  // Scan has its own button, it is not a More page (plan 16-12-2026: /scan lit up More)
  // station people get More too (sync, help, boxes, maintenance, sign out), listing only their route table (more/page.tsx)
  const more = { href: '/more', label: 'More', icon: I.more, on: onIdx < 0 && path !== '/' && !path.startsWith('/scan') };
  return (
    <div className="min-h-dvh lg:pl-60 print:pl-0">
      <header data-app-bar className={`sticky top-0 z-40 flex h-[calc(4rem+env(safe-area-inset-top))] items-center pt-[env(safe-area-inset-top)] gap-2 lg-bar px-4 transition-transform duration-300 ease-out motion-reduce:transition-none lg:translate-y-0 ${barHidden ? '-translate-y-full' : 'translate-y-0'}`}>
        <Link href="/" aria-label="Pearl CVD · home" className="mr-auto flex min-w-0 items-center gap-2 leading-tight">
          <img src="/logo-mark.svg" alt="" width={653} height={847} className="h-10 w-auto shrink-0" />
          <span className="hidden min-w-0 sm:block"><span className="block truncate font-semibold">Pearl CVD</span>
          <span className="block truncate text-xs text-slate-500">{boot?.site.name ?? '…'}</span></span>
        </Link>
        <SyncBadge />
        {/* one button in the header (01-01-2027): search, scan, look and sign out are in its menu; without a person only light / dark is left */}
        {!person && <button onClick={() => setTheme(dark ? 'light' : 'dark')} aria-label={dark ? 'Light mode' : 'Dark mode'} className="btn-glass press flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-700"><Icon d={dark ? I.sun : I.moon} className="h-5 w-5" /></button>}
        {person && <button onClick={() => setAskOut(true)} aria-label={`${person.name} · Sign out, search and scan`} title={`${person.name} · search, scan, sign out`} className="btn-glass press flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold text-slate-800">
          {person.name.replace(/[()]/g, '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</button>}
      </header>
      {person && searching && <SearchSheet close={() => setSearching(false)} />}
      {/* owner 14-12-2026: on a shared phone one person signs out, then "Who are you?" lets the next pick their name and enter their PIN */}
      {person && askOut && <SignOutSheet name={person.name} where={[boot?.device.label, boot?.site.name].filter(Boolean).join(' · ')} shared={boot?.device.mode === 'shared'}
        onOut={() => { setAskOut(false); void signOutPerson(); }} onClose={() => setAskOut(false)}
        tools={<>
          {can('stock.view') && <Button kind="secondary" full onClick={() => { setAskOut(false); setSearching(true); }}><Icon d={I.search} className="h-5 w-5" />Search</Button>}
          {can('stock.view') && <Button kind="secondary" full href="/scan" onClick={() => { setAskOut(false); window.dispatchEvent(new Event(SCAN_AGAIN)); }}><Icon d={I.scan} className="h-5 w-5" />Scan</Button>}
          <Button kind="secondary" full onClick={() => setTheme(dark ? 'light' : 'dark')}><Icon d={dark ? I.sun : I.moon} className="h-5 w-5" />{dark ? 'Light mode' : 'Dark mode'}</Button>
        </>}
        logOut={canLogOut(person, boot) ? () => { setAskOut(false); void signOutDevice(); } : undefined} />}
      {bootError && <p className="m-4 rounded-xl bg-red-50 p-4 text-red-800" role="alert">{bootError}</p>}
      {bootError === DEVICE_OFF ? (
        <main className="mx-auto max-w-sm p-6 text-center">
          <p className="text-slate-600">Nobody can sign in or save work on this device until it is switched on. Work already saved stays.</p>
          <button onClick={() => void signOutDevice()} className="mt-4 h-12 w-full rounded-2xl border border-slate-300 bg-white font-semibold text-slate-800">Sign in as another device</button>
        </main>
      ) : !person ? <PersonPicker /> : (
        <>
          <div className="kb-room pb-[calc(env(safe-area-inset-bottom)+7rem)] lg:pb-0 print:pb-0">
            {bounced && <p role="status" className="mx-4 mt-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900 ring-1 ring-amber-300 print:hidden">
              {station ? `${pageName(bounced)} is not open for the ${station === 'laser' ? 'Laser' : 'Polish'} desk, so ${station === 'laser' ? 'Laser' : 'Polish'} is shown.` : `${pageName(bounced)} is for Admin and Shift Incharge, so Today is shown.`}</p>}
            <ReceiveBanner />{shut ? null /* being sent to its own screen: the other page does not ask the server first */ : children}</div>
          <SavedAck />
          <PasskeyOffer />
          <CropHost />
          <RefractFilter />
          {/* phone: floating liquid-glass bar (owner 05-12-2026) — the places in one pill, More as its own round button */}
          <nav aria-label="Main" data-dock-hidden={barHidden || undefined} className={`${barHidden ? 'translate-y-[calc(100%+1.5rem)] focus-within:translate-y-0' : ''} transition-transform duration-300 ease-out motion-reduce:transition-none pointer-events-none fixed inset-x-0 bottom-0 z-40 flex items-end gap-2 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-[calc(env(safe-area-inset-bottom)+0.625rem)] max-[380px]:gap-1.5 lg:hidden print:hidden`}>
            {/* soft fade behind the floating bar: the list scrolling under it does not show through the gaps (owner 09-12-2026, Stock list) */}
            <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-[calc(100%+1.25rem)] bg-gradient-to-t from-[var(--app-bg)] from-60% to-transparent" />
            <div ref={pill} className="lg lg-refract pointer-events-auto relative flex min-w-0 flex-1 items-stretch rounded-full p-1">
              {/* the bubble slides to the open place (liquid motion) */}
              <span ref={lens} aria-hidden className={`lens pointer-events-none absolute inset-y-1 left-0 origin-left rounded-full transition-opacity duration-200 ${onIdx >= 0 ? 'opacity-100' : 'opacity-0'}`} />
              {places.map((n) => (
                <Link key={n.href} href={n.href} aria-label={n.aria} aria-current={n.on ? 'page' : undefined} onClick={() => setTapped({ href: n.href, from: path })}
                  className={`relative z-10 flex min-h-[3.5rem] min-w-[2.75rem] flex-1 basis-0 flex-col items-center justify-center gap-1 overflow-hidden rounded-full px-0.5 text-[10px] font-medium leading-none tracking-tight transition-[color,transform] duration-200 active:scale-90 max-[380px]:text-[9px] ${n.on ? 'text-slate-900' : 'text-slate-600'}`}>
                  <Icon d={n.icon} className={`h-[22px] w-[22px] shrink-0 transition-transform duration-300 max-[380px]:h-5 max-[380px]:w-5 ${n.on ? 'scale-110 stroke-[2.4]' : ''}`} /><span className="block max-w-full truncate">{n.label}</span></Link>))}
            </div>
            {more && <Link href={more.href} aria-current={more.on ? 'page' : undefined}
              aria-label="More" className={`lg lg-refract pointer-events-auto flex h-16 w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-full text-[10px] font-semibold leading-none transition-transform duration-200 active:scale-90 max-[380px]:h-14 max-[380px]:w-14 ${more.on ? 'lg-on text-slate-900' : 'text-slate-600'}`}>
              <Icon d={more.icon} className="h-[22px] w-[22px]" />{more.label}</Link>}
          </nav>
          {/* PC: left sidebar */}
          <nav className="lg-bar fixed inset-y-0 left-0 z-40 hidden w-60 flex-col px-3 pt-20 lg:flex print:hidden" aria-label="Main">
            {(station ? [...places, more] : [...all, { ...more, on: !all.some((n) => n.on) }]).map((n) => (
              <Link key={n.href} href={n.href} aria-current={n.on ? 'page' : undefined}
                className={`press flex items-center gap-3 rounded-2xl px-3 py-3 text-sm font-medium ${n.on ? 'bg-slate-500/10 text-slate-900 ring-1 ring-inset ring-slate-500/25' : 'text-slate-600 hover:bg-white/50'}`}>
                <Icon d={n.icon} className={`h-6 w-6 ${n.on ? 'stroke-[2.5]' : ''}`} />{n.label}</Link>))}
          </nav>
        </>
      )}
    </div>
  );
}

/** "Machines" for /machines?x=1: the page named in the restricted-route notice */
const pageName = (p: string) => { const w = p.split(/[/?#]/).filter(Boolean)[0] ?? 'That page'; return w.charAt(0).toUpperCase() + w.slice(1); };
/** the app opened from the Home Screen (iPhone standalone / installed PWA) */
const isStandalone = () => { try { return matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true; } catch { return false; } };
/** start-up spinner; past 5 s it offers a way out (iPhone Home Screen app stuck on "Loading…", floor 21-12-2026). Saved work is in the phone. */
function StartLoading() {
  const [slow, setSlow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSlow(true), 5000); return () => clearTimeout(t); }, []);
  return (<>
    <Loading text="Loading…" />
    {slow && <div className="mx-auto grid max-w-sm gap-2 px-6 pb-6" role="group" aria-label="Taking long">
      <p className="text-center text-sm text-slate-600">This is taking longer than usual.</p>
      <button type="button" onClick={() => void openFreshNext().then(() => window.location.reload())} className="press h-12 rounded-2xl btn-liquid font-semibold">Reload app</button>
      <button type="button" onClick={() => window.location.replace('/setup')} className="press h-12 rounded-2xl border border-slate-300 bg-white font-semibold text-slate-800">Go to sign in</button>
    </div>}
  </>);
}

/** "Signed in as …" with a big Sign out (owner 14-12-2026); on a shared phone the next person then picks their name and enters their PIN */
export function SignOutSheet({ name, where, shared, onOut, onClose, logOut, tools }: { /** the header's search, scan and look */ tools?: ReactNode; name: string; where: string; shared: boolean; onOut: () => void; onClose: () => void; logOut?: () => void }) {
  const unsent = useUnsent(!!logOut);
  return (
    <Sheet label="Sign out" title={name} sub={`Signed in${where ? ` · ${where}` : ''}`} width="max-w-sm" z="z-[70]" close={onClose} action={null}
      footer={<>
        <Button kind="danger" big full onClick={onOut}>Sign out</Button>
        {logOut && <LogOutButton unsent={unsent} logOut={logOut} />}
        <Button kind="ghost" full onClick={onClose}>Cancel</Button>
      </>}>
      {tools && <div className="grid gap-2">{tools}</div>}
      <p className="text-sm text-slate-700">{shared ? 'After you sign out, the next person taps their name and enters their PIN.' : 'You will enter your PIN again to come back in.'} Work you saved stays and still sends.</p>
    </Sheet>);
}

/** owner 14-12-2026: on their own (personal) phone the owner and admin can log out fully: the phone goes back to the first sign-in screen */
export const canLogOut = (person: { role: string } | null, boot: Parameters<typeof deskOf>[1]) =>
  !!person && boot?.device.mode === 'personal' && (person.role === 'admin' || ['owner', 'admin'].includes(deskOf(person as Parameters<typeof deskOf>[0], boot)));
/** entries on this phone not sent yet: logging out would leave them behind, so it waits for them */
export function useUnsent(on: boolean) {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => { if (!on) return; const read = () => void counts().then((c) => setN(c.pending + c.conflict)); read(); return subscribe(read); }, [on]);
  return n;
}
export function LogOutButton({ unsent, logOut }: { unsent: number | null; logOut: () => void }) {
  return <>
    <button onClick={logOut} disabled={unsent !== 0} className="press mt-2 h-12 w-full rounded-2xl font-semibold text-red-700 ring-1 ring-inset ring-red-500/40 disabled:opacity-50">Log out of this phone</button>
    <p className="mt-1 text-center text-xs text-slate-600">{unsent ? `${unsent} entr${unsent === 1 ? 'y is' : 'ies are'} not sent yet. Connect to the internet and wait for them to send, then log out.`
      : 'The phone goes back to the first sign-in screen.'}</p></>;
}
