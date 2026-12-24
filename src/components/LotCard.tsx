'use client';
// THE card of a chocolate, packet or separated blocks / seeds (owner 24-12-2026), one per lot, on Laser, Polish, their desks, Incoming and
// the stock zones. Header: type, name by its Pearl Exim code, how long · three numbers · footer: work, who, where it stands, challan no.
// Colour of the left edge = type (amber / indigo / green). Nothing is ever cut with "…": every line wraps. Rules: lib/lotCard.ts.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { PeCode } from '@/components/PeCode';
import { type LotSource, useLots } from '@/components/LotTitle';
import { OUTSIDE_EDGE } from '@/components/laser/Outside';
import type { Stats } from '@/lib/facts';
import { fmtHours } from '@/lib/floor';
import { ageTone, type CardKind, cardKind, lotChips, statCells } from '@/lib/lotCard';

const KIND: Record<CardKind, { word: string; one: string; edge: string; badge: string; chip: string }> = {
  chocolate: { word: 'Chocolate', one: 'Chocolate', edge: 'bg-amber-500', badge: 'bg-amber-700', chip: 'bg-amber-400/15 text-amber-900' },
  packet: { word: 'Packet', one: 'Packet', edge: 'bg-indigo-500', badge: 'bg-indigo-500', chip: 'bg-indigo-500/10 text-indigo-800' },
  blocks: { word: 'Blocks', one: 'Block', edge: 'bg-emerald-500', badge: 'bg-emerald-700', chip: 'bg-emerald-500/10 text-emerald-800' },
  seeds: { word: 'Seeds', one: 'Seed', edge: 'bg-emerald-500', badge: 'bg-emerald-700', chip: 'bg-emerald-500/10 text-emerald-800' },
  batch: { word: 'Batch', one: 'Batch', edge: 'bg-slate-500', badge: 'bg-slate-600', chip: 'bg-slate-500/10 text-slate-700' },
};
const AGE = { calm: 'bg-slate-500/10 text-slate-700', amber: 'bg-amber-400/25 text-amber-900', red: 'bg-red-600 text-white' };
const PILL = 'inline-block max-w-full break-words rounded-full px-2 py-0.5 text-xs font-semibold';
export const CardPill = ({ tone, children }: { tone: 'wait' | 'no' | 'calm'; children: ReactNode }) =>
  <span className={`${PILL} ${tone === 'no' ? 'bg-red-500/10 text-red-700' : tone === 'wait' ? 'bg-amber-400/20 text-amber-900' : 'bg-slate-500/10 text-slate-700'}`}>{children}</span>;

export const LotList = ({ children, label }: { children: ReactNode; label?: string }) => <ul className="grid gap-3" aria-label={label}>{children}</ul>;

export interface LotCardProps {
  /** the pieces in it: gives the name, the type and the breakdown pills … */ lot?: LotSource; /** at polish everything is separated */ polish?: boolean;
  /** … or, for a single thing, its type and name */ kind?: CardKind; title?: ReactNode;
  stats: Stats; /** more pills under the name: box, stage, faced, side */ chips?: (string | null | false | undefined)[];
  /** hours since; `limit` = late after it; `text` instead of the hours */ age?: { h: number | null; limit?: number; text?: string };
  href?: string; onClick?: () => void; /** "Issue →" */ action?: string; lead?: ReactNode;
  work?: string[]; who?: string | null; pills?: ReactNode; /** challan no. or batch no.: small and grey */ refNo?: string | null; outside?: boolean;
  /** buttons under the card, outside its tap target */ foot?: ReactNode; /** a hand-over card: its facts, pieces and buttons */ children?: ReactNode;
}

export default function LotCard({ lot, polish, kind: given, title, stats, chips = [], age, href, onClick, action, lead, work = [], who, pills, refNo, outside, foot, children }: LotCardProps) {
  const [l] = useLots([lot ?? { pieces: [] }]);
  const kind = given ?? cardKind(l, lot?.pieces ?? [], polish); const k = KIND[kind]; const late = ageTone(age?.h ?? null, age?.limit);
  const tags = [...lotChips(l), ...chips.filter((x): x is string => !!x)];
  // spans only: the whole card is one button or link
  const body = <>
    <span className="flex items-center justify-between gap-2">
      <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white ${k.badge}`}>{stats.pcs === 1 ? k.one : k.word}</span>
      <span className="flex min-w-0 items-center gap-2">
        {age && (age.text || age.h != null) && <span className={`${PILL} text-right tabular-nums ${AGE[late]}`}>{age.text ?? fmtHours(age.h)}{late !== 'calm' && ' · late'}</span>}
        {(href || onClick) && <span className="text-lg leading-none text-slate-400" aria-hidden>›</span>}
      </span>
    </span>
    <span className="mt-1.5 flex items-start gap-3">
      {lead}
      <span className="min-w-0 flex-1">
        <span className="block break-words text-[17px] leading-snug text-slate-900">{title ?? (l ? <PeCode no={l.no} hint={l.hint} /> : 'Loose pieces')}</span>
        {tags.length > 0 && <span className="mt-1.5 flex flex-wrap gap-1.5">{tags.map((x) => <span key={x} className={`${PILL} ${k.chip}`}>{x}</span>)}</span>}
      </span>
    </span>
    <span className="mt-3 grid grid-cols-[3fr_4fr_4fr] divide-x divide-slate-200 rounded-xl bg-slate-500/5 py-2">
      {statCells(kind, stats).map((s) => (
        <span key={s.label} className="min-w-0 px-0.5 text-center" data-stat={s.label}>
          <span className="block text-lg font-semibold leading-tight tabular-nums text-slate-900">{s.value}</span>
          <span className="block text-[11px] text-slate-500"><span className="uppercase">{s.label}</span>{s.unit && ` (${s.unit})`}</span>
        </span>))}
    </span>
    {(work.length > 0 || who || pills || refNo || action) && (
      <span className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-slate-700">
        {work.map((w) => <span key={w} className={`${PILL} bg-slate-500/10 text-slate-800`}>{w}</span>)}
        {who && <span className="min-w-0 break-words font-medium">{who}</span>}
        {pills}
        {refNo && <span className="min-w-0 break-words text-xs text-slate-500">{refNo}</span>}
        {action && <span className="ml-auto font-semibold text-sky-700">{action}</span>}
      </span>)}
  </>;
  const cls = 'block w-full py-3 pl-5 pr-4 text-left'; const tap = `${cls} transition-colors duration-75 active:bg-slate-500/10`;
  const Tag = children === undefined ? 'li' : 'div';
  return (
    <Tag data-lot={kind} className={`surface relative overflow-hidden ${outside ? OUTSIDE_EDGE : ''}`}>
      <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${k.edge}`} />
      {href ? <Link href={href} className={tap}>{body}</Link> : onClick ? <button type="button" onClick={onClick} className={tap}>{body}</button> : <div className={cls}>{body}</div>}
      {children && <div className="pb-4 pl-5 pr-4">{children}</div>}
      {foot && <div className="pl-1">{foot}</div>}
    </Tag>);
}
