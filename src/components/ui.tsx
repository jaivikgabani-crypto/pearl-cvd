'use client';
// Pearl CVD UI kit (owner 02-12-2026: usability first — how people interact with the data and how it is shown).
// One page header, sections, list rows (key facts only, details on tap), status pills, buttons. Use these everywhere.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';

export type Tone = 'neutral' | 'green' | 'amber' | 'red' | 'blue' | 'violet';
const TONE: Record<Tone, string> = {
  neutral: 'bg-slate-100 text-slate-700', green: 'bg-emerald-100 text-emerald-800', amber: 'bg-amber-100 text-amber-900',
  red: 'bg-red-100 text-red-800', blue: 'bg-sky-100 text-sky-800', violet: 'bg-violet-100 text-violet-800' };
const DOT: Record<Tone, string> = { neutral: 'bg-slate-400', green: 'bg-emerald-500', amber: 'bg-amber-500', red: 'bg-red-500', blue: 'bg-sky-500', violet: 'bg-violet-500' };

/** Page: back arrow (optional), title + one line under it, at most one action on the right. */
export function Page({ title, sub, back, action, children, wide = false }:
  { title: ReactNode; sub?: ReactNode; back?: string | true; action?: ReactNode; children: ReactNode; wide?: boolean }) {
  const router = useRouter();
  return (
    <main className={`mx-auto w-full ${wide ? 'max-w-5xl' : 'max-w-2xl'} px-4 pb-6 pt-4 lg:pb-10`}>
      <div className="mb-4 flex items-center gap-3">
        {back && (typeof back === 'string'
          ? <Link href={back} aria-label="Back" className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl text-slate-600 hover:bg-slate-100">←</Link>
          : <button onClick={() => router.back()} aria-label="Back" className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl text-slate-600 hover:bg-slate-100">←</button>)}
        <div className="min-w-0 flex-1"><h1 className="truncate text-2xl font-bold tracking-tight">{title}</h1>{sub && <p className="truncate text-sm text-slate-500">{sub}</p>}</div>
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
      {(title || action) && <div className="mb-2 flex items-baseline justify-between gap-2 px-1"><h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{title}</h2>{action}</div>}
      {children}
    </section>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5 ${className}`}>{children}</div>;
}

/** A list of rows in one white card. */
export function List({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/5">{children}</ul>;
}

/** One row: a left mark, title + one line, a right value; the whole row is the tap target. */
export function Row({ href, onClick, lead, title, sub, right, tone, chevron = true, ariaLabel }:
  { href?: string; onClick?: () => void; lead?: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode; tone?: Tone; chevron?: boolean; ariaLabel?: string }) {
  const body = (
    <>
      {tone && <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT[tone]}`} aria-hidden />}
      {lead}
      <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{title}</span>{sub && <span className="block truncate text-sm text-slate-500">{sub}</span>}</span>
      {right && <span className="shrink-0 text-right text-sm text-slate-600">{right}</span>}
      {(href || onClick) && chevron && <span className="shrink-0 text-slate-300" aria-hidden>›</span>}
    </>);
  const cls = 'flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left active:bg-slate-50';
  return <li>{href ? <Link href={href} className={cls} aria-label={ariaLabel}>{body}</Link> : onClick ? <button onClick={onClick} className={cls} aria-label={ariaLabel}>{body}</button> : <div className={cls}>{body}</div>}</li>;
}

export function Pill({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONE[tone]}`}>{children}</span>;
}

type BtnProps = { children: ReactNode; onClick?: () => void; href?: string; kind?: 'primary' | 'secondary' | 'danger' | 'ghost'; disabled?: boolean; full?: boolean; big?: boolean; ariaLabel?: string; type?: 'button' | 'submit' };
export function Button({ children, onClick, href, kind = 'primary', disabled, full, big, ariaLabel, type = 'button' }: BtnProps) {
  const k = { primary: 'bg-slate-900 text-white hover:bg-slate-800', secondary: 'bg-white text-slate-900 ring-1 ring-slate-300 hover:bg-slate-50',
    danger: 'bg-red-600 text-white hover:bg-red-700', ghost: 'text-slate-600 hover:bg-slate-100' }[kind];
  const cls = `inline-flex items-center justify-center gap-2 rounded-xl px-5 font-semibold disabled:opacity-40 ${big ? 'h-14 text-lg' : 'h-12'} ${full ? 'w-full' : ''} ${k}`;
  return href ? <Link href={href} className={cls} aria-label={ariaLabel}>{children}</Link> : <button type={type} onClick={onClick} disabled={disabled} className={cls} aria-label={ariaLabel}>{children}</button>;
}

/** Segmented switch for 2–5 views of the same data. */
export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, ReactNode][] }) {
  return (
    <div className="flex gap-1 overflow-x-auto rounded-xl bg-slate-200/70 p-1" role="tablist">
      {items.map(([k, l]) => <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)}
        className={`h-10 min-w-max flex-1 rounded-lg px-3 text-sm font-semibold ${value === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}>{l}</button>)}
    </div>
  );
}

/** Big number with a label — for the few figures that matter on a screen. */
export function Stat({ label, value, sub, tone }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: Tone }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5">
      <div className="text-sm text-slate-500">{label}</div>
      <div className={`mt-0.5 text-3xl font-bold tabular-nums ${tone === 'red' ? 'text-red-700' : tone === 'amber' ? 'text-amber-700' : tone === 'green' ? 'text-emerald-700' : ''}`}>{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl border-2 border-dashed border-slate-200 p-6 text-center text-slate-500">{children}</div>;
}
