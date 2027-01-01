'use client';
// Top of /stock (owner 28-12-2026): the ONE classification of what the factory holds, by who has it (stock_zones, 0132; each piece once, 0192).
// Four zones, then Final and On hold (both lie in the Vault, so they are not added again) and the total. A zone opens its sub-groups and a
// text-only list (carat + height first). Pieces in a handover nobody has accepted yet stay with the sender ("Sent · waiting for …", "Return · waiting for …").
import Link from 'next/link';
import { useState } from 'react';
import { PeCode } from '@/components/PeCode';
import LotCard, { LotList } from '@/components/LotCard';
import BoxMark from '@/components/boxes/BoxMark';
import { Loading } from '@/components/ui';
import { useAnswer, useReload } from '@/lib/answer';
import { boxTitle, byRole, ROLE_COLOR } from '@/lib/boxRole';
import { inVault } from '@/lib/boxAway';
import { type Box, boxTotals, isPkt, packetsOf } from '@/lib/boxView';
import { ctText } from '@/lib/facts';
import type { CardKind } from '@/lib/lotCard';
import { supabase } from '@/lib/supabase';

/** ch = chocolates in it (0138); pcs = single pieces, a chocolate's inner pieces included (owner 20-12-2026) */
/** about: some ct in it is a batch piece's share of the batch weight, not a reading (0194) */
interface Sub { sub: string; pcs: number; ct: number; ch?: number; about?: boolean }
interface Zone { zone: number; name: string; pcs: number; ct: number; ch?: number; about?: boolean; subs: Sub[] }
interface Item { sub: string; type: string; id: string; no: string; about?: boolean; ct: number | null; height: number | null; note: string | null; pcs: number }
export type Zones = { zones: Zone[] };
const NAME: Record<number, string> = { 1: 'Lab Office Vault', 2: 'Lab Floor (Machines)', 3: 'At Laser', 4: 'At Polish' };
const HINT: Record<number, string> = { 1: 'Deenanath · available, hold box, final, reserved for laser, older chocolates (not boxed)', 2: 'Layout / loading, growing, post-cycle result & PE15 (last 14 days)',
  3: '14 laser machines', 4: '7 ghantis + acid boiling' };
/** the two sub-groups of the Vault that are shown apart under the grid */
const APART: [string, string][] = [['Final', 'Final stock'], ['On hold', 'Hold box']];
const KIND: Record<string, CardKind> = { chocolate: 'chocolate', batch: 'batch', seed: 'seeds', block: 'blocks' };
const ct = (v: number | null | undefined) => Number(v ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const appr = (about?: boolean) => (about ? '≈ ' : '');
const n = (v: number) => v.toLocaleString('en-IN');
const count = (x: { ch?: number; pcs: number }) => `${x.ch ? `${n(x.ch)} CH · ` : ''}${n(x.pcs)} pcs`;
const href = (x: Item) => (x.type === 'batch' ? `/batch?id=${x.id}` : `/piece?q=${encodeURIComponent(x.no)}`);
const PICKED = 'ring-2 ring-inset ring-slate-900';

export const useZones = (online: boolean) => useReload<Zones>(online ? 'stock_zones' : null, () => supabase().rpc('stock_zones'));

export default function StockZones({ data, err: zErr, running, boxes, mayOpenBoxes }: { data: Zones | null; err: string; /** "16/30 running", once known */ running: string | null; /** box_board: the vault boxes inside zone 1 */ boxes: Box[] | null; mayOpenBoxes: boolean }) {
  const [open, setOpen] = useState<number | null>(null); const [sub, setSub] = useState<string | null>(null);
  const { data: inZone, err } = useAnswer<{ items: Item[] }>(open == null ? null : `zone_items:${open}`, () => supabase().rpc('stock_zones', { p_zone: open }), false); const items = inZone?.items ?? null;
  const zones = data?.zones ?? null; const z = zones?.find((x) => x.zone === open); const list = (items ?? []).filter((x) => !sub || x.sub === sub);
  const shelf = inVault(boxes ?? []);   // pieces at the laser or polish are not in a box
  const vault = shelf.filter((b) => !isPkt(b) && b.role).sort(byRole).map((b) => ({ b, t: boxTotals(b, packetsOf(shelf, b.id)) })); const boxed = vault.reduce((s, x) => s + Number(x.t.ct.ct ?? 0), 0);
  const show = (zone: number, only: string | null) => { if (open === zone && sub === only) { setOpen(null); return; } setSub(only); setOpen(zone); };
  const part = (name: string) => zones?.[0]?.subs.find((s) => s.sub === name) ?? { pcs: 0, ct: 0, ch: 0 };
  const total = (zones ?? []).reduce((t, x) => ({ ct: t.ct + Number(x.ct), pcs: t.pcs + x.pcs, ch: t.ch + (x.ch ?? 0) }), { ct: 0, pcs: 0, ch: 0 });
  return (
    <section aria-label="Custody by zone" className="grid gap-2">
      {zErr && !zones && <p role="alert" className="text-sm text-red-700">Could not count the stock: {zErr}</p>}
      <div className="grid grid-cols-2 gap-2">
        {[1, 2, 3, 4].map((id) => { const x = zones?.find((y) => y.zone === id); const on = open === id && !sub;
          return <button key={id} type="button" onClick={() => show(id, null)} disabled={!x} aria-pressed={on} aria-label={x ? `${NAME[id]}: ${appr(x.about)}${ct(x.ct)} ct, ${count(x)}` : NAME[id]}
            className={`press surface flex min-w-0 flex-col rounded-2xl p-3 text-left ${on ? PICKED : ''}`}>
            <span className="block text-[13px] font-semibold leading-tight text-slate-700">{NAME[id]}</span>
            <span className="mt-1 block text-lg font-semibold leading-tight tabular-nums text-slate-900 sm:text-2xl">{x ? `${appr(x.about)}${ct(x.ct)} ct` : 'Counting…'}</span>
            <span className="block text-xs tabular-nums text-slate-600">{x ? count(x) : ' '}</span>
            {id === 2 && running && <span className="block text-xs tabular-nums text-slate-600">{running}</span>}
            {id === 1 && boxed > 0 && <span aria-hidden data-box-shares className="mt-auto flex h-1.5 w-full gap-px overflow-hidden rounded-full">
              {vault.map(({ b, t }) => Number(t.ct.ct) > 0 && <span key={b.id} className={ROLE_COLOR[b.role!].bar} style={{ flexGrow: Number(t.ct.ct), flexBasis: 0 }} />)}</span>}
          </button>; })}
      </div>
      {zones && <div className="surface rounded-2xl p-1">
        <div className="grid grid-cols-2 divide-x divide-slate-200">
          {APART.map(([label, name]) => { const x = part(name); const on = open === 1 && sub === name;
            return <button key={name} type="button" onClick={() => show(1, name)} aria-pressed={on} aria-label={`${label}: ${ct(x.ct)} ct, ${count(x)}, in the Vault`}
              className={`press min-h-14 min-w-0 rounded-xl px-3 py-1.5 text-left ${on ? PICKED : ''}`}>
              <span className="block text-[13px] font-semibold text-slate-700">{label}</span>
              <span className="block text-sm tabular-nums text-slate-900"><b className="font-semibold">{ct(x.ct)} ct</b> <span className="whitespace-nowrap text-xs text-slate-600">· {count(x)}</span></span></button>; })}
        </div>
        <p className="border-t border-slate-200 px-3 pb-1.5 pt-2 text-xs text-slate-600" data-factory-total>Factory stock <b className="font-semibold tabular-nums text-slate-900">{appr(zones.some((x) => x.about))}{ct(total.ct)} ct</b> · <span className="tabular-nums">{count(total)}</span>. Final and On hold are part of the Vault.</p>
      </div>}
      {z && (
        <div className="surface grid gap-2 rounded-2xl p-3">
          <div className="flex items-start justify-between gap-2"><p className="text-xs text-slate-600"><b className="block text-sm text-slate-900">{NAME[z.zone]}</b>{HINT[z.zone]}</p>
            <button type="button" onClick={() => setOpen(null)} aria-label="Close the zone" className="press h-11 w-11 shrink-0 rounded-full text-xl text-slate-600">×</button></div>
          {z.zone === 1 && vault.length > 0 && <div aria-label="Vault boxes" role="group" className="grid gap-1.5 sm:grid-cols-2">
            {vault.map(({ b, t }) => { const row = <><BoxMark b={b} className="min-w-0 flex-1 text-sm" /><span className="shrink-0 text-xs tabular-nums text-slate-700">{t.ct.ct ? ctText(t.ct) : 'empty'}</span></>;
              const cls = `flex min-h-11 items-center gap-2 rounded-xl px-2 ring-1 ring-inset ring-slate-200 ${ROLE_COLOR[b.role!].strip}`;
              return mayOpenBoxes ? <Link key={b.id} href={`/boxes?box=${b.id}`} aria-label={`Open ${boxTitle(b)}`} className={`press ${cls}`}>{row}</Link> : <div key={b.id} className={cls}>{row}</div>; })}
          </div>}
          <div className="flex flex-wrap gap-2">
            {z.subs.map((s) => (
              <button key={s.sub} type="button" onClick={() => setSub(sub === s.sub ? null : s.sub)} aria-pressed={sub === s.sub}
                className={`min-h-11 rounded-full px-3 text-left text-sm ${sub === s.sub ? 'ui-picked font-semibold' : 'bg-slate-100 text-slate-700'}`}>
                {s.sub} · {count(s)} · {appr(s.about)}{ct(s.ct)} ct</button>))}
          </div>
          {err && !items ? <p role="alert" className="text-sm text-red-700">Could not load the pieces: {err}</p> : !items ? <Loading text="Loading pieces…" inline /> : (
            <div className="grid gap-3"><LotList label={`${NAME[z.zone]} pieces`}>
              {list.slice(0, 200).map((x) => <LotCard key={`${x.sub}-${x.type}-${x.id}`} href={href(x)} kind={KIND[x.type] ?? 'blocks'} title={<PeCode no={x.no} hint={x.type === 'batch' ? { kind: 'batch' } : undefined} />}
                stats={{ pcs: x.type === 'chocolate' || x.type === 'batch' ? x.pcs || null : 1, h: x.height, ct: x.ct, about: x.about }} chips={[!sub && x.sub]} refNo={x.note} />)}</LotList>
              {list.length > 200 && <p className="text-xs text-slate-500">Showing 200 of {list.length}. Pick a group above or search below.</p>}
              {!list.length && <p className="text-sm text-slate-500">Nothing here.</p>}
            </div>)}
        </div>)}
    </section>);
}
