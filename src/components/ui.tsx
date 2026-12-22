'use client';
// Pearl CVD UI kit (owner 02-12-2026: usability first — how people interact with the data and how it is shown).
// One page header, sections, list rows (key facts only, details on tap), status pills, buttons. Use these everywhere.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { batchName, runLabel } from '@/lib/batchName';
import RevealText from '@/components/RevealText';
export { batchName, nameMatch, runLabel } from '@/lib/batchName';

export type Tone = 'neutral' | 'green' | 'amber' | 'red' | 'blue' | 'violet';
// calm tones (owner 10-12-2026: "not colourful or eye-catching"): a light tint and dark text, no outline
const TONE: Record<Tone, string> = {
  neutral: 'bg-slate-500/10 text-slate-700', green: 'bg-emerald-500/10 text-emerald-800', amber: 'bg-amber-400/15 text-amber-900',
  red: 'bg-red-500/10 text-red-800', blue: 'bg-sky-500/10 text-sky-800', violet: 'bg-violet-500/10 text-violet-800' };
const DOT: Record<Tone, string> = { neutral: 'bg-slate-400', green: 'bg-emerald-500', amber: 'bg-amber-500', red: 'bg-red-500', blue: 'bg-sky-500', violet: 'bg-violet-500' };

/** Page: back arrow (optional), title + one line under it, at most one action on the right. */
/** `meta` (owner 16-12-2026, photo-first): the header becomes a title card with the status pill and key sizes under the title;
 *  the page's photo strip goes right under it. */
export function Page({ title, sub, back, action, children, wide = false, meta }:
  { title: ReactNode; sub?: ReactNode; back?: string | true; action?: ReactNode; children: ReactNode; wide?: boolean; meta?: ReactNode }) {
  const router = useRouter();
  return (
    <main className={`mx-auto w-full ${wide ? 'max-w-5xl' : 'max-w-2xl'} px-4 pb-6 pt-4 lg:pb-10`}>
      <div className="mb-4 flex items-center gap-3 print:hidden">{/* owner 19-12-2026: the title bar and ← are not printed */}
        {back && (typeof back === 'string'
          ? <Link href={back} aria-label="Back" className="btn-glass press -ml-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl text-slate-700">←</Link>
          : <button onClick={() => router.back()} aria-label="Back" className="btn-glass press -ml-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl text-slate-700">←</button>)}
        {meta ? <div className="surface min-w-0 flex-1 px-3.5 py-2.5" data-hero>
            <h1 className="truncate text-xl font-semibold tracking-tight text-slate-900">{title}</h1>{sub && <p className="truncate text-sm text-slate-600">{sub}</p>}{meta}</div>
          : <div className="min-w-0 flex-1"><h1 className="truncate text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>{sub && <p className="truncate text-sm text-slate-600">{sub}</p>}</div>}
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
      {(title || action) && <div className="mb-2 flex items-baseline justify-between gap-2 px-1"><h2 className="text-[15px] font-semibold text-slate-700">{title}</h2>{action}</div>}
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
export function Row({ href, onClick, lead, title, sub, right, tone, chevron = true, ariaLabel, wrap, reveal, edge, foot }:
  { href?: string; onClick?: () => void; lead?: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode; tone?: Tone; chevron?: boolean; ariaLabel?: string; wrap?: boolean; /** a cut title / line shows in full on hover or tap (owner 19-12-2026) */ reveal?: boolean; /** extra classes on the row, e.g. the outside-job left edge */ edge?: string; /** buttons under the row, outside its tap target */ foot?: ReactNode }) {
  const body = (
    <>
      {tone && <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT[tone]}`} aria-hidden />}
      {lead}
      <span className="min-w-0 flex-1"><span className={`block font-medium text-slate-900 ${wrap ? '' : 'truncate'}`}>{title}</span>{sub && (reveal && !wrap ? <RevealText className="text-sm text-slate-600">{sub}</RevealText> : <span className={`block text-sm text-slate-600 ${wrap ? '' : 'truncate'}`}>{sub}</span>)}</span>
      {right && <span className="shrink-0 text-right text-sm text-slate-600">{right}</span>}
      {(href || onClick) && chevron && <span className="shrink-0 text-lg leading-none text-slate-300" aria-hidden>›</span>}
    </>);
  const cls = 'flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-75 active:bg-slate-500/10';   // visible tap feedback
  return <li className={edge}>{href ? <Link href={href} className={cls} aria-label={ariaLabel}>{body}</Link> : onClick ? <button onClick={onClick} className={cls} aria-label={ariaLabel}>{body}</button> : <div className={cls}>{body}</div>}{foot}</li>;
}

export function Pill({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${TONE[tone]}`}>{children}</span>;
}

/** Seed badge on every chocolate and block (owner 19-12-2026, PR #3): the seed is still under it, or it was removed. Unknown → nothing. */
export function SeedBadge({ attached }: { attached: boolean | null | undefined }) {
  if (attached == null) return null;
  return <Pill tone={attached ? 'amber' : 'green'}>{attached ? 'Seed attached' : 'Seed removed'}</Pill>;
}

/** The batch name "PE09 · May 01 ’26": the name the company knows a batch, chocolate, block or seed by (owner 10-12-2026).
 *  A quiet tag (light indigo tint, dark text) so it is easy to find without shouting. size: sm in a line, md beside text, lg as a title.
 *  Without a machine (a machine's own card) only the run shows. */
/** Loading ring (owner 13-12-2026: "loading circles when something buffers, aesthetic, tells the user the app is loading").
 *  A soft track with a turning blue arc; palette colours, so it reads in light and dark. Reduced motion: it pulses instead.
 *  `inline` sits in a line of text (small lists); otherwise it is centred in the screen area with the message under it. */
export function Spinner({ size = 32, className = '', current = false }: { size?: number; className?: string; current?: boolean }) {
  return <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden className={`shrink-0 animate-spin ${current ? '' : 'text-sky-600'} [animation-duration:0.9s] motion-reduce:animate-pulse ${className}`}>
    <circle cx="24" cy="24" r="19" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="5" />
    <circle cx="24" cy="24" r="19" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeDasharray="38 200" />
  </svg>;
}
/** Button label while it saves: the small ring in the button's own colour, then the text (owner 13-12-2026). */
export function Busy({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center justify-center gap-2"><Spinner size={18} current />{children}</span>;
}
export function Loading({ text = 'Loading…', hint, inline = false }: { text?: string; hint?: string; inline?: boolean }) {
  if (inline) return <p role="status" aria-live="polite" className="flex items-center gap-2 py-1 text-sm text-slate-500"><Spinner size={18} />{text}</p>;
  return <div role="status" aria-live="polite" className="flex min-h-48 flex-col items-center justify-center gap-3 p-6 text-center">
    <Spinner size={40} />
    <p className="text-sm font-medium text-slate-600">{text}</p>
    {hint && <p className="-mt-2 text-xs text-slate-500">{hint}</p>}
  </div>;
}
/** Title for a job or list item: its batches by machine + run name (owner 12-12-2026: no one works with LJ/B/C numbers),
 *  one or more joined by +. Without any name it shows the fallback. */
export function BatchNames({ names, fallback }: { names: { machine?: string | null; run?: string | null }[]; fallback: ReactNode }) {
  const uniq = [...new Map(names.filter((n) => n.machine || n.run).map((n) => [`${n.machine}|${n.run}`, n])).values()];
  if (!uniq.length) return <>{fallback}</>;
  return <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">{uniq.map((n, k) => (
    <span key={k} className="min-w-0">{k > 0 && <span aria-hidden className="mr-2 text-slate-400">+</span>}<BatchName machine={n.machine} run={n.run} asTitle /></span>))}</span>;
}
export function BatchName({ machine, run, big, size, asTitle }: { machine?: string | null; run?: string | null; big?: boolean; size?: 'sm' | 'md' | 'lg' | 'tile'; asTitle?: boolean }) {
  const l = runLabel(run, machine); if (!machine && !l) return null;
  // as a title (owner 10-12-2026: "machine number and run name are the title of a batch or chocolate everywhere"): plain text in the
  // title's own size, the batch or chocolate number goes on the line under it
  if (asTitle) return (
    <span aria-label={`Batch ${batchName(machine, run)}`} title={run ?? undefined} className="min-w-0 truncate font-semibold text-slate-900">
      {machine}{machine && l && <span aria-hidden className="mx-1.5 font-normal text-slate-500">·</span>}{l && <>{l.from && <span className="mr-1">{l.from}</span>}{l.name}{l.year && <span className="ml-0.5 text-[0.8em] font-medium text-slate-500">’{l.year}</span>}</>}
    </span>);
  const z = size ?? (big ? 'lg' : 'sm');
  // tile (owner 21-12-2026): the 3-column machine cards on a 390 px phone; a run from another machine ("PE10 Nov 01") drops its year there so
  // the month and number never clip (the full run stays in the title / aria-label)
  const cls = z === 'lg' ? 'gap-1.5 rounded-lg px-2.5 py-1 text-base' : z === 'md' ? 'gap-1.5 rounded-lg px-2 py-0.5 text-sm'
    : z === 'tile' ? 'gap-1 rounded-md px-1 py-0.5 text-[11px] tracking-tight sm:px-2 sm:text-sm sm:tracking-normal' : 'gap-1 rounded-md px-1.5 py-0.5 text-xs';
  const year = l?.year && !(z === 'tile' && l.from) ? l.year : null;
  return (
    <span aria-label={`Batch ${batchName(machine, run)}`} title={run ?? undefined}
      className={`inline-flex min-w-0 max-w-full shrink-0 items-baseline whitespace-nowrap bg-indigo-500/10 align-middle leading-tight text-indigo-950 ${cls}`}>
      {machine && <span className="font-semibold">{machine}</span>}
      {machine && l && <span aria-hidden className="text-indigo-600">·</span>}
      {l && <span className="min-w-0 truncate font-medium">{l.from && <span className={`${z === 'tile' ? 'mr-0.5 text-[0.9em]' : 'mr-1'} font-semibold`}>{l.from}</span>}{l.name}{year && <span className="ml-0.5 text-[0.85em] text-indigo-700">’{year}</span>}</span>}
    </span>);
}

type BtnProps = { children: ReactNode; onClick?: () => void; href?: string; kind?: 'primary' | 'secondary' | 'danger' | 'ghost'; disabled?: boolean; full?: boolean; big?: boolean; ariaLabel?: string; type?: 'button' | 'submit' };
export function Button({ children, onClick, href, kind = 'primary', disabled, full, big, ariaLabel, type = 'button' }: BtnProps) {
  const k = { primary: 'btn-liquid text-white', secondary: 'btn-glass text-slate-900',
    danger: 'btn-danger-liquid text-white', ghost: 'text-slate-600 hover:bg-white/60' }[kind];
  const cls = `press inline-flex items-center justify-center gap-2 rounded-2xl px-5 font-medium disabled:opacity-40 disabled:active:scale-100 ${big ? 'h-14 text-lg' : 'h-12'} ${full ? 'w-full' : ''} ${k}`;
  return href ? <Link href={href} className={cls} aria-label={ariaLabel}>{children}</Link> : <button type={type} onClick={onClick} disabled={disabled} className={cls} aria-label={ariaLabel}>{children}</button>;
}

/** Segmented switch for 2–5 views of the same data; a glass bubble slides to the chosen view. */
export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, ReactNode][] }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current?.querySelector<HTMLElement>('[aria-selected="true"]'); const bx = box.current; if (!el || !bx) return;
    // a tab chosen earlier (kept for Back) may sit off the right of the scrolling row: keep it fully in view
    const l = el.offsetLeft, r = l + el.offsetWidth;
    if (l < bx.scrollLeft) bx.scrollLeft = l - 8; else if (r > bx.scrollLeft + bx.clientWidth) bx.scrollLeft = r - bx.clientWidth + 8;
  }, [value, items.length]);
  // the white pill is the chosen tab's own background (plan 16-12-2026: a separate sliding pill lagged and sat beside the tab on
  // Desk and Admin when the tab sizes changed), so it is always exactly under the chosen tab
  return (
    <div ref={box} className="relative flex gap-1 overflow-x-auto rounded-2xl bg-slate-900/[0.06] p-1 shadow-[inset_0_1px_2px_rgba(15,23,42,0.08)] [scrollbar-width:none]" role="tablist">
      {items.map(([k, l]) => <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)}
        className={`relative z-10 h-10 min-w-max flex-1 rounded-xl px-3 text-sm font-medium transition-[color,background-color,box-shadow] duration-200 ${value === k
          ? 'tab-bubble bg-white text-slate-900 shadow-[0_1px_3px_rgba(15,23,42,0.12),0_4px_12px_-4px_rgba(15,23,42,0.12)]' : 'text-slate-600'}`}>{l}</button>)}
    </div>
  );
}

/** Big number with a label — for the few figures that matter on a screen. */
export function Stat({ label, value, sub, tone }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: Tone }) {
  return (
    <div className="surface p-4">
      <div className="text-sm text-slate-600">{label}</div>
      <div className={`mt-0.5 text-2xl font-semibold tabular-nums ${tone === 'red' ? 'text-red-700' : tone === 'amber' ? 'text-amber-700' : tone === 'green' ? 'text-emerald-700' : ''}`}>{value}</div>
      {sub && <div className="text-xs text-slate-600">{sub}</div>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl border-2 border-dashed border-white/80 bg-white/35 p-6 text-center text-slate-600">{children}</div>;
}
