'use client';
// One search over everything in the boxes (28-12-2026), typed or scanned: which box holds this chocolate, packet or piece. It replaces the
// packet search of the overview and finds what that found. Rules: lib/boxView.ts (lotMatch), lib/boxScan.ts.
import BoxMark from '@/components/boxes/BoxMark';
import ScanInput from '@/components/boxes/ScanInput';
import { PeCode } from '@/components/PeCode';
import { Empty, List, Row } from '@/components/ui';
import { filterText } from '@/lib/boxScan';
import { type AwayMap, inVault, outOf, outText } from '@/lib/boxAway';
import { boxTitle, byRole } from '@/lib/boxRole';
import { type Box, type BoxLot, boxLots, inPkt, isPkt, lotMatch, packetsOf } from '@/lib/boxView';
import { ctText, weigh } from '@/lib/facts';
import { type PacketInfo, packetMatch } from '@/lib/packets';
import { usePeNames } from '@/lib/peNames';
import { lotInBatch, useBatchSearch } from '@/lib/useBatchSearch';

export default function FindInBoxes({ boxes, away, codes, value, onChange, byId }: { boxes: Box[]; away: AwayMap; codes: Record<string, PacketInfo>; value: string; onChange: (v: string) => void; byId: (id: string) => string | null | undefined }) {
  const q = filterText(value).trim(); const on = q.length >= 2;
  const shelf = inVault(boxes, away); const store = shelf.filter((b) => !isPkt(b)).sort(byRole);
  const all: { box: Box | null; lot: BoxLot }[] = !on ? [] : store.flatMap((box) => boxLots(box, packetsOf(shelf, box.id), codes).map((lot) => ({ box, lot })));
  const name = usePeNames(all.map((x) => x.lot.no));
  const batch = useBatchSearch(on ? q : '');
  const found = all.filter((x) => (batch.on ? !!batch.m && lotInBatch(batch.m, x.lot) : lotMatch(q, x.lot, (no, i) => name(no, i && { machine: i.machine, run: i.run, cell: i.cell, size: i.length }))));
  // packets in no box (empty ones too)
  const kept = new Set(found.map((x) => x.lot.id));
  // everything not found on a shelf: a packet that is out says where it is
  const loose = !on ? [] : boxes.filter((b) => isPkt(b) && !kept.has(b.id) && !shelf.some((x) => x.id === b.id && store.some((s) => s.id === x.in_box_id)) && (batch.on ? inPkt(b).some((i) => batch.m?.pieces.has(i.id)) : packetMatch(q, codes[b.id], b.box_no, inPkt(b).flatMap((i) => [i.no, i.code]))));
  const n = found.length + loose.length;
  return <section aria-label="Find in the boxes" className="space-y-3">
    <ScanInput value={value} onChange={onChange} byId={byId} label="Find in all boxes" placeholder="Find in any box: code, CH_1113, PKT-21 …" />
    {on && (n ? <List>
      {found.map(({ box, lot }) => <Row key={lot.id} href={lot.packet ? `/packet?id=${lot.id}` : `/boxes?box=${box!.id}&find=${encodeURIComponent(lot.no)}`} title={<PeCode no={lot.no} hint={{ machine: lot.item?.machine ?? lot.machine, run: lot.run, cell: lot.item?.cell, size: lot.item?.length }} />}
        sub={<><span className="block">In <BoxMark b={box!} /></span><span className="block">{[lot.packet ? `${lot.parts.length} pcs` : null, ctText(weigh(lot.parts)), box!.location].filter(Boolean).join(' · ')}</span></>} />)}
      {loose.map((b) => { const o = outOf(b, away); return <Row key={b.id} href={`/packet?id=${b.id}`} title={<PeCode no={b.box_no} hint={{ machine: codes[b.id]?.machine ?? inPkt(b)[0]?.machine, run: codes[b.id]?.run ?? inPkt(b)[0]?.run }} />} sub={o && !o.rest ? `Not in a box · ${outText(o)}` : `In no box · ${inPkt(b).length} pcs · ${ctText(weigh(inPkt(b)))}`} />; })}
    </List> : <Empty>{batch.wait ?? `Nothing in any box matches “${value.trim()}”. It may be issued out, or still to be put in a box.`}</Empty>)}
    {on && n > 0 && <p role="status" className="px-1 text-sm text-slate-600">{batch.lead}{n} found{found.length ? ` · ${[...new Set(found.map((x) => boxTitle(x.box!)))].join(', ')}` : ''}</p>}
  </section>;
}
