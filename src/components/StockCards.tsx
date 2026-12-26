'use client';
// Lots in the lab that wait for the laser or polish, as cards (owner 24-12-2026), always with the waiting look: a chocolate of the laser board, a batch between two cycles.
import LotCard, { CardPill } from '@/components/LotCard';
import { PeCode } from '@/components/PeCode';
import { NOT_IN_BOX } from '@/lib/boxWaiting';
import { batchHint, hoursSince, lastCycleNo } from '@/lib/floor';
import type { PolishBatch } from '@/lib/polish';
import type { ChocRow } from '@/lib/laser';
import { facedBatch, looseKind } from '@/lib/lotCard';
import { batchStats, chocStats } from '@/lib/lotFacts';
import { boxPlace } from '@/lib/route';

const ended = (iso: string | null | undefined, now: number) => { const h = iso ? hoursSince(iso, now) : null; if (h == null) return undefined;
  return { h, text: `Ended ${h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} days`} ago` }; };
type Go = { href?: string; onClick?: () => void };

export function ChocCard({ c, pcs, now, href, onClick, notIn }: { c: ChocRow; pcs: (id: string) => number | null; now: number; /** no Admin has confirmed it in its box (0177); it can be issued all the same */ notIn?: boolean } & Go) {
  return <LotCard waiting kind="chocolate" title={<PeCode no={c[1]} hint={{ machine: c[11], run: c[14] }} />} stats={chocStats(c, pcs)} age={ended(c[10], now)}
    chips={[c[12] && boxPlace(c[12]), c[7] && 'Final']} refNo={c[8]} href={href} onClick={onClick} action={href || onClick ? 'Issue →' : undefined}
    pills={notIn && <CardPill tone="wait">{NOT_IN_BOX}</CardPill>} />;
}
/** `whole`: still one chocolate, not separated yet: it has the chocolate's name */
export function BatchCard({ b, now, href, onClick, action, whole, note }: { b: PolishBatch; now: number; action?: string; whole?: boolean; note?: string } & Go) {
  const ch = whole ? b.last_cycle?.chocolate?.chocolate_no : null; const hint = batchHint(b);
  return <LotCard waiting kind={whole ? 'chocolate' : looseKind(b.cells.map((c) => c.piece_type))} title={ch ? <PeCode no={ch} hint={{ ...hint, kind: undefined }} /> : <PeCode no={b.batch_no ?? 'Batch'} hint={hint} now />} stats={{ ...batchStats(b), about: !!b.rest }}
    age={ended(b.last_cycle?.end_at, now)} chips={[b.rest && `${b.cells.length} of ${b.rest.of} left to polish`, `After cycle ${lastCycleNo(b)}`, !whole && facedBatch(b) && 'Faced']} refNo={note} href={href} onClick={onClick} action={action} />;
}
