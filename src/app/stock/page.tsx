'use client';
import StockSearch, { pieceQuery, Purchases as FoundPurchases } from '@/components/StockSearch';
import StockFilters from '@/components/stock/StockFilters';
import { boxOfPieces, filterLines, filterPackets, onPhone } from '@/lib/stockFilter';
import { awayMap, inVault } from '@/lib/boxAway';
import { useLaser } from '@/lib/laser';
import { usePolish } from '@/lib/polish';
import { hintOf, PieceList, type PieceType, type Row, type Ticked } from '@/components/StockRows';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { openLabels } from '@/lib/labels';
import { shortCode } from '@/lib/shortcode';
import { normalizeScan } from '@/lib/shortcode';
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

type Tab = 'all' | 'packets' | 'seed' | 'block' | 'chocolate' | 'moly' | 'purchases';
interface Summary { seeds_by_band: { band: string; pcs: number; weight: number }[]; molies_by_type: { type: string; available: number; in_use: number; scrapped: number }[];
  totals: Record<string, Record<string, number> | null> }
const STATUSES: Record<Exclude<Tab, 'all' | 'purchases' | 'packets'>, string[]> = { seed: ['available', 'in_batch', 'on_hold', 'at_laser', 'at_polish', 'finished', 'issued', 'consumed', 'scrapped', 'all'],
  block: ['available', 'in_batch', 'on_hold', 'at_laser', 'at_polish', 'finished', 'issued', 'consumed', 'scrapped', 'all'], chocolate: ['available', 'in_machine', 'at_laser', 'consumed', 'completed', 'all'],
  moly: [] };
const TOTALS = { seed: 'seeds', block: 'blocks', chocolate: 'chocolates', moly: 'molies' } as const;
/** the count beside a status in the filter: " (25)" */
const countOf = (sum: Summary | null, tab: Exclude<Tab, 'all' | 'purchases' | 'packets'>, st: string) => { const n = sum?.totals[TOTALS[tab]]?.[st]; return n ? ` (${n})` : ''; };
const PAGE = 100;
const noCount = () => {};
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
  const [f, setF] = useKept<Record<string, string>>('stock.f', {});
  // owner 26-12-2026: packets first; Seeds and Blocks show what lies loose, or all with the packet of each. A data check or a search is always about all
  const [mode, setMode] = useKept<'loose' | 'all'>('stock.mode', 'loose');
  // 02-01-2027: one search bar and the form chips. Typing starts on "All" (every form at once); a chip then keeps to one form, filters included
  const searching = !!q.trim(); const [pick, setPick] = useState<Tab | null>(null); const at: Tab = searching ? pick ?? 'all' : tab;
  const [sStatus, setSStatus] = useState('all'); const [hits, setHits] = useState<Record<string, number>>({});
  useEffect(() => { if (!searching) { setPick(null); setSStatus('all'); setHits({}); } }, [searching]);
  const board = useBoxBoard() as Box[] | null; const packets = useMemo(() => board?.filter(isPkt) ?? null, [board]); const pktOf = useMemo(() => new Map((packets ?? []).flatMap((p) => inPkt(p).map((i) => [i.id, p.box_no] as const))), [packets]);
  useEffect(() => { if (new URLSearchParams(window.location.search).get('tab') === 'purchases') setTab('purchases'); }, [setTab]);   // from More
  const [ranges, setRanges] = useState<Record<string, (number | null)[] | null>>({});
  const [colors, setColors] = useState<{ id: string; code: string }[]>([]);
  const [bands, setBands] = useState<{ id: string; label: string }[]>([]); const loose = !searching && (at === 'seed' || at === 'block') && mode === 'loose'; const whole = loose || onPhone(f);
  const isForm = at === 'seed' || at === 'block' || at === 'chocolate'; const st = searching ? sStatus : status; const words = searching && isForm ? pieceQuery(q.trim(), at as PieceType) : '';
  const listKey = JSON.stringify([at, st, band, f, loose, words]);
  // owner 14-12-2026: coming Back from a piece the list must be there at once, as it was (no empty list, no reload flash)
  const plain = !searching && status === 'available' && !band && !Object.values(f).some(Boolean);
  const start = () => memo.get(memoKey(listKey, whole ? 0 : kept('stock.page', 0))) ?? (online && plain && !kept('stock.page', 0) ? memGet<{ rows: unknown[]; total: number }>(`stock_first:${at}`) : undefined);   // the plain first list also from the phone (owner 23-12-2026)
  const [rows, setRows] = useState<Row[]>(() => (start()?.rows ?? []) as Row[]);
  // seed badge on block / chocolate cards (owner 19-12-2026, PR #3): chocolates carry their seeds; blocks from the server
  const [page, setPage] = useKept('stock.page', 0);
  const { laser } = useLaser(); const { board: polish } = usePolish();
  const boxOf = useMemo(() => boxOfPieces(inVault(board ?? [], awayMap(laser, polish))), [board, laser, polish]);
  const free = whole ? filterLines(loose && packets ? rows.filter((r) => !pktOf.has(r.id)) : rows, f, boxOf) : rows; const list = whole ? free.slice(page * PAGE, (page + 1) * PAGE) : rows;   // what is drawn
  const seeds = useSeedState(at === 'block' ? list.map((r) => r.id) : []);
  const seedOf = (r: Row): boolean | undefined => (at === 'chocolate' ? true : at === 'block' ? seeds.get(r.id) : undefined);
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
  useEffect(() => { if (!isForm) return;
    const k = `${at}|${st}`; const hit = rangesMemo.get(k); if (hit) setRanges(hit.v);
    if (!online || (hit && Date.now() - hit.at < 60_000)) return;
    void supabase().rpc('stock_ranges', { p_type: at, p_status: st }).then(({ data, error }) => {
      const v = (data ?? {}) as Record<string, (number | null)[] | null>; setRanges(v); if (!error) rangesMemo.set(k, { v, at: Date.now() }); }); }, [online, at, st]);
  // Only the newest answer is shown (an older, slower one must not overwrite it), and a failed call says so
  // instead of showing "0 found" (owner 05-12-2026: stock sometimes showed 0 / nothing).
  const seq = useRef(0); const [err, setErr] = useState<string | null>(null); const [loading, setLoading] = useState(() => !memo.has(memoKey(listKey, whole ? 0 : page))); const [retry, setRetry] = useState(0);
  const load = useCallback(async () => {
    if (!online || (!isForm && (at !== 'purchases' || searching))) return;   // the others read their own list
    if (words === null) { setRows([]); setTotal(0); setLoading(false); return; }   // the words name another form
    if (whole && page && memo.has(memoKey(listKey, 0))) return;   // the whole list is here already
    const my = ++seq.current; setLoading(true);
    if (at === 'purchases') {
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
    const { data, error } = await supabase().rpc('stock_search_f', { p_type: at, p_q: words, p_status: st, p_band: band || null, p_f: pf, p_limit: whole ? PART : PAGE, p_offset: whole ? 0 : page * PAGE });
    // the parts after the first, two at a time
    const more: Row[] = []; let partErr = null; if (whole && !error) for (let from = PART, all = Math.min((data as { total: number }).total ?? 0, LOOSE_MAX); from < all && !partErr && my === seq.current; from += 2 * PART) {
      const got = await Promise.all([from, from + PART].filter((o) => o < all).map((o) => supabase().rpc('stock_search_f', { p_type: at, p_q: words, p_status: st, p_band: band || null, p_f: pf, p_limit: PART, p_offset: o })));
      for (const g of got) { if (g.error) partErr = g.error; else more.push(...((g.data as { rows: Row[] }).rows ?? [])); } }
    if (my !== seq.current) return; setLoading(false);
    if (error || partErr || !data) { setErr(error?.message.includes('NOT_ALLOWED') ? 'Your sign-in has ended. Tap your name at the top and enter your PIN again.' : 'Could not load the stock. Check the internet and try again.'); return; }   // keep the last list
    const d = data as { total: number; rows: Row[] }; setErr(null); if (more.length) d.rows = [...new Map([...d.rows, ...more].map((r) => [r.id, r])).values()];
    const key = memoKey(listKey, whole ? 0 : page); const was = memo.get(key);
    // keep the machine + run names already known while they are looked up again, and change nothing on screen if nothing changed
    const prev = new Map(((was?.rows ?? []) as Row[]).map((r) => [r.no, r]));
    const fresh = (d.rows ?? []).map((r) => { const o = prev.get(r.no); return o && (o.machine || o.run) ? { ...r, machine: o.machine, run: o.run } : r; });
    const same = !!was && was.total === (d.total ?? 0) && JSON.stringify(was.rows) === JSON.stringify(fresh);
    if (!same) { setRows(fresh); setTotal(d.total ?? 0); memo.set(key, { rows: fresh, total: d.total ?? 0 }); }
    // machine number and run name (the cycle it last grew in) as badges on every seed / block / chocolate (owner 10-12-2026)
    // a loose piece takes its name from piece_codes, for the page that is drawn; a machine pick or a run order needs every machine
    const nos = (d.rows ?? []).map((r) => r.no); if (!nos.length || (whole && !f.machine && f.sort !== 'run')) return;
    const by: Record<string, { machine: string | null; run: string | null }> = {};
    for (let i = 0; i < nos.length && my === seq.current; i += PART) { const { data: info } = await supabase().rpc('piece_label_info', { p_keys: nos.slice(i, i + PART) }); if (!info) return; Object.assign(by, info); }
    if (my !== seq.current) return;
    const withM = (d.rows ?? []).map((r) => (by[r.no] ? { ...r, machine: by[r.no].machine, run: by[r.no].run } : r));
    if (JSON.stringify(withM) === JSON.stringify(memo.get(key)?.rows)) return;
    setRows(withM); memo.set(key, { rows: withM, total: d.total ?? 0 });
    if (plain && page === 0) { const first = { rows: withM, total: d.total ?? 0 }; memSet(`stock_first:${at}`, first); kvSaveSoon({ [`stock_first:${at}`]: first }); }
  }, [at, searching, st, words, band, f, page, online, retry, loose]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {   // a list seen before shows at once (no blank wait), the fresh answer replaces it
    const m = isForm ? memo.get(memoKey(listKey, whole ? 0 : page)) : null;
    if (m) { setRows(m.rows as Row[]); setTotal(m.total); setLoading(false); return; }
    if (!online || !plain || page || !isForm) return;
    let gone = false; const k = memoKey(listKey, page);
    void memLoad<{ rows: unknown[]; total: number }>(`stock_first:${at}`).then((c) => { if (c && !gone && !memo.has(k)) { setRows(c.rows as Row[]); setTotal(c.total); } }).catch(() => {});
    return () => { gone = true; };
  }, [at, st, words, band, f, page, loose]);
  useEffect(() => { const t = setTimeout(() => void load(), 250); return () => clearTimeout(t); }, [load]);
  const lastList = useRef(listKey);   // only when the list really changes: opening keeps the kept page
  useEffect(() => { if (listKey === lastList.current) return; lastList.current = listKey; setPage(0); setSel({}); }, [listKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  const wasSearch = useRef(searching);   // ticks belong to what is on screen: going into a search, or back, starts none
  useEffect(() => { if (wasSearch.current !== searching) { wasSearch.current = searching; setSel({}); } }, [searching]);

  if (!online && !rows.length && !purchases.length && !packets) return <p className="p-6">Stock needs internet.</p>;
  const selList = Object.values(sel); const typeOf = (r: Row): PieceType => r.kind ?? (ptab as PieceType); const selTypes = [...new Set(Object.values(sel).map((r) => r.kind ?? at))]; const oneType = selTypes.length === 1 ? (selTypes[0] as PieceType) : null; const selCt = selList.reduce((n, r) => n + Number(r.weight ?? 0), 0); const view0 = f.view ?? ''; const ptab = isForm ? (at as 'seed' | 'block' | 'chocolate') : null; const found = whole ? free.length : total; const nPkt = packets?.filter((p) => inPkt(p).length > 0).length;
  // a tab shows how many it has of what is picked: a data check, the status filter, else what is in stock
  const tile = ptab ? tileOf(ptab, status, view0) : null; const quick = VIEWS.find(([v]) => v === view0)?.[0];
  const countIn = (k: 'seed' | 'block' | 'chocolate') => (!tower ? sum?.totals[TOTALS[k]]?.available ?? '' : quick ? viewCount(tower, quick, k) : tabCount(tower, tile ?? 'ok', k));
  const show = (t: Tab, to: string, v: string) => { setMode(v ? 'all' : 'loose'); setTab(t); setRows([]); setTotal(0); setErr(null); setStatus(to); setBand(''); setF(v ? { view: v } : {}); setQ(''); };
  const fixed = () => { void zones.reload(); setFixing(false); setSel({}); masters.sum = undefined; memo.clear(); rangesMemo.clear(); setRetry((n) => n + 1); void reTower(); };
  const canBatch = (oneType === 'seed' || oneType === 'block') && !owner && can('floor.load_batch') && selList.every((r) => r.status === 'available');
  const canBuy = can('stock.purchase') && !owner;   // owner 19-12-2026: the owner only looks (no + Purchase)
  const shownPackets = packets && filterPackets(packets, board ?? [], f);
  const label = (name: string, n: number | string | undefined | null) => (n == null || n === '' ? name : `${name} ${n}`);
  const nOf = (t: Tab, own?: number | string) => (searching ? hits[t] : own);
  const chips: [Tab, React.ReactNode][] = [['all', 'All'], ['packets', label('Packets', nOf('packets', nPkt))], ['chocolate', label('Chocolates', nOf('chocolate', countIn('chocolate')))],
    ['block', label('Blocks', nOf('block', countIn('block')))], ['seed', label('Seeds', nOf('seed', countIn('seed')))],
    ['moly', !searching && sum?.totals.molies ? <span key="moly" title="free / all molies">Moly {molyCount(sum.totals.molies)}<span className="sr-only"> free of all</span></span> : label('Moly', nOf('moly'))],
    ['purchases', label('Purchases', nOf('purchases'))]];
  return (
    <Page title="Stock" sub="Seeds, blocks, chocolates and moly" wide
      action={canBuy ? <Button href="/purchase" ariaLabel="+ Purchase seeds / blocks / moly">+ Purchase</Button> : undefined}>
      {/* ONE search for all of stock, above the tabs (owner 02-01-2027): typing looks in every form at once, clearing brings the tabs back */}
      <div className="under-bar solid-bar sticky z-30 -mx-4 flex gap-2 px-4 py-2 lg:mx-0 lg:rounded-2xl lg:px-2">
        <input type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} className={`${input} min-w-0 flex-1`} placeholder="Find: PKT, run, B / S / CH, box, LJ / PJ, moly" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') setQ(normalizeScan(q)); }} />
      </div>
      {!searching && <StockZones data={zones.data} err={zones.err} running={tower ? `${tower.running}/${tower.machines} running` : null} boxes={board} mayOpenBoxes={mayBoxes(person, boot)} />}
      {!searching && <StockChecks data={tower} tab={ptab} view={view0} admin={admin || owner} onPick={show} />}
      {/* the form chips: with something typed each says how many it found */}
      <Tabs value={at} onChange={(t) => { setSel({}); if (searching) { setPick(t); setF({}); setBand(''); setRows([]); setTotal(0); return; } if (t === 'packets' || t === 'all') return show(t, 'available', ''); const l = t !== 'moly' && t !== 'purchases' && tile ? listOf(tile, t) : null; setTab(t); setRows([]); setTotal(0); setErr(null); setStatus(l?.status ?? (quick ? 'all' : 'available')); setBand(''); setF(l?.view ? { view: l.view } : quick ? { view: quick } : {}); }} items={chips} />
      {(isForm || at === 'packets') && <StockFilters tab={at} status={st} setStatus={(v) => { if (searching) setSStatus(v); else setStatus(v); setF((x) => ({ ...x, view: '' })); }} statuses={ptab ? STATUSES[ptab] : []} countOf={(x) => (ptab ? countOf(sum, ptab, x) : '')}
        band={band} setBand={setBand} bands={bands} colors={colors} f={f} setF={setF} ranges={ranges} boxes={(board ?? []).filter((b) => !isPkt(b) && /^BOX-[1-5]$/.test(b.box_no))} results={at === 'packets' ? shownPackets?.filter((p) => inPkt(p).length > 0).length ?? 0 : found}
        clear={() => { setStatus('available'); setSStatus('all'); setBand(''); setF({}); }} />}
      {searching && <div className={at === 'all' ? '' : 'hidden'}><StockSearch q={q} online={online} packets={packets} boxes={board} admin={admin} mayOpenBoxes={mayBoxes(person, boot)} sel={at === 'all' ? sel : {}} setSel={setSel} view={view} setView={setView} reload={retry} onCounts={setHits} /></div>}
      {!searching && at === 'all' && <StockSearch q="" every online={online} packets={packets} boxes={board} admin={admin} mayOpenBoxes={mayBoxes(person, boot)} sel={sel} setSel={setSel} view={view} setView={setView} reload={retry} />}
      {at !== 'all' && <>
      {at === 'chocolate' && !searching && canBuy && <Link href="/oldstock" className="press flex min-h-12 items-center justify-between rounded-2xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800">
        <span>+ Add old chocolate <span className="block text-xs font-normal text-slate-500">A chocolate from an earlier cycle that is not in the app yet</span></span><span aria-hidden>→</span></Link>}
      <div>
      {at === 'purchases' && searching ? <FoundPurchases q={q.trim()} online={online} onCount={noCount} /> : at === 'purchases' ? (
        <ul className="divide-y divide-slate-100 rounded-2xl bg-white text-sm shadow-sm">
          {purchases.map((p) => <li key={p.id} className="flex flex-wrap justify-between gap-2 p-3"><span><b>{p.purchase_no}</b> · {p.kind} · {p.party?.name ?? ''}</span>
            <span className="text-slate-600">{p.purchase_date.split('-').reverse().join('-')} · {p.total_pcs} pcs{p.weight_ct ? ` · ${p.weight_ct} ct` : ''}{prices[p.id]?.total_value ? ` · ₹${prices[p.id].total_value}` : ''}</span>
            {/* owner 20-12-2026: a batch from this purchase's available pieces, ticked and ready for Auto-arrange */}
            {(p.kind === 'seed' || p.kind === 'block') && !owner && can('floor.load_batch') && lotCode(p.purchase_no) && <Link href={`/batches?make=1&pick=${lotCode(p.purchase_no)}`}
              className="flex min-h-11 w-full items-center font-semibold text-slate-900 underline">Make a batch from these {p.total_pcs} pieces →</Link>}</li>)}
          {!purchases.length && <li className="p-3 text-slate-500">No purchases in the new app yet (Kodllin purchases come with the history import).</li>}
        </ul>
      ) : (<>
        {at === 'packets' ? <PacketStock packets={shownPackets} q={q.trim()} /> : at === 'moly' ? <MolyRegister q={q.trim()} online={online} admin={admin} onChange={() => { masters.sum = undefined; setRetry((n) => n + 1); }} /> : <>
        {(err || !online) && <div role="alert" className="mb-2 flex items-center justify-between gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <span>{!online ? 'Offline: showing the last list.' : err}</span>
          {online && <button onClick={() => setRetry((x) => x + 1)} className="h-9 shrink-0 rounded-lg bg-amber-900 px-3 font-semibold text-white">Try again</button>}</div>}
        {!searching && (at === 'seed' || at === 'block') && <div className="mb-3"><Tabs value={mode} onChange={setMode} items={[['loose', 'Loose · in no packet'], ['all', 'All']]} /></div>}
        <div className="mb-2 flex items-center justify-between text-sm text-slate-600">
          <span aria-live="polite" className="flex items-center gap-2">
            {list.length > 0 && <input type="checkbox" className="h-6 w-6" aria-label="Select all shown" checked={list.every((r) => sel[r.id])}
              onChange={(e) => setSel((s) => { const n = { ...s }; for (const r of list) { if (e.target.checked) n[r.id] = { ...r, kind: at as PieceType }; else delete n[r.id]; } return n; })} />}
            {loading && (!rows.length || whole) ? 'Loading…' : loose && !packets ? 'Checking the packets…' : loose ? <span>{free.length} loose{packets && rows.length > free.length ? ` · ${rows.length - free.length} in packets` : ''}{total > rows.length && online ? ` · newest ${rows.length} of ${total} looked at` : ''}</span> : whole ? `${free.length} found${total > rows.length && online ? ` · newest ${rows.length} of ${total} looked at` : ''}` : `${total} found`}</span>
        </div>
        <PieceList list={list} type={at as PieceType} sel={sel} setSel={setSel} seedOf={seedOf} pktOf={pktOf}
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
