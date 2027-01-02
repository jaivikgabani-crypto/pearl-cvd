'use client';
// One stock line, and a list of them with their tick boxes: drawn the same way by a tab of /stock and by its search over every form.
import Link from 'next/link';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { PeCode } from '@/components/PeCode';
import { PktPill } from '@/components/KindPill';
import RevealText from '@/components/RevealText';
import { PhotoCard, PhotoGrid } from '@/components/Thumb';
import { Pill, SeedBadge } from '@/components/ui';
import { holdPlace } from '@/lib/hold';
import { sawRow } from '@/lib/pieceSeen';
import { shortCode } from '@/lib/shortcode';

export type PieceType = 'seed' | 'block' | 'chocolate';
export interface Row { /** set when it is ticked: which form it is */ kind?: PieceType; id: string; no: string; barcode?: string | null; status: string; weight?: number; length?: number; width?: number; height?: number; band?: string; color?: string; stress?: string; batch?: string; type?: string; pieces?: number;
  lot?: string | null; grade?: string | null; party?: string | null; bought?: string | null; since?: string | null; from_seed?: string | null; grown?: number; first_weight?: number | null;
  last?: { type: string; at: string } | null; where?: Where | null; machine?: string | null; run?: string | null }
/** where a piece is right now and with whom (owner 10-12-2026): open laser / polish job, owner issue, or the batch and machine */
/** 0165: k 'hold' = in the hold box; job = its batch, who = the machine, the reason in its own field */
interface Where { k: 'laser' | 'polish' | 'issued' | 'batch' | 'hold'; job?: string | null; who?: string | null; at?: string | null; reason?: string | null; decision?: string | null }
export function whereText(w: Where): string {
  if (w.k === 'hold') return `On hold · ${holdPlace(w)}`;
  const head = w.k === 'laser' ? 'At laser' : w.k === 'polish' ? 'At polish' : w.k === 'issued' ? 'Issued' : w.who ? `In ${w.who}` : 'In batch';
  const rest = w.k === 'batch' ? [w.job, !w.who && 'waiting'] : [w.who && (w.k === 'issued' ? `to ${w.who}` : w.who), w.job];
  return [head, ...rest].filter(Boolean).join(' · ');
}
export const num = (v: number | null | undefined, d = 2) => (v == null ? '—' : String(Number(Number(v).toFixed(d))));

/** what the row itself knows of its name, until piece_codes answers */
export const hintOf = (r: Row) => ({ machine: r.machine, run: r.run, size: Math.max(Number(r.length) || 0, Number(r.width) || 0) || null });
/** One stock line, kept simple (owner 10-12-2026: "simple, easily understandable, good looking"): batch name (machine · run),
 *  code and carat on the first line; height, pieces and size as plain text on the second; where it is only when not in stock. */
function PieceRow({ r, tab, seed, pkt }: { r: Row; tab: 'seed' | 'block' | 'chocolate'; seed?: boolean; /** the packet it lies in */ pkt?: string }) {
  const code = shortCode(tab, r.barcode, r.no);
  const away = r.where ? whereText(r.where) : r.status !== 'available' ? r.status.replace(/_/g, ' ') : null;
  // owner 19-12-2026: line 2 leads with the specs (ct · H mm · L × W · colour); the long code (SHEET17-PE18-4) comes last, so it never hides them
  const specs = <><span><b className="tabular-nums text-slate-900">{num(r.weight)}</b> ct</span>
    <span>H <b className="tabular-nums text-slate-900">{num(r.height)}</b> mm</span>
    <span className="tabular-nums">{num(r.length)} × {num(r.width)} mm</span>
    {r.color && <span>{r.color}</span>}
    {tab === 'chocolate' && r.pieces != null && <span><b className="tabular-nums text-slate-900">{r.pieces}</b> pcs</span>}</>;
  return (
    <span className="block min-w-0">
      {/* the badges go under the code when there is no room beside it, so the code never breaks up (24-12-2026) */}
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="flex min-w-[11.5rem] flex-1"><PeCode no={r.no} hint={hintOf(r)} now /></span>
        {r.where?.k === 'hold' ? <span className="shrink-0"><Pill tone="amber">{away}</Pill></span> : away && <span className="shrink-0 text-xs font-medium text-slate-900">{away}</span>}
        {pkt && <PktPill no={pkt} />}
        {seed != null && <span className="shrink-0"><SeedBadge attached={seed} /></span>}
      </span>
      <span className="mt-0.5 flex flex-wrap items-baseline gap-x-3 text-sm text-slate-600">
        {specs}
        {r.where?.k === 'hold' && r.where.reason && <span className="font-medium text-amber-900">{r.where.reason}</span>}
        {code !== r.no && !/^(CH_|[BS])\d/.test(r.no) && <span className="min-w-0 max-w-full"><RevealText className="text-xs text-slate-500">{r.no}</RevealText></span>}
      </span>
    </span>);
}
export type Ticked = Record<string, Row>;

/** the rows of one form: a plain list, or photo cards (only while searching, owner 19-12-2026) */
export function PieceList({ list, type, sel, setSel, seedOf, pktOf, empty, photos = false }: { list: Row[]; type: PieceType; sel: Ticked; setSel: Dispatch<SetStateAction<Ticked>>;
  seedOf: (r: Row) => boolean | undefined; pktOf: Map<string, string>; /** the line said when there is nothing */ empty?: ReactNode; photos?: boolean }) {
  if (photos) return <PhotoGrid
    extra={empty ? <li className="col-span-2 p-3 text-slate-500">{empty}</li> : false}
    /* Photos view (owner 16-12-2026): the photo, batch name, ct · H · L × W · colour, status + code */
    cards={list.map((r) => { const code = shortCode(type, r.barcode, r.no) ?? r.no;
      const away = r.where ? whereText(r.where) : r.status !== 'available' ? r.status.replace(/_/g, ' ') : null;
      return <PhotoCard key={r.id} kind={type} id={r.id} href={`/piece?q=${encodeURIComponent(r.no)}`} label={code}
        title={<PeCode no={r.no} hint={hintOf(r)} now />}
        line={<><b className="text-slate-900">{num(r.weight)}</b> ct · H {num(r.height)} mm · {num(r.length)} × {num(r.width)}{r.color ? ` · ${r.color}` : ''}</>}
        pill={<>{away ? <Pill tone={r.where?.k === 'hold' ? 'amber' : 'blue'}>{away}</Pill> : <Pill tone="green">in stock</Pill>}{pktOf.has(r.id) && <PktPill no={pktOf.get(r.id)!} />}{seedOf(r) != null && <SeedBadge attached={seedOf(r)!} />}</>} />; })} />;
  return <ul className="divide-y divide-slate-100 rounded-2xl bg-white shadow-sm">
    {list.map((r) => (
      <li key={r.id} className="cv-row flex items-center gap-3 p-2 pl-3">
        <input type="checkbox" className="h-6 w-6 shrink-0" checked={!!sel[r.id]} aria-label={`Select ${r.no}`}
          onChange={(e) => setSel((s) => { const n = { ...s }; if (e.target.checked) n[r.id] = { ...r, kind: type }; else delete n[r.id]; return n; })} />
        <Link href={`/piece?q=${encodeURIComponent(r.no)}`} onClick={() => sawRow({ ...r, type, code: shortCode(type, r.barcode, r.no) })} className="min-w-0 flex-1 py-1.5 pr-1"><PieceRow r={r} tab={type} seed={seedOf(r)} pkt={pktOf.get(r.id)} /></Link>
      </li>))}
    {empty && <li className="p-3 text-slate-500">{empty}</li>}
  </ul>;
}
