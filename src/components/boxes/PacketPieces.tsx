'use client';
// The blocks and seeds of a packet in aligned columns (owner 25-12-2026): no., name, L × W × H, ct, colour / status / hold. On a phone the size and
// the notes go under the name. Rules: lib/boxView.ts.
import Link from 'next/link';
import { SearchIn } from '@/components/boxes/BoxContents';
import { KindPill } from '@/components/KindPill';
import { PeCode } from '@/components/PeCode';
import { Empty, Pill } from '@/components/ui';
import { type Box, inPkt, type Item, pieceMatch } from '@/lib/boxView';
import { ctNum, ctText, weigh } from '@/lib/facts';
import { useKept } from '@/lib/keep';
import { type PeHint, usePeNames } from '@/lib/peNames';
import { useBatchSearch } from '@/lib/useBatchSearch';

const COLS = 'lg:grid-cols-[2.25rem_minmax(0,1fr)_11rem_5rem_13rem_5rem]';
const mm = (v: number | null | undefined) => (v == null || !(Number(v) > 0) ? '–' : Number(v).toFixed(2));
const STATUS: Record<string, string> = { available: 'In stock', in_batch: 'In a batch', finished: 'Finished' };
const hint = (i: Item): PeHint => ({ machine: i.machine, run: i.run, cell: i.cell, size: i.length });

/** `onTake`: only for who may change boxes */
/** `mark`: pieces found by a search outside this packet, tinted. `bare`: no search field of its own */
export default function PacketPieces({ box, onTake, mark, bare }: { box: Box; onTake?: (i: Item) => void; mark?: Set<string>; bare?: boolean }) {
  const [q0, setQ] = useKept(`boxes.in.${box.id}`, ''); const q = bare ? '' : q0; const all = inPkt(box); const name = usePeNames(all.map((i) => i.no));
  const batch = useBatchSearch(q);
  const list = all.map((i, k) => ({ i, k })).filter(({ i }) => (batch.on ? !!batch.m?.pieces.has(i.id) : pieceMatch(q, i, name(i.no, hint(i)))));
  if (!all.length) return <Empty>Packet is empty.</Empty>;
  return <section aria-label="In this packet" className="space-y-3">
    {!bare && <SearchIn what="packet" value={q} onChange={setQ} shown={batch.wait ?? `${batch.lead}${list.length} of ${all.length} · ${ctText(weigh(list.map((x) => x.i)))}`} />}
    {all.some((i) => i.lot) && <p className="px-1 text-sm text-slate-600">{weigh(all).about ? <><b className="text-amber-800">≈ about: the total is an estimate.</b> Pieces were taken out and the rest was not weighed.</> : 'Weighed together: the total is exact, ≈ is a piece’s share of it.'}</p>}
    {list.length === 0 ? <Empty>{batch.wait ?? `Nothing in this packet matches “${q.trim()}”.`}</Empty> : <div className="surface overflow-hidden">
      <div aria-hidden className={`hidden gap-x-3 border-b border-slate-200 bg-slate-500/5 px-4 py-2 text-xs font-semibold text-slate-600 lg:grid ${COLS}`}>
        <span className="text-right">#</span><span>Block / seed</span><span className="text-right">L × W × H (mm)</span><span className="text-right">Weight (ct)</span><span>Colour · status · hold</span><span /></div>
      <ul className="divide-y divide-slate-200">{list.map(({ i, k }) => { const st = i.status ? STATUS[i.status] ?? i.status.replace(/_/g, ' ') : null;
        return <li key={i.id} data-piece={i.no} className={`relative grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-2.5 active:bg-slate-500/10 ${mark?.has(i.id) ? 'bg-slate-500/10' : ''} ${COLS}`}>
          <span className="self-start pt-0.5 text-right text-sm font-semibold tabular-nums text-slate-500 lg:self-auto lg:pt-0" aria-label="Serial number">{k + 1}</span>
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <KindPill kind={i.type === 'seed' ? 'seed' : 'block'} />
            <Link href={`/piece?q=${encodeURIComponent(i.no)}`} className="min-w-0 after:absolute after:inset-0"><PeCode no={i.no} hint={hint(i)} /></Link></span>
          <span className="col-start-2 row-start-2 text-sm tabular-nums text-slate-700 lg:col-auto lg:row-auto lg:text-right" aria-label="Length, width, height">{mm(i.length)} × {mm(i.width)} × {mm(i.height)}<span className="text-slate-500 lg:hidden"> mm</span></span>
          <span className="col-start-3 row-start-1 text-right font-semibold tabular-nums text-slate-900 lg:col-auto lg:row-auto" aria-label="Weight">{ctNum([i])}<span className="text-xs font-normal text-slate-500 lg:hidden"> ct</span></span>
          <span className="col-start-2 row-start-3 flex flex-wrap items-center gap-1 lg:col-auto lg:row-auto">{i.color && <Pill>{i.color}</Pill>}{st && <Pill>{st}</Pill>}{i.hold && <Pill tone={i.hold === 'REJECT' ? 'red' : 'green'}>On hold: {i.hold}</Pill>}</span>
          <span className="col-start-3 row-start-2 text-right lg:col-auto lg:row-auto">{onTake && <button type="button" className="relative z-10 -my-1 h-10 pl-2 text-sm font-semibold text-slate-600 underline" onClick={() => onTake(i)}>Take out</button>}</span>
        </li>; })}</ul>
    </div>}
  </section>;
}
