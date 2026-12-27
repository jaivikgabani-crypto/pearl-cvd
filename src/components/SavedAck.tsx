'use client';
// Shows the save confirmations (see lib/saved.ts):
//  · big: a full-screen card with a drawn tick, title and what was saved; closes by itself or on tap
//  · small: a toast above the bottom bar
//  No tick on single fields (owner 05-12-2026): forms with many boxes are confirmed once, on save. One-at-a-time entry shows StepSaved.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { PeCodes } from '@/components/PeCode';
import { madeTitle } from '@/lib/newNumbers';
import { ACK_KEY, type Ack } from '@/lib/saved';
import { Spinner } from '@/components/ui';

const TONE = { red: 'bg-red-500/10 text-red-800', amber: 'bg-amber-400/15 text-amber-900', sky: 'bg-sky-500/10 text-sky-800', plain: 'bg-slate-500/10 text-slate-800' } as const;

export default function SavedAck() {
  const [big, setBig] = useState<(Ack & { k: number; online: boolean }) | null>(null);
  const [small, setSmall] = useState<(Ack & { k: number }) | null>(null);
  const [fail, setFail] = useState<(Ack & { k: number }) | null>(null);
  const [saving, setSaving] = useState(0);   // saves waiting for the server (online-only, owner 16-12-2026)
  useEffect(() => {
    const on = (e: Event) => setSaving((n) => Math.max(0, n + ((e as CustomEvent<boolean>).detail ? 1 : -1)));
    window.addEventListener('pearl-saving', on); return () => window.removeEventListener('pearl-saving', on);
  }, []);

  useEffect(() => {
    const onSaved = (e: Event) => {
      const a = (e as CustomEvent<Ack>).detail;
      try { navigator.vibrate?.(a.level === 'fail' ? [120, 60, 120] : a.level === 'big' ? [40, 60, 40] : 30); } catch { /* not supported */ }
      if (a.level === 'fail') { setFail({ ...a, k: Date.now() }); return; }
      if (a.level === 'big') { setSmall(null); setBig({ ...a, k: Date.now(), online: navigator.onLine }); }
      else setSmall({ ...a, k: Date.now() });
    };
    try {   // a card saved just before a page reload (offline navigation)
      const kept = JSON.parse(sessionStorage.getItem(ACK_KEY) ?? 'null') as (Ack & { at: number }) | null;
      if (kept && Date.now() - kept.at < 4000) setBig({ ...kept, k: kept.at, online: navigator.onLine }); else sessionStorage.removeItem(ACK_KEY);
    } catch { /* storage blocked */ }
    window.addEventListener('pearl-saved', onSaved);
    return () => { window.removeEventListener('pearl-saved', onSaved); };
  }, []);
  const close = () => { setBig(null); try { sessionStorage.removeItem(ACK_KEY); } catch { /* storage blocked */ } };
  // a card with details stays longer; one with something important marked (a defect, a plan) stays until OK
  useEffect(() => { if (!big || big.next?.length || big.keep) return; const t = setTimeout(close, Math.max(1200, (big.made?.length ? 8000 : big.lines?.length ? 5000 : 2600) - (Date.now() - big.k))); return () => clearTimeout(t); }, [big]);
  useEffect(() => { if (!small) return; const t = setTimeout(() => setSmall(null), 2000); return () => clearTimeout(t); }, [small]);
  useEffect(() => { if (!fail?.href) return; const t = setTimeout(() => setFail(null), 9000); return () => clearTimeout(t); }, [fail]);

  return (<>
    {saving > 0 && !fail && !big && <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-3 z-[90] flex justify-center px-4">
      <span className="inline-flex items-center gap-2 rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-lg"><Spinner size={14} current />Saving…</span></div>}
    {/* refused by the server (owner 16-12-2026): never a green tick. In the background: a red toast that opens /sync.
        On a form: a red card that stays until OK; the form stays filled in so the cause can be fixed and saved again. */}
    {fail && (fail.href
      ? <div key={fail.k} role="alert" className="fixed inset-x-0 bottom-24 z-[80] flex justify-center px-4 lg:bottom-8">
          <Link href={fail.href} onClick={() => setFail(null)} className="press inline-flex max-w-full animate-[slidein_.25s_ease-out] flex-col rounded-2xl bg-red-700 px-4 py-2.5 text-white shadow-lg">
            <span className="font-semibold">✕ {fail.title}</span>{fail.sub && <span className="truncate text-sm opacity-90">{fail.sub}</span>}</Link></div>
      : <div key={fail.k} role="alertdialog" aria-live="assertive" aria-label={fail.title} className="fixed inset-0 z-[80] flex animate-[fadein_.2s_ease-out] items-center justify-center bg-slate-900/50 p-6 backdrop-blur-sm">
          <div className="glass-sheet w-full max-w-sm rounded-3xl p-7 text-center">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-red-600 text-4xl font-bold text-white" aria-hidden="true">!</div>
            <p className="mt-4 text-2xl font-bold text-red-700">{fail.title}</p>
            {fail.sub && <p className="mt-2 rounded-xl bg-red-500/10 px-3 py-2 text-left text-sm font-medium text-red-800">{fail.sub}</p>}
            <p className="mt-3 text-sm text-slate-600">Nothing was saved. Your entries are still on the form: fix the cause and tap Save again.</p>
            <button onClick={() => setFail(null)} className="press btn-liquid mt-5 h-14 w-full rounded-2xl text-lg font-semibold text-white">OK</button>
          </div></div>)}
    {small && <div key={small.k} role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex justify-center px-4 lg:bottom-8">
      <span className="inline-flex animate-[slidein_.25s_ease-out] items-center gap-2 rounded-full bg-emerald-700 px-4 py-2.5 font-semibold text-white shadow-lg">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-sm text-emerald-700">✓</span>{small.title}{small.sub && <span className="font-normal opacity-90">· {small.sub}</span>}</span>
    </div>}
    {big && <div key={big.k} role="alertdialog" aria-live="assertive" aria-label={`${big.title} · saved`} onClick={big.next?.length || big.keep ? undefined : close}
      className="fixed inset-0 z-[70] flex animate-[fadein_.2s_ease-out] items-center justify-center bg-slate-900/50 p-6 backdrop-blur-sm">
      <div className="glass-sheet w-full max-w-sm animate-[popin_.35s_cubic-bezier(.2,1.4,.4,1)] rounded-3xl p-7 text-center">
        <svg viewBox="0 0 52 52" className="mx-auto h-24 w-24" aria-hidden="true">
          <circle cx="26" cy="26" r="24" fill="#059669" className="origin-center animate-[popin_.4s_ease-out]" />
          <path d="M15 27 l7 7 l15 -16" fill="none" stroke="white" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" className="ack-draw" />
        </svg>
        <p className="mt-4 text-2xl font-bold text-slate-900">{big.title}</p>
        {big.sub && <p className="mt-1 text-slate-600">{big.sub}</p>}
        {big.made?.length ? <div className="mt-4 max-h-[36dvh] space-y-2 overflow-y-auto" aria-label="New numbers">
          {big.made.map((g) => <div key={g.label} className="rounded-xl bg-slate-500/10 px-3 py-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{madeTitle(g)}</p>
            <p className={`break-words font-bold text-slate-900 ${g.nos.length > 3 ? 'text-base' : 'text-xl'}`}>{g.pe ? <PeCodes nos={g.nos} max={40} /> : g.nos.join(', ')}</p></div>)}
        </div> : null}
        {big.lines?.length ? <div className="mt-4 text-left" aria-label={big.head ?? 'Marked'}>
          {big.head && <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">{big.head}</p>}
          <ul className="space-y-1.5">{big.lines.map((l, i) => <li key={i} className={`rounded-xl px-3 py-2 text-sm font-medium ${TONE[l.tone ?? 'plain']}`}>{l.text}</li>)}</ul></div> : null}
        {big.state === 'offline' ? <p className="mt-4 rounded-xl bg-amber-400/15 px-3 py-2 text-sm font-medium text-amber-900">Saved offline · will sync when online</p>
          : <p className="mt-4 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
          {/* online-only (owner 16-12-2026): a card shows only after the server answered */}Saved ✓ · the server has it</p>}
        {big.next?.length ? (<div className="mt-5 space-y-2" role="group" aria-label="What next">
          {big.ask && <p className="text-base font-semibold text-slate-800">{big.ask}</p>}
          {big.next.map((n, i) => <Link key={n.href} href={n.href} onClick={close}
            className={`press flex h-14 w-full items-center justify-center rounded-2xl text-lg font-semibold ${i === 0 ? 'btn-liquid text-white' : 'btn-glass text-slate-900'}`}>{n.label}</Link>)}
          <button onClick={close} className="press h-12 w-full rounded-2xl font-semibold text-slate-600">Later</button></div>)
          : big.keep ? <button onClick={close} className="press btn-liquid mt-5 h-14 w-full rounded-2xl text-lg font-semibold text-white">OK</button>
          : <p className="mt-3 text-xs text-slate-600">Tap anywhere to close</p>}
      </div>
    </div>}
  </>);
}
