'use client';
// The time-lock card (owner 24-12-2026): the live factory clock and one box to tick. The ticked minute is what is saved, for Start methane,
// Resume methane and Shut down alike, and the same minute stands above the keypad when the PIN is asked.
import { type ReactNode, useEffect, useState } from 'react';
import { Glyph } from '@/components/Icon';
import { hhmm } from '@/lib/floor';
import { clock, istDay, istShort, istTime, LOCK_MS, LOCK_OLD, lockFresh, type Receipt } from '@/lib/timeLock';
import { useNow } from './Sop';

export interface Lock { at: number | null; set: (on: boolean) => void; /** the locked time, or null and the box is open again */ take: () => number | null; old: boolean }
/** a tick that opens again by itself after 9 minutes */
export function useTimeLock(): Lock {
  const [at, setAt] = useState<number | null>(null); const [old, setOld] = useState(false);
  useEffect(() => { if (at == null) return; const t = setTimeout(() => { setAt(null); setOld(true); }, Math.max(0, at + LOCK_MS - Date.now())); return () => clearTimeout(t); }, [at]);
  return { at, old, set: (on) => { setAt(on ? Date.now() : null); setOld(false); }, take: () => { if (lockFresh(at)) return at; setAt(null); setOld(true); return null; } };
}

export function TimeLock({ lock, name, tick }: { lock: Lock; /** "Start time" */ name: string; /** what the person confirms */ tick: string }) {
  const now = useNow(true, 1000);   // only this card redraws every second, not the form around it
  const on = lock.at != null; const shown = lock.at ?? now; const left = on && now ? Math.min(9, Math.max(0, Math.ceil((lock.at! + LOCK_MS - now) / 60_000))) : 9;
  return (
    <section aria-label={`Lock the ${name.toLowerCase()}`} className={`rounded-2xl p-4 ring-1 ring-inset transition-colors ${on ? 'bg-emerald-500/10 ring-emerald-600/40' : 'bg-amber-500/10 ring-amber-500/40'}`}>
      <p className={`flex items-center gap-1.5 text-sm font-semibold ${on ? 'text-emerald-800' : 'text-amber-900'}`}><Glyph k={on ? 'hold' : 'run'} className="h-4 w-4" />{on ? `${name} locked` : 'Factory time now'}
        {on && <span className="ml-auto text-xs font-medium">good for {left} min</span>}</p>
      <p className="mt-1 text-3xl font-bold leading-tight tabular-nums text-slate-900" aria-live="off">{shown ? istTime(shown) : '—'}</p>
      <p className="text-sm font-medium text-slate-700">{shown ? `${istDay(shown)} · IST` : ' '}</p>
      <label className="mt-2 flex min-h-12 items-center gap-3 rounded-xl bg-white/60 px-3 py-2 text-sm font-medium text-slate-900">
        <input type="checkbox" className="h-6 w-6 shrink-0" checked={on} onChange={(e) => lock.set(e.target.checked)} /><span>{tick}</span></label>
      {lock.old && !on && <p className="mt-2 text-sm font-medium text-red-700" role="alert">{LOCK_OLD}</p>}
    </section>);
}

/** what stands above the keypad: the minute that will be saved, and the running hours at a shut down */
export function LockedLine({ name, at, hours }: { name: string; at: number; hours?: number | null }) {
  return (
    <div className="mb-3 rounded-2xl bg-slate-500/10 p-3 text-center" aria-label={name}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{name}</p>
      <p className="text-xl font-bold tabular-nums text-slate-900">{clock(at)}</p>
      {hours != null && <p className="mt-1 border-t border-dashed border-slate-400/50 pt-1 text-sm text-slate-700">Total running hours <b className="text-lg tabular-nums text-slate-900">{hhmm(hours)}</b></p>}
    </div>);
}

const Line = ({ k, children }: { k: string; children: ReactNode }) => <div className="flex items-baseline justify-between gap-3"><dt className="text-sm text-slate-600">{k}</dt><dd className="text-right font-semibold tabular-nums text-slate-900">{children}</dd></div>;
/** the running-hours receipt: started, shut down, every stretch in between when the run was resumed, and the total in big figures */
export function HoursReceipt({ r, title, live }: { r: Receipt; title: ReactNode; /** still counting */ live?: boolean }) {
  return (
    <section aria-label="Running hours receipt" className="surface overflow-hidden">
      <div className="px-4 pb-3 pt-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Running hours</p>
        <p className="font-semibold text-slate-900">{title}</p>
        <dl className="mt-2 space-y-1"><Line k="Started">{clock(r.start)}</Line><Line k={live ? 'Now' : 'Shut down'}>{clock(r.end)}</Line></dl>
      </div>
      {r.parts.length > 1 && <ol className="space-y-1.5 border-t border-dashed border-slate-300 px-4 py-3" aria-label="Every stretch of methane">
        {r.parts.map((p, i) => (<li key={p.from}>
          <div className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 text-slate-700"><b className="text-slate-900">Run {i + 1}</b> · <span className="whitespace-nowrap">{istShort(p.from)} → {istShort(p.to)}</span></span><b className="shrink-0 tabular-nums text-slate-900">{hhmm(p.h)}</b></div>
          {p.stopH != null && <div className="flex items-baseline justify-between gap-3 text-xs text-slate-600"><span className="min-w-0">Stopped{p.note ? ` · ${p.note}` : ''}</span><span className="shrink-0 tabular-nums">{hhmm(p.stopH)} not counted</span></div>}
        </li>))}</ol>}
      <div className="flex items-end justify-between gap-3 border-t-2 border-dashed border-slate-300 bg-slate-500/5 px-4 py-3">
        <span className="text-sm font-semibold text-slate-700">Total running hours{r.parts.length > 1 && <span className="block text-xs font-normal">{r.parts.length} runs added up</span>}</span>
        <span className="text-4xl font-bold leading-none tabular-nums text-slate-900">{hhmm(r.total)}<span className="ml-1 text-base font-semibold text-slate-600">h</span></span></div>
    </section>);
}
