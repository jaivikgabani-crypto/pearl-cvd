'use client';
// Everything in a storage box as cards by machine number, chocolates and packets in one list (owner 25-12-2026). Rules: lib/boxView.ts.
import { useState } from 'react';
import LotCard, { CardPill, LotList } from '@/components/LotCard';
import { PeCode } from '@/components/PeCode';
import { Empty, Tabs } from '@/components/ui';
import { type BoxLot, inLotFilter, type Item, type LotFilter, lotMatch, tagOf } from '@/lib/boxView';
import { NOT_IN_BOX } from '@/lib/boxWaiting';
import { ctText, weigh } from '@/lib/facts';
import { useKept } from '@/lib/keep';
import { usePeNames } from '@/lib/peNames';

const CARD = { CH: 'chocolate', PK: 'packet', B: 'blocks', SR: 'seeds' } as const;
/** "Search inside this box / packet", right above the list; `shown` says how much is left of it */
export function SearchIn({ what, value, onChange, shown }: { what: 'box' | 'packet'; value: string; onChange: (v: string) => void; shown: string }) {
  return <div>
    <input type="search" className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" value={value} onChange={(e) => onChange(e.target.value)} aria-label={`Search inside this ${what}`}
      placeholder={what === 'box' ? 'Search inside: code, PKT-21, PE04 MAY01, 4.6 mm …' : 'Search inside: code, B22408, 1.25 ct, 4.6 mm …'} />
    {value.trim() && <p role="status" className="mt-1 px-1 text-sm text-slate-600">{shown}</p>}
  </div>;
}

/** `pills`: All | CH | PK. `onTake`: only for who may change boxes. `notIn`: lots no Admin has confirmed in the box yet (0177) */
export default function BoxContents({ boxId, lots, pills, onTake, notIn }: { boxId: string; lots: BoxLot[]; pills: boolean; onTake?: (i: Item) => void; notIn?: Set<string> }) {
  const [q, setQ] = useKept(`boxes.in.${boxId}`, ''); const [f, setF] = useState<LotFilter>('all');
  const name = usePeNames(lots.map((l) => l.no)); const n = (k: LotFilter) => lots.filter((l) => inLotFilter(l, k)).length;
  const say = (no: string, i?: Item) => name(no, i && { machine: i.machine, run: i.run, cell: i.cell, size: i.length });
  const list = lots.filter((l) => inLotFilter(l, pills ? f : 'all') && lotMatch(q, l, say));
  if (!lots.length) return <Empty>Box is empty.</Empty>;
  return <section aria-label="In this box" className="space-y-3">
    {pills && <Tabs value={f} onChange={setF} items={[['all', `All ${n('all')}`], ['CH', `CH ${n('CH')}`], ['PK', `PK ${n('PK')}`]]} />}
    <SearchIn what="box" value={q} onChange={setQ} shown={`${list.length} of ${lots.length} · ${ctText(weigh(list.flatMap((l) => l.parts)))}`} />
    {list.length === 0 ? <Empty>{q.trim() ? `Nothing in this box matches “${q.trim()}”.` : 'None in this box.'}</Empty> : <LotList cols>{list.map((l) => (
      <LotCard key={l.id} kind={CARD[l.kind]} title={<PeCode no={l.no} hint={{ machine: l.item?.machine ?? l.machine, run: l.run, cell: l.item?.cell, size: l.item?.length }} />} stats={l.stats} statsAs="packet"
        chips={[l.packet && tagOf(l.packet), ...l.chips]} refNo={l.packet?.name ?? null} href={l.packet ? `/boxes?box=${l.id}` : `/piece?q=${encodeURIComponent(l.no)}`}
        pills={(notIn?.has(l.id) || l.item?.misfit || l.item?.hold) && <>{notIn?.has(l.id) && <CardPill tone="wait">{NOT_IN_BOX}</CardPill>}{l.item?.misfit && <CardPill tone="no">Does not fit: {l.item.misfit}</CardPill>}{l.item?.hold && <CardPill tone={l.item.hold === 'REJECT' ? 'no' : 'calm'}>On hold: {l.item.hold}</CardPill>}</>}
        foot={onTake && l.item ? <div className="flex justify-end border-t border-slate-200 pr-2"><button type="button" className="h-10 px-2 text-sm font-semibold text-slate-600 underline" onClick={() => onTake(l.item!)}>Take out</button></div> : undefined} />))}</LotList>}
  </section>;
}
