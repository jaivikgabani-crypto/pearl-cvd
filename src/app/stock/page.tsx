'use client';
import StockSearch from '@/components/StockSearch';
import { hintOf, PieceList, type PieceType, type Row, type Ticked } from '@/components/StockRows';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { openLabels } from '@/lib/labels';
import { shortCode } from '@/lib/shortcode';
import { normalizeScan } from '@/lib/shortcode';
import RangeSlider from '@/components/RangeSlider';
import PacketStock from '@/components/PacketStock';
import StockZones, { useZones } from '@/components/StockZones';
import { FixPieces } from '@/components/AdminFix';
import MolyRegister from '@/components/MolyRegister';
import StockChecks from '@/components/StockChecks';
import { useReload } from '@/lib/answer';
import { isPlainAdmin } from '@/lib/sop';
import { listOf, molyCount, tabCount, tileOf, type Tower, viewCount, VIEWS } from '@/lib/stockTower';
import { useListView } from '@/components/Thumb';
import { Button, Page, Tabs } from '@/components/ui';
import { useSeedState } from '@/lib/seedState';
import { keep, kept, useKept } from '@/lib/keep';
import { type Box, inPkt, isPkt } from '@/lib/boxView';
import { useBoxBoard } from '@/lib/packets';
import { useSession } from '@/lib/session';
import { isOwner, mayBoxes } from '@/lib/desk';
import { lotCode } from '@/lib/pieceSearch';
import { kvSaveSoon, memGet, memLoad, memSet } from '@/lib/db';
import { supabase } from '@/lib/supabase';

type Tab = 'packets' | 'seed' | 'block' | 'chocolate' | 'moly' | 'purchases';
interface Summary { seeds_by_band: { band: string; pcs: number; weight: number }[]; molies_by_type: { type: string; available: number; in_use: number; scrapped: number }[];
  totals: Record<string, Record<string, number> | null> }
const STATUSES: Record<Exclude<Tab, 'purchases' | 'packets'>, string[]> = { seed: ['available', 'in_batch', 'on_hold', 'at_laser', 'at_polish', 'finished', 'issued', 'consumed', 'scrapped', 'all'],
  block: ['available', 'in_batch', 'on_hold', 'at_laser', 'at_polish', 'finished', 'issued', 'consumed', 'scrapped', 'all'], chocolate: ['available', 'in_machine', 'at_laser', 'consumed', 'completed', 'all'],
  moly: [] };
const TOTALS = { seed: 'seeds', block: 'blocks', chocolate: 'chocolates', moly: 'molies' } as const;
/** the count beside a status in the filter: " (25)" */
const countOf = (sum: Summary | null, tab: Exclude<Tab, 'purchases' | 'packets'>, st: string) => { const n = sum?.totals[TOTALS[tab]]?.[st]; return n ? ` (${n})` : ''; };
const PAGE = 100;
/** "Loose" is worked out on the phone from the packet list, so it needs the whole list and not a page of it: read in parts, up to so many pieces */
const PART = 500, LOOSE_MAX = 3000;
// the last answer for each list (tab, search, filters) is shown at once when that list opens again, then refreshed
// quietly in the background (owner 09-12-2026: "everything loads fast"); kept until the app is closed
const memo = new Map<string, { rows: unknown[]; total: number }>();
const memoKey = (list: string, page: number) => `${list}|${page}`;
const rangesMemo = new Map<string, { v: Record<string, (number | null)[] | null>; at: number }>();
const masters: { bands?: { id: string; label: string }[]; colors?: { id: string; code: string }[]; sum?: { v: unknown; at: number } } = {};
const input = 'h-12 rounded-xl border border-slate-300 bg-white px-3';

export default function Stock() {
  const { online, can, person, boot } = useSession(); const owner = isOwner(person, boot); const router = useRouter();
  // the list, search, filters and page come back as they were after opening a piece (owner 14-12-2026)
  const [tab, setTab] = useKept<Tab>('stock.tab', 'packets'); const [q, setQ] = useKept('stock.q', ''); const [status, setStatus] = useKept('stock.status', 'available'); const [band, setBand] = useKept('stock.band', '');
  const [f, setF] = useKept<Record<string, string>>('stock.f', {}); const [showF, setShowF] = useState(false);
  // owner 26-12-2026: packets first; Seeds and Blocks show what lies loose, or all with the packet of each. A data check or a search is always about all
  const [mode, setMode] = useKept<'loose' | 'all'>('stock.mode', 'loose');
  const board = useBoxBoard() as Box[] | null; const packets = useMemo(() => board?.filter(isPkt) ?? null, [board]); const pktOf = useMemo(() => new Map((packets ?? []).flatMap((p) => inPkt(p).map((i) => [i.id, p.box_no] as const))), [packets]);
  useEffect(() => { if (new URLSearchParams(window.location.search).get('tab') === 'purchases') setTab('purchases'); }, [setTab]);   // from More
  // owner 02-12-2026: pick a measure first (carat, length, …), then a from–to slider appears for just that one
  const [measures, setMeasures] = useState<string[]>([]); const [ranges, setRanges] = useState<Record<string, (number | null)[] | null>>({});
  const [colors, setColors] = useState<{ id: string; code: string }[]>([]);
  const [bands, setBands] = useState<{ id: string; label: string }[]>([]); const loose = (tab === 'seed' || tab === 'block') && mode === 'loose'; const listKey = JSON.stringify([tab, status, band, f, loose]);
  // owner 14-12-2026: coming Back from a piece the list must be there at once, as it was (no empty list, no reload flash)
  const searching = !!q.trim(); const plain = status === 'available' && !band && !Object.values(f).some(Boolean);
  const start = () => memo.get(memoKey(listKey, loose ? 0 : kept('stock.page', 0))) ?? (online && plain && !kept('stock.page', 0) ? memGet<{ rows: unknown[]; total: number }>(`stock_first:${tab}`) : undefined);   // the plain first list also from the phone (owner 23-12-2026)
  const [rows, setRows] = useState<Row[]>(() => (start()?.rows ?? []) as Row[]);
  // seed badge on block / chocolate cards (owner 19-12-2026, PR #3): chocolates carry their seeds; blocks from the server
  const [page, setPage] = useKept('stock.page', 0);
  const free = loose && packets ? rows.filter((r) => !pktOf.has(r.id)) : rows; const list = loose ? free.slice(page * PAGE, (page + 1) * PAGE) : rows;   // what is drawn
  const seeds = useSeedState(tab === 'block' ? list.map((r) => r.id) : []);
  const seedOf = (r: Row): boolean | undefined => (tab === 'chocolate' ? true : tab === 'block' ? seeds.get(r.id) : undefined);
  const [total, setTotal] = useState(() => start()?.total ?? 0);
  const [view, setView] = useListView('stock');   // [ List | Photos ] (owner 16-12-2026), remembered on this phone
  // the custody zones on top, the data checks (0172) and the Admin corrections
  const admin = isPlainAdmin(person, boot); const [fixing, setFixing] = useState(false); const zones = useZones(online);
  const { data: tower, reload: reTower } = useReload<Tower>(online ? 'stock_tower' : null, () => supabase().rpc('stock_tower'));
  const [sel, setSel] = useState<Ticked>({}); const [sum, setSum] = useState<Summary | null>(() => (masters.sum?.v as Summary) ?? memGet<Summary>('stock_sum') ?? null);
  const [purchases, setPurchases] = useState<{ id: string; purchase_no: string; purchase_date: string; kind: string; total_pcs: number; weight_ct: number | null; party: { name: string } | null }[]>([]);
  // prices: Owner and Admin only, by their own call (0175: the data API gives them to nobody). Never kept on the phone
  const [prices, setPrices] = useState<Record<string, { total_value: number | null }>>({}); const mayPrice = owner || admin;

  useEffect(() => {
    // the fixed lists (sizes, colours, moly types) are read once per app session, the counts at most every 30 s (owner 09-12-2026: little load on the server)
    if (masters.bands) { setBands(masters.bands); setColors(masters.colors ?? []); }
    if (masters.sum) setSum(masters.sum.v as Summary);
    if (!online) return;
    const getSum = (n: number) => void supabase().rpc('stock_summary').then(({ data, error }) => { if (data && !error) { setSum(data as Summary); masters.sum = { v: data, at: Date.now() }; memSet('stock_sum', data); kvSaveSoon({ stock_sum: data }); } else if (n < 2) setTimeout(() => getSum(n + 1), 2000); });
    if (!masters.sum || Date.now() - masters.sum.at > 30_000) getSum(0);
    if (masters.bands) return;
    void Promise.all([supabase().from('size_bands').select('id, label').eq('active', true).order('label'), supabase().from('colors').select('id, code').order('sort_order')]).then(([b, c]) => {
      setBands(b.data ?? []); setColors(c.data ?? []);
      if (!b.error && !c.error) Object.assign(masters, { bands: b.data ?? [], colors: c.data ?? [] });
    }); }, [online]);
  useEffect(() => { if (tab === 'moly' || tab === 'purchases' || tab === 'packets') return;
    const k = `${tab}|${status}`; const hit = rangesMemo.get(k); if (hit) setRanges(hit.v);
    if (!online || (hit && Date.now() - hit.at < 60_000)) return;
    void supabase().rpc('stock_ranges', { p_type: tab, p_status: status }).then(({ data, error }) => {
      const v = (data ?? {}) as Record<string, (number | null)[] | null>; setRanges(v); if (!error) rangesMemo.set(k, { v, at: Date.now() }); }); }, [online, tab, status]);
  // Only the newest answer is shown (an older, slower one must not overwrite it), and a failed call says so
  // instead of showing "0 found" (owner 05-12-2026: stock sometimes showed 0 / nothing).
  const seq = useRef(0); const [err, setErr] = useState<string | null>(null); const [loading, setLoading] = useState(() => !memo.has(memoKey(listKey, loose ? 0 : page))); const [retry, setRetry] = useState(0);
  const load = useCallback(async () => {
    if (!online || tab === 'moly' || tab === 'packets' || searching) return;   // they read their own list; a search reads every form (StockSearch)
    if (loose && page && memo.has(memoKey(listKey, 0))) return;   // the whole list is here already
    const my = ++seq.current; setLoading(true);
    if (tab === 'purchases') {
      const { data, error } = await supabase().from('purchases').select('id, purchase_no, purchase_date, kind, total_pcs, weight_ct, party:parties(name)').order('created_at', { ascending: false }).limit(100);
      if (my !== seq.current) return; setLoading(false);
      if (error) { setErr(error.message); return; }
      setErr(null); setPurchases((data ?? []) as unknown as typeof purchases);
      if (mayPrice) void supabase().rpc('purchase_prices').then(({ data: v }) => { if (my === seq.current) setPrices((v ?? {}) as typeof prices); }); else setPrices({});
      return;
    }
    const num = (k: string) => (f[k] !== undefined && f[k] !== '' && !Number.isNaN(Number(f[k])) ? Number(f[k]) : null);
    const pf = { wmin: num('wmin'), wmax: num('wmax'), lmin: num('lmin'), lmax: num('lmax'), dmin: num('dmin'), dmax: num('dmax'), hmin: num('hmin'), hmax: num('hmax'),
      color: f.color || null, view: f.view || null };
    const st = status;
    const { data, error } = await supabase().rpc('stock_search_f', { p_type: tab, p_q: '', p_status: st, p_band: band || null, p_f: pf, p_limit: loose ? PART : PAGE, p_offset: loose ? 0 : page * PAGE });
    // the parts after the first, two at a time
    const more: Row[] = []; let partErr = null; if (loose && !error) for (let at = PART, all = Math.min((data as { total: number }).total ?? 0, LOOSE_MAX); at < all && !partErr && my === seq.current; at += 2 * PART) {
      const got = await Promise.all([at, at + PART].filter((o) => o < all).map((o) => supabase().rpc('stock_search_f', { p_type: tab, p_q: '', p_status: st, p_band: band || null, p_f: pf, p_limit: PART, p_offset: o })));
      for (const g of got) { if (g.error) partErr = g.error; else more.push(...((g.data as { rows: Row[] }).rows ?? [])); } }
    if (my !== seq.current) return; setLoading(false);
    if (error || partErr || !data) { setErr(error?.message.includes('NOT_ALLOWED') ? 'Your sign-in has ended. Tap your name at the top and enter your PIN again.' : 'Could not load the stock. Check the internet and try again.'); return; }   // keep the last list
    const d = data as { total: number; rows: Row[] }; setErr(null); if (more.length) d.rows = [...new Map([...d.rows, ...more].map((r) => [r.id, r])).values()];
    const key = memoKey(listKey, loose ? 0 : page); const was = memo.get(key);
    // keep the machine + run names already known while they are looked up again, and change nothing on screen if nothing changed
    const prev = new Map(((was?.rows ?? []) as Row[]).map((r) => [r.no, r]));
    const fresh = (d.rows ?? []).map((r) => { const o = prev.get(r.no); return o && (o.machine || o.run) ? { ...r, machine: o.machine, run: o.run } : r; });
    const same = !!was && was.total === (d.total ?? 0) && JSON.stringify(was.rows) === JSON.stringify(fresh);
    if (!same) { setRows(fresh); setTotal(d.total ?? 0); memo.set(key, { rows: fresh, total: d.total ?? 0 }); }
    // machine number and run name (the cycle it last grew in) as badges on every seed / block / chocolate (owner 10-12-2026)
    const nos = (d.rows ?? []).map((r) => r.no); if (!nos.length || loose) return;   // a loose piece takes its name from piece_codes, for the page that is drawn
    const { data: info } = await supabase().rpc('piece_label_info', { p_keys: nos });
    if (my !== seq.current || !info) return;
    const by = info as Record<string, { machine: string | null; run: string | null }>;
    const withM = (d.rows ?? []).map((r) => (by[r.no] ? { ...r, machine: by[r.no].machine, run: by[r.no].run } : r));
    if (JSON.stringify(withM) === JSON.stringify(memo.get(key)?.rows)) return;
    setRows(withM); memo.set(key, { rows: withM, total: d.total ?? 0 });
    if (plain && page === 0) { const first = { rows: withM, total: d.total ?? 0 }; memSet(`stock_first:${tab}`, first); kvSaveSoon({ [`stock_first:${tab}`]: first }); }
  }, [tab, searching, status, band, f, page, online, retry, loose]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {   // a list seen before shows at once (no blank wait), the fresh answer replaces it
    const m = tab === 'purchases' || tab === 'packets' ? null : memo.get(memoKey(listKey, loose ? 0 : page));
    if (m) { setRows(m.rows as Row[]); setTotal(m.total); setLoading(false); return; }
    if (!online || !plain || page || tab === 'moly' || tab === 'purchases' || tab === 'packets') return;
    let gone = false; const k = memoKey(listKey, page);
    void memLoad<{ rows: unknown[]; total: number }>(`stock_first:${tab}`).then((c) => { if (c && !gone && !memo.has(k)) { setRows(c.rows as Row[]); setTotal(c.total); } }).catch(() => {});
    return () => { gone = true; };
  }, [tab, status, band, f, page, loose]);
  useEffect(() => { const t = setTimeout(() => void load(), 250); return () => clearTimeout(t); }, [load]);
  const lastList = useRef(listKey);   // only when the list really changes: opening keeps the kept page
  useEffect(() => { if (listKey === lastList.current) return; lastList.current = listKey; setPage(0); setSel({}); }, [listKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  const wasSearch = useRef(searching);   // ticks belong to what is on screen: going into a search, or back, starts none
  useEffect(() => { if (wasSearch.current !== searching) { wasSearch.current = searching; setSel({}); } }, [searching]);

  if (!online && !rows.length && !purchases.length && !packets) return <p className="p-6">Stock needs internet.</p>;
  const selList = Object.values(sel); const typeOf = (r: Row): PieceType => r.kind ?? (ptab as PieceType); const selTypes = [...new Set(Object.values(sel).map((r) => r.kind ?? tab))]; const oneType = selTypes.length === 1 ? (selTypes[0] as PieceType) : null; const selCt = selList.reduce((n, r) => n + Number(r.weight ?? 0), 0); const view0 = f.view ?? ''; const ptab = tab === 'moly' || tab === 'purchases' || tab === 'packets' ? null : tab; const found = loose ? free.length : total; const nPkt = packets?.filter((p) => inPkt(p).length > 0).length;
  // a tab shows how many it has of what is picked: a data check, the status filter, else what is in stock
  const tile = ptab ? tileOf(ptab, status, view0) : null; const quick = VIEWS.find(([v]) => v === view0)?.[0];
  const countIn = (k: 'seed' | 'block' | 'chocolate') => (!tower ? sum?.totals[TOTALS[k]]?.available ?? '' : quick ? viewCount(tower, quick, k) : tabCount(tower, tile ?? 'ok', k));
  const show = (t: Tab, st: string, v: string) => { setMode(v ? 'all' : 'loose'); setTab(t); setRows([]); setTotal(0); setErr(null); setStatus(st); setBand(''); setF(v ? { view: v } : {}); setMeasures([]); setQ(''); };
  const fixed = () => { void zones.reload(); setFixing(false); setSel({}); masters.sum = undefined; memo.clear(); rangesMemo.clear(); setRetry((n) => n + 1); void reTower(); };
  const canBatch = (oneType === 'seed' || oneType === 'block') && !owner && can('floor.load_batch') && selList.every((r) => r.status === 'available');
  const canBuy = can('stock.purchase') && !owner;   // owner 19-12-2026: the owner only looks (no + Purchase)
  return (
    <Page title="Stock" sub="Seeds, blocks, chocolates and moly" wide
      action={canBuy ? <Button href="/purchase" ariaLabel="+ Purchase seeds / blocks / moly">+ Purchase</Button> : undefined}>
      {/* ONE search for all of stock, above the tabs (owner 02-01-2027): typing looks in every form at once, clearing brings the tabs back */}
      <div className="under-bar solid-bar sticky z-30 -mx-4 flex gap-2 px-4 py-2 lg:mx-0 lg:rounded-2xl lg:px-2">
        <input type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} className={`${input} min-w-0 flex-1`} placeholder="Find: PKT, run, B / S / CH, box, LJ / PJ, moly" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') setQ(normalizeScan(q)); }} />
      </div>
      {!searching && <StockZones data={zones.data} err={zones.err} running={tower ? `${tower.running}/${tower.machines} running` : null} boxes={board} mayOpenBoxes={mayBoxes(person, boot)} />}
      {!searching && <StockChecks data={tower} tab={ptab} view={view0} admin={admin || owner} onPick={show} />}
      {searching ? <StockSearch q={q} online={online} packets={packets} boxes={board} admin={admin} mayOpenBoxes={mayBoxes(person, boot)} sel={sel} setSel={setSel} view={view} setView={setView} reload={retry} /> : <>
      <Tabs wrap value={tab} onChange={(t) => { if (t === 'packets') return show(t, 'available', ''); const l = t !== 'moly' && t !== 'purchases' && tile ? listOf(tile, t) : null; setTab(t); setRows([]); setTotal(0); setErr(null); setStatus(l?.status ?? (quick ? 'all' : 'available')); setBand(''); setF(l?.view ? { view: l.view } : quick ? { view: quick } : {}); setMeasures([]); }} items={[
        ['packets', nPkt == null ? 'Packets' : `Packets ${nPkt}`], ['seed', `Seeds ${countIn('seed')}`], ['block', `Blocks ${countIn('block')}`],
        ['chocolate', `Chocolates ${countIn('chocolate')}`], ['moly', sum?.totals.molies ? <span key="moly" title="free / all molies">Moly {molyCount(sum.totals.molies)}<span className="sr-only"> free of all</span></span> : 'Moly'], ['purchases', 'Purchases']]} />
      {tab === 'chocolate' && canBuy && <Link href="/oldstock" className="press flex min-h-12 items-center justify-between rounded-2xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800">
        <span>+ Add old chocolate <span className="block text-xs font-normal text-slate-500">A chocolate from an earlier cycle that is not in the app yet</span></span><span aria-hidden>→</span></Link>}
      <div>
      {tab === 'purchases' ? (
        <ul className="divide-y divide-slate-100 rounded-2xl bg-white text-sm shadow-sm">
          {purchases.map((p) => <li key={p.id} className="flex flex-wrap justify-between gap-2 p-3"><span><b>{p.purchase_no}</b> · {p.kind} · {p.party?.name ?? ''}</span>
            <span className="text-slate-600">{p.purchase_date.split('-').reverse().join('-')} · {p.total_pcs} pcs{p.weight_ct ? ` · ${p.weight_ct} ct` : ''}{prices[p.id]?.total_value ? ` · ₹${prices[p.id].total_value}` : ''}</span>
            {/* owner 20-12-2026: a batch from this purchase's available pieces, ticked and ready for Auto-arrange */}
            {(p.kind === 'seed' || p.kind === 'block') && !owner && can('floor.load_batch') && lotCode(p.purchase_no) && <Link href={`/batches?make=1&pick=${lotCode(p.purchase_no)}`}
              className="flex min-h-11 w-full items-center font-semibold text-slate-900 underline">Make a batch from these {p.total_pcs} pieces →</Link>}</li>)}
          {!purchases.length && <li className="p-3 text-slate-500">No purchases in the new app yet (Kodllin purchases come with the history import).</li>}
        </ul>
      ) : (<>
        {(() => {
          const plainSearch = tab === 'moly' || tab === 'packets'; const MEAS = [['w', 'Carat', 'ct'], ['l', 'Length', 'mm'], ['d', 'Width', 'mm'], ['h', 'Height', 'mm']] as const;
          const toggle = (k: string) => setMeasures((ms) => { if (ms.includes(k)) { setF((x) => ({ ...x, [`${k}min`]: '', [`${k}max`]: '' })); return ms.filter((m) => m !== k); } return [...ms, k]; });
          const slider = (k: string, label: string, unit: string) => {
            const stops = (ranges[k] ?? []).filter((x): x is number => x != null).map(Number);
            if (!stops.length) return <p key={k} className="rounded-xl bg-slate-50 p-3 text-sm text-slate-500">No {label.toLowerCase()} values in this stock.</p>;
            return <RangeSlider key={k} label={label} unit={unit} stops={stops}
              from={f[`${k}min`] ?? ''} to={f[`${k}max`] ?? ''} onChange={(lo, hi) => setF((x) => ({ ...x, [`${k}min`]: lo, [`${k}max`]: hi }))} />;
          };
          const chips: [string, () => void][] = [
            ...(view0 ? [[view0 === 'away' ? 'At laser or polish' : VIEWS.find(([v]) => v === view0)?.[1] ?? view0, () => { setStatus('available'); setF((x) => ({ ...x, view: '' })); }] as [string, () => void]] : status !== 'available' ? [[`Status: ${status.replace('_', ' ')}`, () => setStatus('available')] as [string, () => void]] : []),
            ...(band ? [[`Size: ${bands.find((b) => b.id === band)?.label ?? ''}`, () => setBand('')] as [string, () => void]] : []),
            ...([['w', 'ct', 'Carat'], ['l', 'mm', 'L'], ['d', 'mm', 'W'], ['h', 'mm', 'H']] as const).filter(([k]) => f[`${k}min`] || f[`${k}max`])
              .map(([k, u, l]) => [`${l} ${f[`${k}min`] || '…'}–${f[`${k}max`] || '…'} ${u}`, () => setF((x) => ({ ...x, [`${k}min`]: '', [`${k}max`]: '' }))] as [string, () => void]),
            ...(f.color ? [[`Colour: ${colors.find((c) => c.id === f.color)?.code ?? ''}`, () => setF((x) => ({ ...x, color: '' }))] as [string, () => void]] : []),
          ];
          return (<>
            {!plainSearch && <div className="mb-2 flex justify-end"><button onClick={() => setShowF((x) => !x)} aria-expanded={showF} className={`h-11 shrink-0 rounded-xl px-4 font-semibold ${showF || chips.length ? 'ui-picked' : 'border border-slate-300 bg-white'}`}>
              Filters{chips.length ? ` (${chips.length})` : ''}</button></div>}
            {!plainSearch && chips.length > 0 && <div className="mb-2 flex flex-wrap gap-1.5">{chips.map(([l, clear]) => (
              <button key={l} onClick={clear} className="h-9 rounded-full bg-slate-500/10 px-3 text-sm font-medium text-slate-900" aria-label={`Remove filter ${l}`}>{l} ✕</button>))}
              <button onClick={() => { setStatus('available'); setBand(''); setF({}); setMeasures([]); }} className="h-9 px-2 text-sm text-slate-500 underline">Clear all</button></div>}
            {!plainSearch && showF && <section className="ui-reveal mb-3 grid grid-cols-1 gap-3 rounded-2xl bg-white p-3 shadow-sm sm:grid-cols-2" aria-label="Filters">
              <label className="text-sm font-medium">Status<select className={`${input} mt-1 w-full`} value={status} onChange={(e) => { setStatus(e.target.value); setF((x) => ({ ...x, view: '' })); }} aria-label="Status">{STATUSES[tab].map((x) => <option key={x} value={x}>{x.replace('_', ' ')}{countOf(sum, tab, x)}</option>)}</select></label>
              {(tab === 'seed' || tab === 'block') && <label className="text-sm font-medium">Size<select className={`${input} mt-1 w-full`} value={band} onChange={(e) => setBand(e.target.value)} aria-label="Size"><option value="">All sizes</option>{bands.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></label>}
              <div className="space-y-2 sm:col-span-2">
                <div className="text-sm font-medium">Filter by</div>
                <div className="flex flex-wrap gap-2">{MEAS.map(([k, label]) => { const on = measures.includes(k) || !!(f[`${k}min`] || f[`${k}max`]);
                  return <button key={k} onClick={() => toggle(k)} aria-pressed={on}
                    className={`h-10 rounded-full px-4 text-sm font-semibold ${on ? 'ui-picked' : 'bg-white text-slate-700 ring-1 ring-slate-300'}`}>{label}</button>; })}</div>
                {MEAS.filter(([k]) => measures.includes(k) || f[`${k}min`] || f[`${k}max`]).map(([k, label, unit]) => <div key={k}><div className="mb-1 text-sm font-semibold">{label}</div>{slider(k, label, unit)}</div>)}
              </div>
              {(tab === 'seed' || tab === 'block') && <label className="text-sm font-medium">Colour<select className={`${input} mt-1 w-full`} value={f.color ?? ''} onChange={(e) => setF((x) => ({ ...x, color: e.target.value }))} aria-label="Colour"><option value="">All</option>{colors.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</select></label>}
              <button onClick={() => setShowF(false)} className="h-12 rounded-xl btn-liquid font-semibold sm:col-span-2">Show {found} result{found === 1 ? '' : 's'}</button>
            </section>}
          </>);
        })()}
        {tab === 'packets' ? <PacketStock packets={packets} q="" /> : tab === 'moly' ? <MolyRegister q="" online={online} admin={admin} onChange={() => { masters.sum = undefined; setRetry((n) => n + 1); }} /> : <>
        {(err || !online) && <div role="alert" className="mb-2 flex items-center justify-between gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <span>{!online ? 'Offline: showing the last list.' : err}</span>
          {online && <button onClick={() => setRetry((x) => x + 1)} className="h-9 shrink-0 rounded-lg bg-amber-900 px-3 font-semibold text-white">Try again</button>}</div>}
        {(tab === 'seed' || tab === 'block') && <div className="mb-3"><Tabs value={mode} onChange={setMode} items={[['loose', 'Loose · in no packet'], ['all', 'All']]} /></div>}
        <div className="mb-2 flex items-center justify-between text-sm text-slate-600">
          <span aria-live="polite" className="flex items-center gap-2">
            {list.length > 0 && <input type="checkbox" className="h-6 w-6" aria-label="Select all shown" checked={list.every((r) => sel[r.id])}
              onChange={(e) => setSel((s) => { const n = { ...s }; for (const r of list) { if (e.target.checked) n[r.id] = { ...r, kind: tab as PieceType }; else delete n[r.id]; } return n; })} />}
            {loading && (!rows.length || loose) ? 'Loading…' : loose && !packets ? 'Checking the packets…' : loose ? <span>{free.length} loose{packets && rows.length > free.length ? ` · ${rows.length - free.length} in packets` : ''}{total > rows.length && online ? ` · newest ${rows.length} of ${total} looked at` : ''}</span> : `${total} found`}</span>
        </div>
        <PieceList list={list} type={tab as PieceType} sel={sel} setSel={setSel} seedOf={seedOf} pktOf={pktOf}
          empty={!list.length && !loading && !err ? (loose && rows.length ? 'Nothing loose: every piece here is in a packet.' : 'Nothing found.') : null} />
        {found > PAGE && <div className="mt-3 flex justify-between">
          <button disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="h-11 rounded-xl border border-slate-300 bg-white px-4 disabled:opacity-40">← Prev</button>
          <span className="self-center text-sm">Page {page + 1} / {Math.ceil(found / PAGE)}</span>
          <button disabled={(page + 1) * PAGE >= found} onClick={() => setPage((p) => p + 1)} className="h-11 rounded-xl border border-slate-300 bg-white px-4 disabled:opacity-40">Next →</button></div>}
      </>}</>)}
      </div>
      </>}
        {/* what can be done with the ticked pieces, always in reach (owner 24-12-2026) */}
        {selList.length > 0 && <div role="group" aria-label="Ticked pieces" className="kb-unstick solid-bar sticky bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] z-20 mt-3 space-y-2 rounded-2xl bg-white p-3 shadow-lg ring-1 ring-slate-900/10 lg:bottom-4">
          <div className="flex items-center justify-between gap-2"><p aria-live="polite" className="text-sm text-slate-700"><b className="text-base tabular-nums text-slate-900">{selList.length}</b> selected · <b className="tabular-nums text-slate-900">{selCt.toFixed(2)}</b> ct</p>
            <button type="button" onClick={() => setSel({})} className="press min-h-11 px-2 text-sm font-semibold text-slate-600 underline">Clear</button></div>
          <div className="flex flex-wrap gap-2">
            {canBatch && <button type="button" onClick={() => { keep('batch.pick', selList.map((r) => r.id)); router.push('/batches?make=1&pick=selected'); }} className="press min-h-12 flex-1 rounded-xl btn-liquid px-3 text-sm font-semibold">Make a batch</button>}
            <button type="button" onClick={() => openLabels(selList.map((r) => ({ no: r.no, barcode: r.barcode ?? null, line2: r.weight != null ? `${Number(r.weight)} ct` : '', code: shortCode(typeOf(r), r.barcode, r.no), weight: r.weight, pcs: typeOf(r) === 'chocolate' ? r.pieces ?? null : null, color: r.color ?? null, length: r.length, width: r.width, height: r.height })), router)} className="press min-h-12 flex-1 rounded-xl bg-white px-3 text-sm font-semibold text-slate-800 ring-1 ring-inset ring-slate-300">Print labels</button>
            {admin && oneType && <button type="button" onClick={() => setFixing(true)} className="press min-h-12 flex-1 rounded-xl bg-white px-3 text-sm font-semibold text-slate-800 ring-1 ring-inset ring-slate-300">Correct</button>}</div>
        </div>}
      {fixing && oneType && selList.length > 0 && <FixPieces type={oneType} rows={selList} hint={(r) => hintOf(r as Row)} close={() => setFixing(false)} done={fixed} />}
    </Page>
  );
}
