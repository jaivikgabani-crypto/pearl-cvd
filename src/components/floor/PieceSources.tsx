'use client';
// "Which pieces" of Make a batch (owner 24-12-2026): back from polish first (by packet, one tap for the whole packet), then the free stock
// with height / size / colour filters, and a look at what is still on its way. Ticked pieces go on the holder in one go.
import Link from 'next/link';
import { type Dispatch, type SetStateAction, useEffect, useMemo, useState } from 'react';
import { PeCode } from '@/components/PeCode';
import { Empty, Pill } from '@/components/ui';
import { memItem } from '@/lib/answer';
import { backWhole, cardHeights, colours, COMING, comingSoon, type Group, type Pick, type PolishReturn, returnGroups, spread, spreadText } from '@/lib/batchSources';
import { memGet } from '@/lib/db';
import { batchHint, type Floor, hoursSince, type Pieces } from '@/lib/floor';
import { flowCards, waitText } from '@/lib/flow';
import { pieceFilter } from '@/lib/pieceSearch';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import Num from '@/components/Num';

const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';
export type Source = 'polish' | 'stock' | 'soon';
export type Kind = 'all' | 'seed' | 'block';
export type StockFilter = { hMin: string; setHMin: (v: string) => void; hMax: string; setHMax: (v: string) => void; kind: Kind; setKind: (v: Kind) => void; sizeF: 'seed' | 'any'; setSizeF: (v: 'seed' | 'any') => void; q: string; setQ: (v: string) => void; colour: string; setColour: (v: string) => void };
type Ticks = Record<string, Pick>;
const SHOW = 100; const ago = (iso: string) => { const h = hoursSince(iso); return h == null ? '' : `${waitText(h)} ago`; };

export default function PieceSources({ floor, pieces, seedSize, used, room, tick, setTick, src, setSrc, f, target }: { floor: Floor; pieces: Pieces | null; seedSize: number; used: Set<string>; /** free places on the holder */ room: number;
  tick: Ticks; setTick: Dispatch<SetStateAction<Ticks>>; src: Source; setSrc: (v: Source) => void; f: StockFilter; /** middle height of the pieces on the holder */ target: number | null }) {
  const { online } = useSession(); const [now] = useState(() => Date.now());
  const [raw, setRaw] = useState<PolishReturn[] | null>(() => memGet<PolishReturn[]>('polish_returns') ?? null); const [bad, setBad] = useState(false);
  useEffect(() => { if (!online) return; let live = true;
    void supabase().rpc('polish_returns').then(({ data, error }) => { if (!live) return; setBad(!!error); if (!error) { setRaw((data ?? []) as PolishReturn[]); memItem('polish_returns', data ?? []); } });
    return () => { live = false; }; }, [online]);
  const groups = useMemo(() => returnGroups(raw ?? [], pieces, used, seedSize), [raw, pieces, used, seedSize]);
  const cards = useMemo(() => flowCards(floor), [floor]);
  const soon = useMemo(() => comingSoon(cards, now), [cards, now]); const nSoon = soon.reduce((n, x) => n + x.list.length, 0);
  const whole = useMemo(() => backWhole(cards, now), [cards, now]);
  const toggle = (x: Pick, on: boolean) => setTick((t) => { const n = { ...t }; if (on) n[x.row[0]] = x; else delete n[x.row[0]]; return n; });
  const many = (list: Pick[], on: boolean) => setTick((t) => { const n = { ...t }; for (const x of list) if (on) n[x.row[0]] = x; else delete n[x.row[0]]; return n; });
  const free = groups.reduce((n, g) => n + g.list.length, 0); const inStock = Math.max(0, (pieces?.seeds.length ?? 0) + (pieces?.blocks.length ?? 0) - used.size);
  return (
    <div>
      <div role="tablist" aria-label="Where the pieces come from" className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-900/[0.06] p-1">
        {([['polish', 'Polish returns', raw ? `${free} free` : ' '], ['stock', 'In stock', `${inStock} free`], ['soon', 'Coming soon', `${nSoon} batch${nSoon === 1 ? '' : 'es'}`]] as const).map(([k, l, n]) => (
          <button key={k} type="button" role="tab" aria-selected={src === k} onClick={() => setSrc(k)} className={`min-h-12 min-w-0 rounded-xl px-1 text-[13px] font-semibold leading-tight ${src === k ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-900/10' : 'text-slate-700'}`}>{l}<span className="block text-[11px] font-medium tabular-nums text-slate-600">{n}</span></button>))}
      </div>
      {src === 'polish' && <div className="mt-3 space-y-3" role="tabpanel" aria-label="Recent polish returns">
        {!raw ? <p className="text-sm text-slate-600">{bad ? 'Couldn’t read the returns. Check the connection, or pick from stock.' : online ? 'Reading the returns…' : 'The returns need internet. Pick from stock meanwhile.'}</p>
          : groups.map((g) => <ReturnCard key={g.job_id} g={g} tick={tick} seedSize={seedSize} toggle={toggle} many={many} />)}
        {raw && !groups.length && <div className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-700"><p>No free pieces from polish in the last 45 days.</p>
          <button type="button" onClick={() => setSrc('stock')} className="mt-2 min-h-11 rounded-xl px-4 font-semibold text-sky-700 ring-1 ring-inset ring-slate-300">Pick from stock</button></div>}
        {whole.length > 0 && <div className="border-t border-slate-100 pt-3">
          <h4 className="text-sm font-semibold">Whole batches back from polish</h4>
          <p className="text-xs text-slate-600">These go in again as they are: no new batch is needed.</p>
          <ul className="mt-2 divide-y divide-slate-100">{whole.map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-2"><span className="min-w-0 flex-1"><PeCode no={c.batch.batch_no ?? c.title} hint={batchHint(c.batch)} now />
              <span className="block text-xs text-slate-600">{c.batch.cells.length} pcs · {spreadText(cardHeights(c))}{c.since ? ` · back ${ago(c.since)}` : ''}</span></span>
              <Link href={`/batches?make=1&continue=${encodeURIComponent(c.batch.batch_no ?? c.batch.id)}`} className="press inline-flex min-h-11 shrink-0 items-center rounded-xl px-3 text-sm font-semibold text-sky-700 ring-1 ring-inset ring-slate-300">Continue</Link></li>))}</ul></div>}
      </div>}
      {src === 'stock' && <Stock pieces={pieces} seedSize={seedSize} used={used} room={room} tick={tick} setTick={setTick} toggle={toggle} f={f} target={target} />}
      {src === 'soon' && <div className="mt-3 space-y-4" role="tabpanel" aria-label="Coming soon">
        <p className="text-xs text-slate-600">Only to plan ahead: these cannot be picked until they are back in the lab.</p>
        {soon.map(({ k, list }) => <div key={k}><h4 className="flex items-center gap-2 text-sm font-semibold">{COMING[k]} <Pill tone={k === 'hold' ? 'neutral' : 'violet'}>{list.length}</Pill></h4>
          {list.length ? <ul className="mt-1 divide-y divide-slate-100">{list.map((c) => (
            <li key={c.id} className="flex items-baseline justify-between gap-3 py-2"><span className="min-w-0"><PeCode no={c.batch.batch_no ?? c.title} hint={batchHint(c.batch)} now />
              <span className="block text-xs text-slate-600">{c.batch.cells.length || c.batch.total_pieces} pcs · {spreadText(cardHeights(c))}{c.batch.seed_size ? ` · ${Number(c.batch.seed_size)}×${Number(c.batch.seed_size)}` : ''}</span></span>
              <span className="shrink-0 text-xs tabular-nums text-slate-600">{c.since ? waitText(hoursSince(c.since)) : ''}</span></li>))}</ul> : <p className="mt-1 text-sm text-slate-500">Nothing here now.</p>}</div>)}
      </div>}
    </div>);
}

/** one free piece with its tick box */
function Line({ x, on, toggle }: { x: Pick; on: boolean; toggle: (x: Pick, on: boolean) => void }) {
  const [, no, , ct, l, w, h, origin, machine, run, colour] = x.row;
  return (
    <li><label className="flex min-h-12 items-center gap-3 px-3 py-1.5">
      <input type="checkbox" className="h-6 w-6 shrink-0" checked={on} onChange={(e) => toggle(x, e.target.checked)} />
      <span className="w-12 shrink-0 text-lg font-bold tabular-nums">{h != null ? Number(h).toFixed(2) : '—'}</span>
      <span className="min-w-0 flex-1"><PeCode no={no} hint={{ machine, run, size: l }} />
        <span className="block text-xs text-slate-600">{[x.type, `${ct ?? '—'} ct`, `${l ?? '—'} × ${w ?? '—'} mm`, colour].filter(Boolean).join(' · ')}</span>
        {origin && <span className="block text-xs font-medium text-amber-800">Lab seed · {origin}</span>}</span>
    </label></li>);
}

/** one packet back from polish */
function ReturnCard({ g, tick, seedSize, toggle, many }: { g: Group; tick: Ticks; seedSize: number; toggle: (x: Pick, on: boolean) => void; many: (l: Pick[], on: boolean) => void }) {
  const [open, setOpen] = useState(false); const on = g.list.filter((x) => tick[x.row[0]]).length, all = on === g.list.length; const hs = g.heights;
  const names = [...new Set(g.list.map((x) => (x.row[8] && x.row[9] ? `${x.row[8]} ${x.row[9]}` : '')).filter(Boolean))];
  return (
    <article className={`rounded-2xl p-3 ring-1 ring-inset ${on ? 'bg-sky-500/10 ring-sky-500/50' : 'bg-slate-50 ring-slate-900/10'}`} aria-label={`Polish return ${g.job_no ?? ''}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">{g.batch_no ? <PeCode no={g.batch_no} hint={{ kind: 'batch', machine: g.machine, run: g.run }} serial={false} /> : <b className="text-sm">{names.length === 1 ? names[0] : 'From stock'}</b>}
          <p className="text-xs text-slate-600">{[g.after_cycle ? `after cycle ${g.after_cycle}` : null, `back ${ago(g.at)}`, g.box].filter(Boolean).join(' · ')}{g.job_no && <span className="text-slate-500"> · {g.job_no}</span>}</p></div>
        <span className="shrink-0 text-right"><b className="text-lg tabular-nums leading-none">{g.list.length}</b> <span className="text-xs text-slate-600">pcs free</span></span>
      </div>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm tabular-nums text-slate-800"><b>{spreadText(hs)}</b><span>{g.ct ? `${g.ct.toFixed(2)} ct` : 'ct not known'}{g.ct && g.unweighed ? ` + ${g.unweighed} not weighed` : ''}</span>
        {hs?.wide && <Pill tone="amber">{hs.gap.toFixed(2)} mm apart</Pill>}{seedSize > 0 && g.otherSize > 0 && <Pill tone="amber">{g.otherSize === g.list.length ? 'other size' : `${g.otherSize} other size`}</Pill>}</p>
      {g.pending ? <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">Not accepted in the lab yet. Accept it first (Today → To receive).</p>
        : <div className="mt-2 flex gap-2">
          <button type="button" onClick={() => many(g.list, !all)} aria-pressed={all} className={`press min-h-12 min-w-0 flex-1 rounded-xl px-3 font-semibold ${all ? 'bg-white text-slate-800 ring-1 ring-inset ring-slate-300' : 'bg-sky-700 text-white'}`}>{all ? '✓ Whole packet · undo' : `Select whole packet (${g.list.length})`}</button>
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="press min-h-12 shrink-0 rounded-xl px-3 text-sm font-semibold text-slate-800 ring-1 ring-inset ring-slate-300">{open ? 'Close' : on && !all ? `${on} ticked` : 'Pieces'}</button></div>}
      {open && !g.pending && <ul className="mt-2 max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl bg-white ring-1 ring-inset ring-slate-200">{g.list.map((x) => <Line key={x.row[0]} x={x} on={!!tick[x.row[0]]} toggle={toggle} />)}</ul>}
    </article>);
}

/** the free stock: height, size, colour, type and a search; lowest first */
function Stock({ pieces, seedSize: ss, used, room, tick, setTick, toggle, f, target }: { pieces: Pieces | null; seedSize: number; used: Set<string>; room: number; tick: Ticks; setTick: Dispatch<SetStateAction<Ticks>>; toggle: (x: Pick, on: boolean) => void; f: StockFilter; target: number | null }) {
  const cs = useMemo(() => colours(pieces), [pieces]);
  const list = useMemo(() => {
    const ok = pieceFilter({ hMin: f.hMin, hMax: f.hMax, size: f.sizeF === 'seed' && ss > 0 ? ss : null, q: f.q });
    const take = (rows: Pieces['seeds'] | undefined, type: 'seed' | 'block'): Pick[] => (rows ?? []).filter((r) => !used.has(r[0]) && (!f.colour || r[10] === f.colour) && ok(r)).map((row) => ({ type, row }));
    return [...(f.kind !== 'block' ? take(pieces?.seeds, 'seed') : []), ...(f.kind !== 'seed' ? take(pieces?.blocks, 'block') : [])].sort((a, b) => Number(a.row[6] ?? Infinity) - Number(b.row[6] ?? Infinity));
  }, [pieces, f.hMin, f.hMax, f.sizeF, f.q, f.kind, f.colour, ss, used]);
  const n = Object.keys(tick).length; const lo = target != null ? Math.max(0, target - 0.2).toFixed(2) : '', hi = target != null ? (target + 0.2).toFixed(2) : ''; const near = !!lo && f.hMin === lo && f.hMax === hi;
  if (!pieces) return <p className="mt-3 text-sm text-amber-800">Piece list not downloaded yet. Connect to internet once.</p>;
  return (
    <div className="mt-3" role="tabpanel" aria-label="Available stock">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Num label="Height from" unit="mm" value={f.hMin} onChange={f.setHMin} />
        <Num label="to" unit="mm" value={f.hMax} onChange={f.setHMax} />
        <label className="block text-sm font-medium">Size<select className={`${input} mt-1`} value={f.sizeF} onChange={(e) => f.setSizeF(e.target.value as 'seed' | 'any')} aria-label="Size filter">
          {ss > 0 && <option value="seed">{ss}×{ss} (±1 mm)</option>}<option value="any">Any size</option></select></label>
        <label className="block text-sm font-medium">Colour<select className={`${input} mt-1`} value={f.colour} onChange={(e) => f.setColour(e.target.value)} aria-label="Colour filter">
          <option value="">Any colour</option>{cs.map(([c, k]) => <option key={c} value={c}>{c} · {k}</option>)}</select></label>
        <label className="block text-sm font-medium">Type<select className={`${input} mt-1`} value={f.kind} onChange={(e) => f.setKind(e.target.value as Kind)}>
          <option value="all">All</option><option value="seed">Seeds</option><option value="block">Blocks</option></select></label>
        <label className="block text-sm font-medium">Search<input className={`${input} mt-1`} type="search" enterKeyHint="search" value={f.q} onChange={(e) => f.setQ(e.target.value)} placeholder="PE04 May 01, code" aria-label="Search pieces to tick" /></label>
      </div>
      {target != null && <button type="button" aria-pressed={near} onClick={() => { if (near) { f.setHMin(''); f.setHMax(''); } else { f.setHMin(lo); f.setHMax(hi); } }}
        className={`mt-2 min-h-11 rounded-full px-4 text-sm font-semibold ${near ? 'bg-slate-900 text-white' : 'text-slate-800 ring-1 ring-inset ring-slate-300'}`}>{near ? '✓ ' : ''}Like the holder: {lo}–{hi} mm</button>}
      <div className="mt-3 flex items-center justify-between gap-2 text-sm">
        <span className="tabular-nums"><b>{list.length}</b> free{list.length > SHOW ? ` · lowest ${SHOW} shown` : ''}</span>
        <span className="flex gap-2">
          <button type="button" disabled={!list.length || room <= 0} className="min-h-11 rounded-xl border border-slate-300 px-3 font-medium disabled:opacity-40" onClick={() => setTick(Object.fromEntries(list.slice(0, Math.max(0, room)).map((x) => [x.row[0], x])))}>Tick all that fit</button>
          {n > 0 && <button type="button" className="min-h-11 rounded-xl border border-slate-300 px-3 font-medium" onClick={() => setTick({})}>Clear</button>}</span></div>
      {list.length ? <ul className="mt-1 max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">{list.slice(0, SHOW).map((x) => <Line key={x.row[0]} x={x} on={!!tick[x.row[0]]} toggle={toggle} />)}</ul>
        : <Empty>No free piece matches these filters.</Empty>}
    </div>);
}

/** pieces · carats · heights of what is on the holder and ticked, against the places: always in view while picking */
export function Guide({ n, ticked, places, ct, hs, children }: { n: number; ticked: Pick[]; places: number; ct: string; hs: (number | null | undefined)[]; children?: React.ReactNode }) {
  const all = n + ticked.length, over = all - places; const s = spread([...hs, ...ticked.map((x) => x.row[6])]); const pct = places ? Math.min(100, (all / places) * 100) : 0;
  return (
    <div className="under-bar solid-bar sticky z-20 -mx-4 px-4 py-2 sm:mx-0 sm:rounded-2xl" aria-label="Capacity guide" aria-live="polite">
      <div className="flex items-baseline justify-between gap-2 text-sm tabular-nums"><span><b className={`text-xl ${over > 0 ? 'text-red-700' : 'text-slate-900'}`}>{all}</b> <span className="text-slate-600">of {places} places</span></span>
        <span className="font-semibold">{ct}</span><span className={s?.wide ? 'font-semibold text-amber-800' : 'text-slate-800'}>{spreadText(s)}</span></div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200"><div className={`h-full rounded-full ${over > 0 ? 'bg-red-600' : all === places && places ? 'bg-emerald-600' : 'bg-sky-600'}`} style={{ width: `${pct}%` }} /></div>
      {over > 0 ? <p role="alert" className="mt-1 text-sm font-medium text-red-700">{over} too many: untick {over}, or use a bigger holder.</p>
        : s?.wide && <p role="status" className="mt-1 text-sm font-medium text-amber-800">Heights are {s.gap.toFixed(2)} mm apart: check they grow together.</p>}
      {children}
    </div>);
}
