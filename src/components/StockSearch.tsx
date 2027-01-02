'use client';
// The one search of /stock (owner 02-01-2027): typing looks in EVERY form at once (packets, seeds, blocks, chocolates, moly, purchases, boxes, and
// the laser / polish jobs, runs and held pieces), grouped with a count each; a form with nothing is not shown. Pieces are asked of the server in any
// status (0158 finds the codes); what is in a packet or box follows the same rules as everywhere (lib/boxAway.ts: out now is not in the box).
import Link from 'next/link';
import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useState } from 'react';
import BoxMark from '@/components/boxes/BoxMark';
import MolyRegister, { molyFind } from '@/components/MolyRegister';
import PacketStock from '@/components/PacketStock';
import { SearchResults } from '@/components/SearchSheet';
import { PieceList, type PieceType, type Row, type Ticked } from '@/components/StockRows';
import { ViewToggle } from '@/components/Thumb';
import { awayMap, inVault } from '@/lib/boxAway';
import { boxTitle } from '@/lib/boxRole';
import { type Box, inPkt, isPkt } from '@/lib/boxView';
import { useLaser } from '@/lib/laser';
import { splitShortcut } from '@/lib/peCode';
import { usePolish } from '@/lib/polish';
import { lotCode } from '@/lib/pieceSearch';
import { useSeedState } from '@/lib/seedState';
import type { MolyRow } from '@/lib/stockTower';
import { supabase } from '@/lib/supabase';

const STEP = 50, MOST = 500;
const FORMS: [PieceType, string][] = [['seed', 'Seeds'], ['block', 'Blocks'], ['chocolate', 'Chocolates']];
type Report = (key: string, n: number | null) => void;
type Purchase = { id: string; purchase_no: string; purchase_date: string; kind: string; total_pcs: number; weight_ct: number | null; party: { name: string } | null };

/** which forms of pieces the words ask, and in what words: "ch 1062", "s10 pe04" and "b · PE04-DEC01 · 07" name one form (owner 19-12-2026) */
export function pieceQuery(q: string, type: PieceType): string | null {
  const sc = splitShortcut(q); const want = sc.tag === 'ch' ? 'chocolate' : sc.tag === 'b' || sc.tag === 'fin' ? 'block' : sc.tag && /^s/.test(sc.tag) ? 'seed' : null;
  if (want && want !== type) return null;
  // a whole code (B · PE04-DEC01 · 07, S10-0123) goes to the server as it is (0158)
  const whole = /\bPE\d+\s*[-·/ ]\s*\S/i.test(sc.rest) || /^s\d{1,2}\s*-\s*\d{3,}$/i.test(q.trim());
  const raw = want && !whole ? sc.rest : q.trim();
  // the label code C1074 means chocolate CH_1074
  return type === 'chocolate' ? raw.replace(/^c(\d+)$/i, 'CH_$1') : raw;
}

export default function StockSearch({ q, online, packets, boxes, admin, mayOpenBoxes, sel, setSel, view, setView, reload, every, onCounts }: {
  q: string; online: boolean; /** null = still loading */ packets: Box[] | null; boxes: Box[] | null; admin: boolean; mayOpenBoxes: boolean;
  sel: Ticked; setSel: Dispatch<SetStateAction<Ticked>>; view: 'list' | 'photos'; setView: (v: 'list' | 'photos') => void; /** bumped after a correction */ reload: number;
  /** the "All" chip with nothing typed: what is in stock of every form */ every?: boolean; onCounts?: (c: Record<string, number>) => void }) {
  // the server is asked after the typing pauses; what the phone already has answers at once
  const [asked, setAsked] = useState(q.trim());
  useEffect(() => { const t = setTimeout(() => setAsked(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const [counts, setCounts] = useState<Record<string, { q: string; n: number | null }>>({});
  const report = useCallback((key: string, of: string, n: number | null) => setCounts((c) => (c[key]?.q === of && c[key].n === n ? c : { ...c, [key]: { q: of, n } })), []);
  const on = useMemo(() => {
    const make = (key: string): Report => (of, n) => report(key, of, n);
    return { packets: make('packets'), seed: make('seed'), block: make('block'), chocolate: make('chocolate'), moly: make('moly'), purchases: make('purchases'), jobs: make('jobs') };
  }, [report]);
  const typed = q.trim();
  useEffect(() => { onCounts?.(Object.fromEntries(Object.entries(counts).flatMap(([k, v]) => (v.q === (k === 'seed' || k === 'block' || k === 'chocolate' || k === 'purchases' ? asked : typed) && v.n != null ? [[k, v.n]] : [])))); }, [counts, asked, typed]);   // eslint-disable-line react-hooks/exhaustive-deps
  const { laser } = useLaser(); const { board } = usePolish();
  const shelf = useMemo(() => inVault(boxes ?? [], awayMap(laser, board)), [boxes, laser, board]);
  const k = typed.toLowerCase().replace(/[\s_-]/g, '');
  const found = !mayOpenBoxes || !k ? [] : shelf.filter((b) => !isPkt(b) && [b.box_no, b.name, boxTitle(b)].some((x) => x?.toLowerCase().replace(/[\s_-]/g, '').includes(k)));
  const keys = [['packets', typed], ...FORMS.map(([t]) => [t, asked]), ['moly', typed], ['purchases', asked], ['jobs', typed]] as const;
  const done = asked === typed && keys.every(([key, of]) => counts[key]?.q === of && (counts[key].n !== null || !online));
  const nothing = done && !found.length && keys.every(([key]) => !counts[key].n);
  const pieces = FORMS.some(([t]) => !!counts[t]?.n);
  return (
    <div role="region" aria-label="Search results" className="space-y-4">
      {!online && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Offline: pieces, moly and purchases need the internet. What this phone holds is shown.</p>}
      {pieces && <div className="flex justify-end"><ViewToggle value={view} onChange={setView} /></div>}
      {found.length > 0 && <section aria-label="Boxes" className="space-y-2">
        <h2 className="px-1 text-sm font-semibold text-slate-700">Boxes · {found.length}</h2>
        <ul className="surface divide-y divide-slate-200 overflow-hidden rounded-xl">{found.map((b) => { const inside = shelf.filter((p) => isPkt(p) && p.in_box_id === b.id && inPkt(p).length).length; const chocs = b.items.filter((i) => !i.type).length;
          return <li key={b.id}><Link href={`/boxes?box=${encodeURIComponent(b.box_no)}`} className="press flex min-h-14 items-center justify-between gap-2 px-3 py-1.5"><BoxMark b={b} />
            <span className="text-xs tabular-nums text-slate-600">{[inside && `${inside} packet${inside === 1 ? '' : 's'}`, chocs && `${chocs} chocolate${chocs === 1 ? '' : 's'}`].filter(Boolean).join(' · ') || `${b.items.length} pcs`}</span></Link></li>; })}</ul>
      </section>}
      <PacketStock packets={packets} q={typed} onCount={(n) => on.packets(typed, n)} />
      {FORMS.map(([t, name]) => <Pieces key={t} type={t} name={name} q={asked} every={every} online={online} packets={packets} sel={sel} setSel={setSel} photos={view === 'photos'} onCount={on[t]} reload={reload} />)}
      <Molies q={typed} online={online} admin={admin} onCount={on.moly} />
      <Purchases q={asked} online={online} onCount={on.purchases} every={every} />
      <div className="space-y-3 empty:hidden"><SearchResults q={typed} only={['Runs', 'Laser', 'Polish', 'Hold']} onCount={(n) => on.jobs(typed, n)} /></div>
      {!every && !done && <p aria-live="polite" className="px-1 text-sm text-slate-600">Searching every form…</p>}
      {!every && nothing && <p className="surface p-3 text-sm text-slate-700">Nothing found for “{typed}” in any form.</p>}
    </div>);
}

function Pieces({ type, name, q, online, packets, sel, setSel, photos, onCount, reload, every }: { every?: boolean; type: PieceType; name: string; q: string; online: boolean; packets: Box[] | null;
  sel: Ticked; setSel: Dispatch<SetStateAction<Ticked>>; photos: boolean; onCount: Report; reload: number }) {
  const [got, setGot] = useState<{ q: string; rows: Row[]; total: number } | null>(null); const [limit, setLimit] = useState({ q, n: STEP }); const [err, setErr] = useState(false); const [again, setAgain] = useState(0);
  const n = limit.q === q ? limit.n : STEP; const words = pieceQuery(q, type);
  useEffect(() => {
    if ((!words && !(every && !q)) || !online) { setGot({ q, rows: [], total: 0 }); setErr(false); onCount(q, words && !online ? null : 0); return; }
    let stop = false; setErr(false);
    void supabase().rpc('stock_search_f', { p_type: type, p_q: words ?? '', p_status: every && !q ? 'available' : 'all', p_band: null, p_f: { color: null, view: null }, p_limit: n, p_offset: 0 }).then(async ({ data, error }) => {
      if (stop) return;
      if (error || !data) { setErr(true); onCount(q, 0); return; }
      const d = data as { total: number; rows: Row[] }; setGot({ q, rows: d.rows ?? [], total: d.total ?? 0 }); onCount(q, d.total ?? 0);
      // machine number and run name on every line (owner 10-12-2026)
      const nos = (d.rows ?? []).map((r) => r.no); if (!nos.length) return;
      const { data: info } = await supabase().rpc('piece_label_info', { p_keys: nos });
      if (stop || !info) return; const by = info as Record<string, { machine: string | null; run: string | null }>;
      setGot({ q, rows: d.rows.map((r) => (by[r.no] ? { ...r, machine: by[r.no].machine, run: by[r.no].run } : r)), total: d.total ?? 0 });
    });
    return () => { stop = true; };
  }, [type, q, n, online, again, reload]);   // eslint-disable-line react-hooks/exhaustive-deps -- onCount is stable, words comes from q
  const rows = got?.q === q ? got.rows : [];
  const seeds = useSeedState(type === 'block' ? rows.map((r) => r.id) : []);
  const pktOf = useMemo(() => new Map((packets ?? []).flatMap((p) => inPkt(p).map((i) => [i.id, p.box_no] as const))), [packets]);
  if (err) return <Failed what={name.toLowerCase()} retry={() => setAgain((x) => x + 1)} />;
  if (!rows.length) return null;
  return <section aria-label={name} className="space-y-2">
    <div className="flex items-center justify-between gap-2 px-1"><h2 className="text-sm font-semibold text-slate-700">{name} · {got!.total}</h2>
      <label className="flex min-h-11 items-center gap-2 text-xs text-slate-600">All shown<input type="checkbox" className="h-6 w-6" aria-label={`Select all ${name.toLowerCase()} shown`} checked={rows.every((r) => sel[r.id])}
        onChange={(e) => setSel((s) => { const x = { ...s }; for (const r of rows) { if (e.target.checked) x[r.id] = { ...r, kind: type }; else delete x[r.id]; } return x; })} /></label></div>
    <PieceList list={rows} type={type} sel={sel} setSel={setSel} photos={photos} pktOf={pktOf} seedOf={(r) => (type === 'chocolate' ? true : type === 'block' ? seeds.get(r.id) : undefined)} />
    {got!.total > rows.length && (n < MOST ? <button type="button" onClick={() => setLimit({ q, n: Math.min(MOST, n + STEP) })} className="press h-11 w-full rounded-xl text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300">Show more ({got!.total - rows.length} not shown)</button>
      : <p className="px-1 text-xs text-slate-600">{got!.total - rows.length} more: type a little more.</p>)}
  </section>;
}

/** a whole list, read once per search; a failed read is said, never shown as "nothing found" */
function useList<T>(online: boolean, ask: () => PromiseLike<{ data: unknown; error: { message: string } | null }>) {
  const [got, setGot] = useState<{ rows: T[] | null; err: boolean }>({ rows: null, err: false }); const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!online) return;
    let stop = false;
    void ask().then(({ data, error }) => { if (!stop) setGot(error ? { rows: [], err: true } : { rows: (data ?? []) as T[], err: false }); });
    return () => { stop = true; };
  }, [online, again]);   // eslint-disable-line react-hooks/exhaustive-deps -- `ask` is the same read every time
  return { ...(online ? got : { rows: [] as T[], err: false }), reload: () => setAgain((x) => x + 1) };
}

const Failed = ({ what, retry }: { what: string; retry: () => void }) => <div role="alert" className="flex items-center justify-between gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><span>Could not search the {what}.</span>
  <button type="button" onClick={retry} className="h-9 shrink-0 rounded-lg bg-amber-900 px-3 font-semibold text-white">Try again</button></div>;

function Molies({ q, online, admin, onCount }: { q: string; online: boolean; admin: boolean; onCount: Report }) {
  const { rows, err, reload } = useList<MolyRow>(online, () => supabase().rpc('moly_register'));
  const n = rows ? molyFind(rows, q).length : null;
  useEffect(() => { onCount(q, n); }, [q, n, onCount]);
  if (err) return <Failed what="moly" retry={reload} />;
  if (!n) return null;
  return <section aria-label="Moly" className="space-y-2"><h2 className="px-1 text-sm font-semibold text-slate-700">Moly · {n}</h2>
    <MolyRegister q={q} online={online} admin={admin} onChange={reload} /></section>;
}

export function Purchases({ q, online, onCount, every }: { q: string; online: boolean; onCount: Report; every?: boolean }) {
  const { rows, err, reload } = useList<Purchase>(online, () => supabase().from('purchases').select('id, purchase_no, purchase_date, kind, total_pcs, weight_ct, party:parties(name)').order('created_at', { ascending: false }).limit(500));
  const day = (d: string) => d.split('-').reverse().join('-'); const k = q.toLowerCase();
  const list = !k ? (every ? rows ?? [] : []) : (rows ?? []).filter((p) => [p.purchase_no, p.party?.name, lotCode(p.purchase_no), day(p.purchase_date)].some((x) => x?.toLowerCase().includes(k)));
  const n = rows ? list.length : null;
  useEffect(() => { onCount(q, n); }, [q, n, onCount]);
  if (err) return <Failed what="purchases" retry={reload} />;
  if (!list.length) return null;
  return <section aria-label="Purchases" className="space-y-2"><h2 className="px-1 text-sm font-semibold text-slate-700">Purchases · {list.length}</h2>
    <ul className="divide-y divide-slate-100 rounded-2xl bg-white text-sm shadow-sm">{list.slice(0, STEP).map((p) => <li key={p.id} className="flex flex-wrap justify-between gap-2 p-3"><span><b>{p.purchase_no}</b> · {p.kind} · {p.party?.name ?? ''}</span>
      <span className="text-slate-600">{day(p.purchase_date)} · {p.total_pcs} pcs{p.weight_ct ? ` · ${p.weight_ct} ct` : ''}</span></li>)}</ul></section>;
}
