'use client';
// The Packets tab of /stock (owner 26-12-2026): every PKT pouch as one card that opens in place, from the same list as /boxes (box_board), so it is
// complete: held, finished and in-stock pieces alike. What lies in no packet is under Seeds and Blocks · Loose.
import Link from 'next/link';
import { useState } from 'react';
import BoxMark from '@/components/boxes/BoxMark';
import PacketPieces from '@/components/boxes/PacketPieces';
import { PktPill } from '@/components/KindPill';
import LotCard, { CardPill, LotList } from '@/components/LotCard';
import { PeCode } from '@/components/PeCode';
import { Empty } from '@/components/ui';
import { boxTitle, knownBox } from '@/lib/boxRole';
import { ctText, weigh } from '@/lib/facts';
import { awayMap, deptText, outOf } from '@/lib/boxAway';
import { useLaser } from '@/lib/laser';
import { holdStatus, lotStanding } from '@/lib/lotStanding';
import { type Box, boxLots, inPkt, type Item, lotMatch, pieceMatch, tagOf, words } from '@/lib/boxView';
import { useKept } from '@/lib/keep';
import { usePacketCodes } from '@/lib/packets';
import { type PeHint, usePeNames } from '@/lib/peNames';

const NONE: Box = { id: '', box_no: '', name: null, location: null, note: null, items: [] };
const hint = (i?: Item): PeHint | undefined => i && { machine: i.machine, run: i.run, cell: i.cell, size: i.length };

export default function PacketStock({ packets, q, elsewhere }: { /** null = still loading */ packets: Box[] | null; q: string; /** the same words in another list */ elsewhere: (tab: 'seed' | 'block' | 'chocolate') => void }) {
  const { laser } = useLaser(); const away = awayMap(laser); const [open, setOpen] = useKept<string[]>('stock.pkt', []); const [shut, setShut] = useState(''); const s = q.trim();
  const full = (packets ?? []).filter((p) => inPkt(p).length > 0); const info = usePacketCodes(full.map((p) => p.id));
  const name = usePeNames(full.flatMap((p) => [p.box_no, ...(s ? inPkt(p).map((i) => i.no) : [])])); const say = (no: string, i?: Item) => name(no, hint(i));
  if (!packets) return <p className="p-3 text-sm text-slate-600">Loading packets…</p>;
  const lots = boxLots(NONE, full, info).filter((l) => lotMatch(s, l, say)); const parts = lots.flatMap((l) => l.parts); const seeds = parts.filter((i) => i.type === 'seed').length;
  // a piece's number was typed: its packet opens by itself, the piece is tinted
  const found = (l: (typeof lots)[number]) => (s.replace(/\W/g, '').length < 4 ? [] : l.parts.filter((i) => pieceMatch(s, i, say(i.no, i)))); const auto = !!s && lots.length === 1 && found(lots[0]).length > 0 && shut !== s;
  // one status per card: a box that may not hold this verdict is said in plain words, never as its coloured badge beside it
  const where = (p: Box, tag: ReturnType<typeof tagOf>) => { const o = outOf(p, away); if (o && !o.rest) return <CardPill tone="wait">{deptText(o.dept).replace(/^./, (c) => c.toUpperCase())}</CardPill>; if (!p.in_box_no) return <CardPill tone="wait">Not in a box</CardPill>; const b = knownBox(p.in_box_no);
    return tag && lotStanding({ kind: 'packet', hold: tag, to_box: p.in_box_no }, [{ id: p.in_box_no, ...b }]).wrong ? <CardPill tone="wait">Move out of {boxTitle(b)}</CardPill> : <CardPill tone="calm"><BoxMark b={b} /></CardPill>; };
  // wholly out: the ct weighed at issue, the same figure as on /laser
  const sentStats = (p: Box) => { const o = outOf(p, away); return o && !o.rest && o.sentCt != null ? { ct: o.sentCt, about: false } : {}; };
  return <section aria-label="Packets" className="space-y-3">
    <p aria-live="polite" className="text-sm text-slate-600">{lots.length} packet{lots.length === 1 ? '' : 's'}{parts.length ? ` · ${words(parts.length - seeds, seeds)} · ${ctText(weigh(parts))}` : ''}</p>
    {!lots.length && <Empty>{s ? `No packet matches “${s}”, and no piece in one.` : 'No packets yet.'}</Empty>}
    {!!s && !lots.length && <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">Search “{s}” in {([['block', 'Blocks'], ['seed', 'Seeds'], ['chocolate', 'Chocolates']] as const).map(([k, w]) => <button key={k} type="button" onClick={() => elsewhere(k)} className="press min-h-11 rounded-full bg-white px-4 font-semibold text-slate-900 ring-1 ring-inset ring-slate-300">{w}</button>)}</div>}
    <LotList cols>{lots.map((l) => { const p = l.packet!, tag = tagOf(p), mixed = tag ? null : holdStatus(inPkt(p).map((i) => i.hold)); const on = open.includes(l.id) || auto; const hit = on && s ? found(l) : [];
      return <LotCard key={l.id} kind="packet" title={<span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1"><PktPill no={l.no} /><PeCode no={l.no} hint={{ machine: l.machine, run: l.run }} serial={false} /></span>}
        stats={{ ...l.stats, range: null, ...sentStats(p) }} chips={[...l.chips, l.stats.range && `${l.stats.range} mm high`]} open={on} onClick={() => { if (auto) setShut(s); setOpen((x) => (on ? x.filter((y) => y !== l.id) : [...x, l.id])); }}
        pills={<>{tag && <CardPill tone={tag === 'REJECT' ? 'no' : 'ok'}>On hold: {tag}</CardPill>}{mixed && <CardPill tone="wait">On hold: {mixed.label}</CardPill>}{where(p, tag)}</>}
        foot={on ? <div className="space-y-2 border-t border-slate-500/15 p-3"><PacketPieces box={p} bare mark={new Set(hit.map((i) => i.id))} />
          <Link href={`/packet?id=${p.id}`} className="press flex min-h-11 items-center justify-center rounded-xl text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300">Label, move or take out →</Link></div> : undefined} />; })}</LotList>
  </section>;
}
