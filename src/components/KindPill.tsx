// The only colours of the stock (owner 27-12-2026): chocolate, blocks, seeds, packets. A soft tint, a hairline and dark ink, the same on every screen
// and in both themes. The vault boxes have their own, by role (lib/boxRole ROLE_COLOR, components/boxes/BoxMark).
import type { ReactNode } from 'react';

export type StockKind = 'chocolate' | 'block' | 'seed' | 'packet';
export const TINT: Record<StockKind, string> = {
  chocolate: 'bg-amber-500/10 text-amber-900 ring-1 ring-inset ring-amber-700/25', block: 'bg-emerald-500/10 text-emerald-900 ring-1 ring-inset ring-emerald-700/25',
  seed: 'bg-sky-500/10 text-sky-900 ring-1 ring-inset ring-sky-700/25', packet: 'bg-violet-500/10 text-violet-900 ring-1 ring-inset ring-violet-700/25',
};
export const KIND_WORD: Record<StockKind, string> = { chocolate: 'Chocolate', block: 'Block', seed: 'Seed', packet: 'Packet' };
export const kindOf = (t: string | null | undefined): StockKind => (t === 'seed' || t === 'chocolate' || t === 'packet' ? t : 'block');
/** the type of a piece; children = other words ("3 blocks") */
export const KindPill = ({ kind, children, className = '' }: { kind: StockKind; children?: ReactNode; className?: string }) =>
  <span data-kind={kind} className={`inline-block shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${TINT[kind]} ${className}`}>{children ?? KIND_WORD[kind]}</span>;
/** the packet number, the same on every screen */
export const PktPill = ({ no }: { no: string }) => <span data-packet className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${TINT.packet}`}>{no}</span>;
