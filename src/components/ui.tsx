'use client';
// Pearl CVD UI kit (owner 02-12-2026: usability first — how people interact with the data and how it is shown).
// One page header, sections, list rows (key facts only, details on tap), status pills, buttons. Use these everywhere.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { slideLens } from '@/lib/motion';

export type Tone = 'neutral' | 'green' | 'amber' | 'red' | 'blue' | 'violet';
const TONE: Record<Tone, string> = {
  neutral: 'bg-slate-500/10 text-slate-700 ring-slate-500/15', green: 'bg-emerald-500/15 text-emerald-800 ring-emerald-500/25', amber: 'bg-amber-400/20 text-amber-900 ring-amber-500/25',
  red: 'bg-red-500/15 text-red-800 ring-red-500/25', blue: 'bg-sky-500/15 text-sky-800 ring-sky-500/25', violet: 'bg-violet-500/15 text-violet-800 ring-violet-500/25' };
const DOT: Record<Tone, string> = { neutral: 'bg-slate-400', green: 'bg-emerald-500', amber: 'bg-amber-500', red: 'bg-red-500', blue: 'bg-sky-500', violet: 'bg-violet-500' };

/** Page: back arrow (optional), title + one line under it, at most one action on the right. */
export function Page({ title, sub, back, action, children, wide = false }:
  { title: ReactNode; sub?: ReactNode; back?: string | true; action?: ReactNode; children: ReactNode; wide?: boolean }) {
  const router = useRouter();
  return (
    <main className={`mx-auto w-full ${wide ? 'max-w-5xl' : 'max-w-2xl'} px-4 pb-6 pt-4 lg:pb-10`}>
      <div className="mb-4 flex items-center gap-3">
        {back && (typeof back === 'string'
          ? <Link href={back} aria-label="Back" className="btn-glass press -ml-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl text-slate-700">←</Link>
          : <button onClick={() => router.back()} aria-label="Back" className="btn-glass press -ml-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl text-slate-700">←</button>)}
        <div className="min-w-0 flex-1"><h1 className="truncate text-[1.65rem] font-bold tracking-tight text-slate-900">{title}</h1>{sub && <p className="truncate text-sm text-slate-600">{sub}</p>}</div>
        {action}
      </div>
      <div className="space-y-6">{children}</div>
    </main>
  );
}

/** A titled group of content. */
export function Section({ title, action, children }: { title?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section>
      {(title || action) && <div className="mb-2 flex items-baseline justify-between gap-2 px-1"><h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">{title}</h2>{action}</div>}
      {children}
    </section>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`surface p-4 ${className}`}>{children}</div>;
}

/** A list of rows in one white card. */
export function List({ children }: { children: ReactNode }) {
  return <ul className="surface divide-y overflow-hidden">{children}</ul>;
}

/** One row: a left mark, title + one line, a right value; the whole row is the tap target. */
export function Row({ href, onClick, lead, title, sub, right, tone, chevron = true, ariaLabel, wrap }:
  { href?: string; onClick?: () => void; lead?: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode; tone?: Tone; chevron?: boolean; ariaLabel?: string; wrap?: boolean }) {
  const body = (
    <>
      {tone && <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT[tone]}`} aria-hidden />}
      {lead}
      <span className="min-w-0 flex-1"><span className={`block font-semibold ${wrap ? '' : 'truncate'}`}>{title}</span>{sub && <span className={`block text-sm text-slate-600 ${wrap ? '' : 'truncate'}`}>{sub}</span>}</span>
      {right && <span className="shrink-0 text-right text-sm text-slate-600">{right}</span>}
      {(href || onClick) && chevron && <span className="shrink-0 text-slate-300" aria-hidden>›</span>}
    </>);
  const cls = 'flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-75 active:bg-sky-100/70';   // visible tap feedback
  return <li>{href ? <Link href={href} className={cls} aria-label={ariaLabel}>{body}</Link> : onClick ? <button onClick={onClick} className={cls} aria-label={ariaLabel}>{body}</button> : <div className={cls}>{body}</div>}</li>;
}

export function Pill({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${TONE[tone]}`}>{children}</span>;
}

/** machine number and run name as badges, same look on every batch / chocolate / seed / block (owner 10-12-2026) */
export function MachineBadge({ m, big }: { m?: string | null; big?: boolean }) {
  return m ? <span aria-label={`Machine ${m}`} className={`inline-flex shrink-0 items-center rounded-md bg-slate-900 font-black leading-none tracking-wide text-white ${big ? 'px-2 py-1 text-sm' : 'px-1.5 py-0.5 text-[11px]'}`}>{m}</span> : null;
}
/** The batch's name (owner 10-12-2026): [machine it is on now, if another] [first machine] RUN, batch no. small; else the batch no. */
export function BatchName({ b, here, big, noSub }: { b?: { batch_no?: string | null; ident_machine?: string | null; ident_run?: string | null } | null; here?: string | null; big?: boolean; noSub?: boolean }) {
  if (!b?.ident_run) return <b className="truncate">{b?.batch_no ?? 'New batch'}</b>;
  return (
    <span className="inline-flex min-w-0 items-center gap-1" aria-label={`Batch ${here && here !== b.ident_machine ? `${here} ` : ''}${b.ident_machine ?? ''} ${b.ident_run}`}>
      {here && b.ident_machine && here !== b.ident_machine && <><MachineBadge m={here} big={big} /><span aria-hidden className="text-slate-400">·</span></>}
      <MachineBadge m={b.ident_machine} big={big} /><b className={`truncate ${big ? 'text-lg' : ''}`}>{b.ident_run}</b>
      {!noSub && b.batch_no && <span className="shrink-0 text-xs font-normal text-slate-500">{b.batch_no}</span>}
    </span>);
}
export function RunBadge({ run, machine, big }: { run?: string | null; machine?: string | null; big?: boolean }) {
  // the machine has its own badge, so a run like "PE20 / R123" drops the machine part
  const r = run && machine ? run.replace(new RegExp(`^${machine}\\s*[/·-]\\s*`, 'i'), '') : run;
  return r ? <span aria-label={`Run ${r}`} className={`inline-flex shrink-0 items-center rounded-md bg-indigo-50 font-semibold leading-none text-indigo-800 ring-1 ring-inset ring-indigo-200 ${big ? 'px-2 py-1 text-sm' : 'px-1.5 py-0.5 text-[11px]'}`}>{r}</span> : null;
}

type BtnProps ={ children: ReactNode; onClick?: () => void; href?: string; kind?: 'primary' | 'secondary' | 'danger' | 'ghost'; disabled?: boolean; full?: boolean; big?: boolean; ariaLabel?: string; type?: 'button' | 'submit' };
export function Button({ children, onClick, href, kind = 'primary', disabled, full, big, ariaLabel, type = 'button' }: BtnProps) {
  const k = { primary: 'btn-liquid text-white', secondary: 'btn-glass text-slate-900',
    danger: 'btn-danger-liquid text-white', ghost: 'text-slate-600 hover:bg-white/60' }[kind];
  const cls = `press inline-flex items-center justify-center gap-2 rounded-2xl px-5 font-semibold disabled:opacity-40 disabled:active:scale-100 ${big ? 'h-14 text-lg' : 'h-12'} ${full ? 'w-full' : ''} ${k}`;
  return href ? <Link href={href} className={cls} aria-label={ariaLabel}>{children}</Link> : <button type={type} onClick={onClick} disabled={disabled} className={cls} aria-label={ariaLabel}>{children}</button>;
}

/** Segmented switch for 2–5 views of the same data; a glass bubble slides to the chosen view. */
export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, ReactNode][] }) {
  const box = useRef<HTMLDivElement>(null); const bub = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = box.current?.querySelector<HTMLElement>('[aria-selected="true"]'); const b = bub.current; if (!el || !b) return;
    const place = () => slideLens(b, el.offsetLeft, el.offsetWidth); place();
    const ro = new ResizeObserver(place); ro.observe(box.current!); return () => ro.disconnect();
  }, [value, items.length]);
  return (
    <div ref={box} className="relative flex gap-1 overflow-x-auto rounded-2xl bg-slate-900/[0.06] p-1 shadow-[inset_0_1px_2px_rgba(15,23,42,0.08)] [scrollbar-width:none]" role="tablist">
      <span ref={bub} aria-hidden className="tab-bubble pointer-events-none absolute inset-y-1 left-0 origin-left rounded-xl bg-white shadow-[0_1px_3px_rgba(15,23,42,0.12),0_4px_12px_-4px_rgba(15,23,42,0.12)]" />
      {items.map(([k, l]) => <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)}
        className={`relative z-10 h-10 min-w-max flex-1 rounded-xl px-3 text-sm font-semibold transition-colors duration-300 ${value === k ? 'text-slate-900' : 'text-slate-600'}`}>{l}</button>)}
    </div>
  );
}

/** Big number with a label — for the few figures that matter on a screen. */
export function Stat({ label, value, sub, tone }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: Tone }) {
  return (
    <div className="surface p-4">
      <div className="text-sm text-slate-600">{label}</div>
      <div className={`mt-0.5 text-3xl font-bold tabular-nums ${tone === 'red' ? 'text-red-700' : tone === 'amber' ? 'text-amber-700' : tone === 'green' ? 'text-emerald-700' : ''}`}>{value}</div>
      {sub && <div className="text-xs text-slate-600">{sub}</div>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl border-2 border-dashed border-white/80 bg-white/35 p-6 text-center text-slate-600">{children}</div>;
}
