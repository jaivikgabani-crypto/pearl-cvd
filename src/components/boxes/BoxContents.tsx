'use client';
// Everything in a storage box as cards by machine number, chocolates and packets in one list (owner 25-12-2026). Rules: lib/boxView.ts.
import { useEffect, useState } from 'react';
import LotCard, { CardPill, LotList } from '@/components/LotCard';
import { PeCode } from '@/components/PeCode';
import { BoxPick } from '@/components/boxes/BoxMark';
import ScanInput from '@/components/boxes/ScanInput';
import { filterText } from '@/lib/boxScan';
import { Button, Empty, Tabs } from '@/components/ui';
import { type BoxLot, inLotFilter, type Item, type LotFilter, lotMatch, lotRule, tagOf, type Box } from '@/lib/boxView';
import type { PlaceLot } from '@/lib/placeBox';
import { NOT_IN_BOX } from '@/lib/boxWaiting';
import { mayHold } from '@/lib/boxRole';
import { ctText, weigh } from '@/lib/facts';
import { holdStatus } from '@/lib/lotStanding';
import { useKept } from '@/lib/keep';
import { repeatsTitle } from '@/lib/boxAway';
import { lotInBatch, useBatchSearch } from '@/lib/useBatchSearch';
import { usePeNames } from '@/lib/peNames';

const CARD = { CH: 'chocolate', PK: 'packet', B: 'blocks', SR: 'seeds' } as const;
/** "Search inside this box / packet", right above the list; `shown` says how much is left of it */
export function SearchIn({ what, value, onChange, shown, byId }: { what: 'box' | 'packet'; value: string; onChange: (v: string) => void; shown: string; /** a scanned box / packet id → its number */ byId?: (id: string) => string | null | undefined }) {
  return <div>
    <ScanInput value={value} onChange={onChange} byId={byId} label={`Search inside this ${what}`}
      placeholder={what === 'box' ? 'Search inside: code, PKT-21, PE04 MAY01, 4.6 mm …' : 'Search inside: code, B22408, 1.25 ct, 4.6 mm …'} />
    {value.trim() && <p role="status" className="mt-1 px-1 text-sm text-slate-600">{shown}</p>}
  </div>;
}

const TYPE = { CH: 'chocolate', PK: 'packet', B: 'block', SR: 'seed' } as const;
/** `onMove`: tick lots and put them in another box with one Admin PIN (owner 27-12-2026: Hold for Laser → Laser Box ahead of time). `pills`: All | CH | PK. `onTake`: only for who may change boxes. `notIn`: lots no Admin has confirmed in the box yet (0177) */
export default function BoxContents({ boxId, lots, pills, onTake, notIn, onMove, find, byId }: { /** opened from the search over all boxes: what was searched */ find?: string | null; byId?: (id: string) => string | null | undefined; boxId: string; lots: BoxLot[]; pills: boolean; onTake?: (i: Item) => void; notIn?: Set<string>; onMove?: { boxes: Box[]; /** role marked as the usual one */ usual?: string | null; go: (lots: PlaceLot[], to: string, done: () => void) => void } }) {
  const [sel, setSel] = useState<Set<string>>(new Set()); const [to, setTo] = useState('');
  const [q, setQ] = useKept(`boxes.in.${boxId}`, ''); const [f, setF] = useState<LotFilter>('all');
  useEffect(() => { if (find) setQ(find); }, [find, setQ]);
  const name = usePeNames(lots.map((l) => l.no)); const n = (k: LotFilter) => lots.filter((l) => inLotFilter(l, k)).length;
  const say = (no: string, i?: Item) => name(no, i && { machine: i.machine, run: i.run, cell: i.cell, size: i.length });
  const batch = useBatchSearch(filterText(q));
  const list = lots.filter((l) => inLotFilter(l, pills ? f : 'all') && (batch.on ? !!batch.m && lotInBatch(batch.m, l) : lotMatch(filterText(q), l, say)));
  if (!lots.length) return <Empty>Box is empty.</Empty>; const moving = lots.filter((l) => sel.has(l.id));
  return <section aria-label="In this box" className="space-y-3">
    {pills && <Tabs value={f} onChange={setF} items={[['all', `All ${n('all')}`], ['CH', `CH ${n('CH')}`], ['PK', `PK ${n('PK')}`]]} />}
    <SearchIn what="box" value={q} onChange={setQ} byId={byId} shown={batch.wait ?? `${batch.lead}${list.length} of ${lots.length} · ${ctText(weigh(list.flatMap((l) => l.parts)))}`} />
    {list.length === 0 ? <Empty>{batch.wait ?? (q.trim() ? `Nothing in this box matches “${q.trim()}”.` : 'None in this box.')}</Empty> : <LotList cols>{list.map((l) => (
      <LotCard key={l.id} kind={CARD[l.kind]} title={<PeCode no={l.no} hint={{ machine: l.item?.machine ?? l.machine, run: l.run, cell: l.item?.cell, size: l.item?.length }} />} stats={l.stats} statsAs="packet"
        chips={[l.packet && (tagOf(l.packet) ?? holdStatus(l.parts.map((i) => i.hold))?.label), ...l.chips]} refNo={!l.packet || repeatsTitle(l.packet.name, name(l.no, { machine: l.machine, run: l.run }).code) ? null : l.packet.name} href={l.packet ? `/packet?id=${l.id}` : `/piece?q=${encodeURIComponent(l.no)}`}
        pills={(notIn?.has(l.id) || l.item?.misfit || l.item?.hold) && <>{notIn?.has(l.id) && <CardPill tone="wait">{NOT_IN_BOX}</CardPill>}{l.item?.misfit && <CardPill tone="no">Does not fit: {l.item.misfit}</CardPill>}{l.item?.hold && <CardPill tone={l.item.hold === 'REJECT' ? 'no' : 'calm'}>On hold: {l.item.hold}</CardPill>}</>}
        foot={onMove || (onTake && l.item) ? <div className="flex items-center justify-between border-t border-slate-200 pl-4 pr-2">
          {onMove ? <label className="flex min-h-11 items-center gap-2 pr-3 text-sm font-semibold text-slate-700"><input type="checkbox" className="h-5 w-5" checked={sel.has(l.id)} onChange={() => { const n = new Set(sel); if (!n.delete(l.id)) n.add(l.id); setSel(n); setTo(''); }} aria-label={`Move ${say(l.no, l.item).code}`} />Move</label> : <span />}
          {onTake && l.item && <button type="button" className="h-10 px-2 text-sm font-semibold text-slate-600 underline" onClick={() => onTake(l.item!)}>Take out</button>}</div> : undefined} />))}</LotList>}
    {onMove && moving.length > 0 && <div className="surface sticky bottom-24 z-30 space-y-2 rounded-2xl p-3 shadow-lg lg:bottom-4" role="region" aria-label="Move to another box">
      <div className="flex items-center justify-between"><h3 className="text-sm font-semibold text-slate-800">Move {moving.length} lot{moving.length === 1 ? '' : 's'} to</h3><button type="button" className="min-h-10 px-2 text-sm font-semibold text-slate-600" onClick={() => setSel(new Set())}>Clear</button></div>
      <BoxPick boxes={onMove.boxes.filter((b) => moving.every((l) => mayHold(b, lotRule(l))))} usual={onMove.boxes.find((b) => b.role && b.role === onMove.usual)?.box_no} value={to} none="Keep out to issue or batch now" onChange={setTo} />
      <Button full disabled={!to} onClick={() => onMove.go(moving.map((l) => ({ type: TYPE[l.kind], id: l.id })), to, () => { setSel(new Set()); setTo(''); })}>Move · Admin PIN</Button></div>}
  </section>;
}
