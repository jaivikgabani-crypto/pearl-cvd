'use client';
// The heading of every laser job, polish job and hand-over card (owner 23-12-2026): what is physically in it, by its Pearl Exim code.
// PJ/#### / LJ/#### is the challan reference: it goes in the small line under it, never here. Rules: lotOf() in lib/lot.ts.
import { PeCode } from '@/components/PeCode';
import type { Handover } from '@/lib/handover';
import type { LaserInput, LaserJob } from '@/lib/laser';
import { type Lot, type LotBatch, lotOf, type LotPiece } from '@/lib/lot';
import { peShown, usePeNames } from '@/lib/peNames';
import type { PolishJob } from '@/lib/polish';

export interface LotSource { pieces: LotPiece[]; batch?: LotBatch | null }
/** a laser job: what is still at the laser, or everything once it is all back */
export const laserLot = (j: Pick<LaserJob, 'inputs'>, only?: LaserInput[]): LotSource => { const left = only ?? j.inputs.filter((i) => i.status === 'pending');
  return { pieces: (left.length ? left : j.inputs).map((i) => ({ type: i.piece_type, no: i.piece_no, machine: i.machine, run: i.run, size: i.length })) }; };
export const polishLot = (j: PolishJob, at?: { machine?: string | null; run?: string | null }): LotSource => ({ pieces: j.pieces.map((p) => ({ type: p.type, no: p.no })),
  batch: j.batch_no ? { no: j.batch_no, machine: at?.machine ?? j.names?.[0]?.machine, run: at?.run ?? j.names?.[0]?.run, cycle: j.after_cycle } : null });
export const handLot = (h: Pick<Handover, 'pieces'>): LotSource => ({ pieces: (h.pieces ?? []).map((p) => ({ type: p.type, no: p.no, machine: p.machine, run: p.run, size: p.length })) });

const infoOf = (no: string) => peShown(no).info;
/** the lots of a list, by the same rules; the screen redraws when the server's names are in */
export function useLots(list: LotSource[]): (Lot | null)[] {
  usePeNames(list.flatMap((s) => [...s.pieces.map((p) => p.no), s.batch?.no]));
  const lots = list.map((s) => lotOf(s.pieces, infoOf, s.batch)); usePeNames(lots.map((l) => l?.no));
  return lots;
}
/** as plain text (PIN title, alert, another job's note): "PK · PE04-DEC01 · C2 · 34 blocks" */
export function useLotTexts(list: LotSource[], fallback = 'Loose pieces'): string[] {
  return useLots(list).map((l) => (l ? [peShown(l.no, l.hint).code, l.more].filter(Boolean).join(' ') + (l.holds ? ` · ${l.holds}` : '') : fallback));
}
export default function LotTitle({ lot, fallback = 'Loose pieces' }: { lot: LotSource; fallback?: string }) {
  const [l] = useLots([lot]); if (!l) return <>{fallback}</>;
  return (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 whitespace-normal">
      <PeCode no={l.no} hint={l.hint} />
      {l.more && <span className="font-semibold text-slate-900">{l.more}</span>}
      {l.holds && <span className="text-xs font-normal text-slate-500">{l.holds}</span>}
    </span>);
}
