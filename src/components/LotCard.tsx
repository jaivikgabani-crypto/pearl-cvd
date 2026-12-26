'use client';
// THE card of a chocolate, packet or separated blocks / seeds (owner 24-12-2026), one per lot, on Laser, Polish, their desks, Incoming and
// the stock zones. Header: type, name by its Pearl Exim code, how long · three numbers · footer: work, who, where it stands, challan no.
// Colour of the left edge = type (amber / purple / green / teal). Nothing is ever cut with "…": every line wraps. Rules: lib/lotCard.ts.
// Owner 25-12-2026: type badge beside the name, less empty space, two in a row on a computer (`cols`), and a lot that only waits looks lighter (`waiting`).
import Link from 'next/link';
import type { ReactNode } from 'react';
import { PeCode } from '@/components/PeCode';
import { type LotSource, useLots } from '@/components/LotTitle';
import { OUTSIDE_EDGE } from '@/components/laser/Outside';
import type { Stats } from '@/lib/facts';
import { fmtHours } from '@/lib/floor';
import { ageTone, type CardKind, cardKind, lotChips, pieceKind, statCells } from '@/lib/lotCard';

const KIND: Record<CardKind, { word: string; one: string; edge: string; badge: string; chip: string }> = {
  chocolate: { word: 'Chocolate', one: 'Chocolate', edge: 'bg-amber-500', badge: 'bg-amber-700', chip: 'bg-amber-400/15 text-amber-900' },
  packet: { word: 'Packet', one: 'Packet', edge: 'bg-violet-500', badge: 'bg-violet-600', chip: 'bg-violet-500/10 text-violet-900' },
  blocks: { word: 'Blocks', one: 'Block', edge: 'bg-emerald-500', badge: 'bg-emerald-700', chip: 'bg-emerald-500/10 text-emerald-800' },
  seeds: { word: 'Seeds', one: 'Seed', edge: 'bg-teal-500', badge: 'bg-teal-700', chip: 'bg-teal-500/10 text-teal-800' },
  mixed: { word: 'Blocks + Seeds', one: 'Blocks + Seeds', edge: 'bg-emerald-500', badge: 'bg-emerald-700', chip: 'bg-emerald-500/10 text-emerald-800' },
  batch: { word: 'Batch', one: 'Batch', edge: 'bg-slate-500', badge: 'bg-slate-600', chip: 'bg-slate-500/10 text-slate-700' },
};
const AGE = { calm: 'bg-slate-500/10 text-slate-700', amber: 'bg-amber-400/25 text-amber-900', red: 'bg-red-600 text-white' };
const PILL = 'inline-block max-w-full break-words rounded-full px-2 py-0.5 text-xs font-semibold';
export const CardPill = ({ tone, children }: { tone: 'wait' | 'no' | 'ok' | 'calm'; children: ReactNode }) =>
  <span className={`${PILL} ${tone === 'no' ? 'bg-red-500/10 text-red-700' : tone === 'wait' ? 'bg-amber-400/20 text-amber-900' : tone === 'ok' ? 'bg-emerald-500/15 text-emerald-800' : 'bg-slate-500/10 text-slate-700'}`}>{children}</span>;

export const LotList = ({ children, label, cols }: { children: ReactNode; label?: string; /** two in a row on a computer */ cols?: boolean }) =>
  <ul className={`grid gap-3 ${cols ? 'lg:grid-cols-2' : ''}`} aria-label={label}>{children}</ul>;
/** The heading of a list of lots on Laser and Polish (owner 25-12-2026): what is worked on now is a strong blue bar, what only waits to be issued a grey dashed one */
export const LotBanner = ({ on, title, count, note }: { on: 'work' | 'wait'; title: ReactNode; count: number; note?: ReactNode }) => (
  <div data-banner={on} className={`mb-3 rounded-2xl border px-4 py-2.5 ${on === 'work' ? 'border-sky-500/50 bg-sky-500/15' : 'border-dashed border-slate-400 bg-slate-500/10'}`}>
    <div className="flex items-center gap-2.5">
      <span aria-hidden className={`h-3 w-3 shrink-0 rounded-full ${on === 'work' ? 'bg-sky-600' : 'border-2 border-slate-500'}`} />
      <h2 className={`min-w-0 flex-1 text-base font-semibold ${on === 'work' ? 'text-sky-900' : 'text-slate-800'}`}>{title} ({count})</h2>
      <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${on === 'work' ? 'bg-sky-700 text-white' : 'bg-slate-500/15 text-slate-700'}`}>{on === 'work' ? 'Working now' : 'Waiting'}</span>
    </div>
    {note && <p className={`mt-0.5 pl-[22px] text-sm ${on === 'work' ? 'text-sky-900' : 'text-slate-600'}`}>{note}</p>}
  </div>);

export interface LotCardProps {
  /** the pieces in it: gives the name, the type and the breakdown pills … */ lot?: LotSource;
  /** … or, for a single thing, its type and name */ kind?: CardKind; title?: ReactNode;
  stats: Stats; /** the figures in the order and words of this kind: a box lists chocolates and packets together */ statsAs?: CardKind; /** more pills under the name: box, stage, faced, side */ chips?: (string | null | false | undefined)[];
  /** hours since; `limit` = late after it; `text` instead of the hours */ age?: { h: number | null; limit?: number; text?: string };
  href?: string; onClick?: () => void; /** "Issue →" */ action?: string; lead?: ReactNode;
  work?: string[]; who?: string | null; pills?: ReactNode; /** challan no. or batch no.: small and grey */ refNo?: string | null; outside?: boolean; /** not issued yet: dashed frame, hollow badge */ waiting?: boolean;
  /** at polish: lead with what is polished (blocks / seeds), the packet no. in a purple pill beside it */ byPiece?: boolean;
  /** what must be done, on a row of its own: the laser processes, the target of Seed Remove, the remark (owner 26-12-2026) */ task?: { work: string[]; sr?: string | null; note?: string | null };
  /** a card that opens under itself */ open?: boolean;
  /** buttons under the card, outside its tap target */ foot?: ReactNode; /** a hand-over card: its facts, pieces and buttons */ children?: ReactNode;
}

export default function LotCard({ lot, kind: given, title, stats, statsAs, chips = [], age, href, onClick, action, lead, work = [], who, pills, refNo, outside, waiting, byPiece, task, open, foot, children }: LotCardProps) {
  const [l] = useLots([lot ?? { pieces: [] }]);
  const kind = given ?? (byPiece ? pieceKind((lot?.pieces ?? []).map((p) => p.type)) : cardKind(l, lot?.pieces ?? [])); const k = KIND[kind]; const late = ageTone(age?.h ?? null, age?.limit);
  const tags = [...lotChips(l, kind), ...chips.filter((x): x is string => !!x)];
  const since = (at = '') => (age && (age.text || age.h != null) ? <span className={`${PILL} ml-auto text-right tabular-nums ${AGE[late]} ${at}`}>{age.text ?? fmtHours(age.h)}{late !== 'calm' && ' · late'}</span> : null);
  // without pills under the name a phone has no room beside it: the age goes to the end of the last line instead of a line of its own
  const last = work.length > 0 || !!who || !!pills || !!refNo || !!action; const low = last && !tags.length;
  // spans only: the whole card is one button or link
  const body = <>
    <span className="flex items-start gap-3">
      {lead}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${waiting ? `ring-1 ring-inset ring-current ${k.chip}` : `text-white ${k.badge}`}`}>{stats.pcs === 1 ? k.one : k.word}</span>
          {byPiece && [...(l?.packets ?? []), ...(l?.from ?? []).map((n) => `from ${n}`)].map((n) => <span key={n} data-packet className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${waiting ? 'bg-violet-500/10 text-violet-900 ring-1 ring-inset ring-current' : 'bg-violet-600 text-white'}`}>{n}</span>)}
          <span className="min-w-0 break-words text-[17px] leading-snug text-slate-900">{title ?? (l ? <PeCode no={l.no} hint={l.hint} serial={!(byPiece && l.packets.includes(l.no))} /> : 'Loose pieces')}</span>
          {!tags.length && since(low ? 'max-lg:hidden' : '')}
        </span>
        {tags.length > 0 && <span className="mt-1 flex flex-wrap items-center gap-1.5">{tags.map((x) => <span key={x} className={`${PILL} ${k.chip}`}>{x}</span>)}{since()}</span>}
      </span>
      {(href || onClick) && <span className={`text-lg leading-none text-slate-400 ${open ? 'rotate-90' : ''}`} aria-hidden>›</span>}
    </span>
    <span className="mt-2 grid grid-cols-[3fr_4fr_4fr] divide-x divide-slate-200 rounded-xl bg-slate-500/5 py-1">
      {statCells(statsAs ?? kind, stats).map((s) => (
        <span key={s.label} className="min-w-0 px-0.5 text-center" data-stat={s.label}>
          <span className="block text-lg font-semibold leading-tight tabular-nums text-slate-900">{s.value}</span>
          <span className="block text-[11px] text-slate-500"><span className="uppercase">{s.label}</span>{s.unit && ` (${s.unit})`}</span>
        </span>))}
    </span>
    {task && (
      <span className="mt-2 block rounded-xl bg-sky-500/10 px-3 py-2" data-task>
        <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1"><span className="min-w-0 break-words text-[15px] font-semibold text-sky-900">{task.work.join(' + ')}</span>
          {task.sr && <span className="shrink-0 rounded-full bg-violet-600 px-2.5 py-0.5 text-sm font-bold tabular-nums text-white">{task.sr}</span>}</span>
        {task.note && <span className="mt-0.5 block break-words text-[13px] text-slate-600">Remarks: {task.note}</span>}
      </span>)}
    {last && (
      <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-700">
        {work.map((w) => <span key={w} className={`${PILL} bg-slate-500/10 text-slate-800`}>{w}</span>)}
        {who && <span className="min-w-0 break-words font-medium">{who}</span>}
        {pills}
        {refNo && <span className="min-w-0 break-words text-xs text-slate-500">{refNo}</span>}
        {low && since('lg:hidden')}
        {action && <span className="ml-auto font-semibold text-sky-700">{action}</span>}
      </span>)}
  </>;
  const cls = 'block w-full py-2.5 pl-5 pr-4 text-left'; const tap = `${cls} transition-colors duration-75 active:bg-slate-500/10`;
  const Tag = children === undefined ? 'li' : 'div';
  return (
    <Tag data-lot={kind} data-waiting={waiting || undefined} className={`${open ? 'lg:col-span-full ' : ''}surface relative overflow-hidden ${outside ? OUTSIDE_EDGE : ''} ${waiting ? 'outline-1 -outline-offset-1 outline-dashed outline-slate-400' : ''}`}>
      <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${k.edge} ${waiting ? 'opacity-50' : ''}`} />
      {href ? <Link href={href} className={tap}>{body}</Link> : onClick ? <button type="button" onClick={onClick} aria-expanded={open} className={tap}>{body}</button> : <div className={cls}>{body}</div>}
      {children && <div className="pb-4 pl-5 pr-4">{children}</div>}
      {foot && <div className="pl-1">{foot}</div>}
    </Tag>);
}
