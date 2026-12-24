'use client';
import { PeCode } from '@/components/PeCode';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { openLabels } from '@/lib/labels';
import { shortCode } from '@/lib/shortcode';
import { normalizeScan } from '@/lib/shortcode';
import RangeSlider from '@/components/RangeSlider';
import RevealText from '@/components/RevealText';
import StockZones from '@/components/StockZones';
import { PhotoCard, PhotoGrid, useListView, ViewToggle } from '@/components/Thumb';
import { isOwner } from '@/lib/desk';
import { Button, Page, Pill, SeedBadge, Tabs } from '@/components/ui';
import { useSeedState } from '@/lib/seedState';
import { kept, useKept } from '@/lib/keep';
import { diameter, isFlat, kindName, serial, thickness, type Moly } from '@/lib/moly';
import { holdPlace } from '@/lib/hold';
import { useSession } from '@/lib/session';
import { lotCode } from '@/lib/pieceSearch';
import { kvSaveSoon, memGet, memLoad, memSet } from '@/lib/db';
import { sawRow } from '@/lib/pieceSeen';
import { supabase } from '@/lib/supabase';
import { splitShortcut } from '@/lib/peCode';

type Tab = 'seed' | 'block' | 'chocolate' | 'moly' | 'purchases';
interface Row { id: string; no: string; barcode?: string | null; status: string; weight?: number; length?: number; width?: number; height?: number; band?: string; color?: string; stress?: string; batch?: string; type?: string; pieces?: number;
  lot?: string | null; grade?: string | null; party?: string | null; bought?: string | null; since?: string | null; from_seed?: string | null; grown?: number; first_weight?: number | null;
  last?: { type: string; at: string } | null; where?: Where | null; machine?: string | null; run?: string | null }
/** where a piece is right now and with whom (owner 10-12-2026): open laser / polish job, owner issue, or the batch and machine */
/** 0165: k 'hold' = in the hold box; job = its batch, who = the machine, the reason in its own field */
interface Where { k: 'laser' | 'polish' | 'issued' | 'batch' | 'hold'; job?: string | null; who?: string | null; at?: string | null; reason?: string | null; decision?: string | null }
function whereText(w: Where): string {
  if (w.k === 'hold') return `On hold · ${holdPlace(w)}`;
  const head = w.k === 'laser' ? 'At laser' : w.k === 'polish' ? 'At polish' : w.k === 'issued' ? 'Issued' : w.who ? `In ${w.who}` : 'In batch';
  const rest = w.k === 'batch' ? [w.job, !w.who && 'waiting'] : [w.who && (w.k === 'issued' ? `to ${w.who}` : w.who), w.job];
  return [head, ...rest].filter(Boolean).join(' · ');
}
const num = (v: number | null | undefined, d = 2) => (v == null ? '—' : String(Number(Number(v).toFixed(d))));

/** what the row itself knows of its name, until piece_codes answers */
const hintOf = (r: Row) => ({ machine: r.machine, run: r.run, size: Math.max(Number(r.length) || 0, Number(r.width) || 0) || null });
/** One stock line, kept simple (owner 10-12-2026: "simple, easily understandable, good looking"): batch name (machine · run),
 *  code and carat on the first line; height, pieces and size as plain text on the second; where it is only when not in stock. */
function PieceRow({ r, tab, seed }: { r: Row; tab: 'seed' | 'block' | 'chocolate'; seed?: boolean }) {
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
        {r.where?.k === 'hold' ? <span className="shrink-0"><Pill tone="amber">{away}</Pill></span> : away && <span className="shrink-0 text-xs font-medium text-sky-800">{away}</span>}
        {seed != null && <span className="shrink-0"><SeedBadge attached={seed} /></span>}
      </span>
      <span className="mt-0.5 flex flex-wrap items-baseline gap-x-3 text-sm text-slate-600">
        {specs}
        {r.where?.k === 'hold' && r.where.reason && <span className="font-medium text-amber-900">{r.where.reason}</span>}
        {code !== r.no && !/^(CH_|[BS])\d/.test(r.no) && <span className="min-w-0 max-w-full"><RevealText className="text-xs text-slate-500">{r.no}</RevealText></span>}
      </span>
    </span>);
}
/** one moly, read from its number (owner 10-12-2026): kind / diameter / full thickness / ring / groove depth(groove diameter) / no.
 *  "G/64/4/G/0.5(G50)/0003" = groove moly, Ø 64 mm, 4 mm thick, groove 0.5 mm deep with a Ø 50 mm grooved part, no. 3 */
function MolyRow({ r }: { r: Row }) {
  const m = { id: r.id, moly_no: r.no, code: r.type ?? null } as unknown as Moly;   // sizes are read from the moly number
  const flat = isFlat(m); const sn = serial(m);
  const gm = r.no.split('/')[4]?.match(/([\d.]+)\s*\(\s*G\s*([\d.]+)\s*\)/i);
  return (
    <span className="block min-w-0">
      <span className="flex items-center gap-2">
        <b className="min-w-0 flex-1 truncate text-slate-900">{kindName(m)}{sn ? ` · No. ${sn}` : ''}</b>
        {r.status !== 'available' && <span className="text-xs font-medium text-slate-500">{r.status.replace(/_/g, ' ')}</span>}
        <span className="shrink-0 text-lg font-bold tabular-nums text-slate-900">Ø {num(diameter(m))}<span className="ml-0.5 text-xs font-medium text-slate-500">mm</span></span>
      </span>
      <span className="mt-0.5 flex flex-wrap items-baseline gap-x-3 text-sm text-slate-600">
        <span>Thickness <b className="tabular-nums text-slate-900">{num(thickness(m))}</b> mm</span>
        {!flat && gm && <span>Groove Ø <b className="tabular-nums text-slate-900">{num(Number(gm[2]))}</b> · depth <b className="tabular-nums text-slate-900">{num(Number(gm[1]))}</b> mm</span>}
      </span>
    </span>);
}
interface Summary { seeds_by_band: { band: string; pcs: number; weight: number }[]; molies_by_type: { type: string; available: number; in_use: number; scrapped: number }[];
  totals: Record<string, Record<string, number> | null> }
const STATUSES: Record<Exclude<Tab, 'purchases'>, string[]> = { seed: ['available', 'in_batch', 'on_hold', 'at_laser', 'at_polish', 'finished', 'issued', 'consumed', 'scrapped', 'all'],
  block: ['available', 'in_batch', 'on_hold', 'at_laser', 'at_polish', 'finished', 'issued', 'consumed', 'scrapped', 'all'], chocolate: ['available', 'in_machine', 'at_laser', 'consumed', 'completed', 'all'],
  moly: ['available', 'in_use', 'scrapped', 'all'] };
const TOTALS = { seed: 'seeds', block: 'blocks', chocolate: 'chocolates', moly: 'molies' } as const;
/** the count beside a status in the filter: " (25)" */
const countOf = (sum: Summary | null, tab: Exclude<Tab, 'purchases'>, st: string) => { const n = sum?.totals[TOTALS[tab]]?.[st]; return n ? ` (${n})` : ''; };
const PAGE = 100;
// the last answer for each list (tab, search, filters) is shown at once when that list opens again, then refreshed
// quietly in the background (owner 09-12-2026: "everything loads fast"); kept until the app is closed
const memo = new Map<string, { rows: unknown[]; total: number }>();
const memoKey = (list: string, page: number) => `${list}|${page}`;
const rangesMemo = new Map<string, { v: Record<string, (number | null)[] | null>; at: number }>();
const masters: { bands?: { id: string; label: string }[]; colors?: { id: string; code: string }[]; mtypes?: { id: string; code: string }[]; sum?: { v: unknown; at: number } } = {};
const input = 'h-12 rounded-xl border border-slate-300 bg-white px-3';

export default function Stock() {
  const { online, can, person, boot } = useSession(); const owner = isOwner(person, boot); const router = useRouter();
  // the list, search, filters and page come back as they were after opening a piece (owner 14-12-2026)
  const [tab, setTab] = useKept<Tab>('stock.tab', 'seed'); const [q, setQ] = useKept('stock.q', ''); const [status, setStatus] = useKept('stock.status', 'available'); const [band, setBand] = useKept('stock.band', '');
  const [f, setF] = useKept<Record<string, string>>('stock.f', {}); const [showF, setShowF] = useState(false);
  // owner 02-12-2026: pick a measure first (carat, length, …), then a from–to slider appears for just that one
  const [measures, setMeasures] = useState<string[]>([]); const [ranges, setRanges] = useState<Record<string, (number | null)[] | null>>({});
  const [colors, setColors] = useState<{ id: string; code: string }[]>([]); const [mtypes, setMtypes] = useState<{ id: string; code: string }[]>([]);
  const [bands, setBands] = useState<{ id: string; label: string }[]>([]); const listKey = JSON.stringify([tab, q.trim(), status, band, f]);
  // owner 14-12-2026: coming Back from a piece the list must be there at once, as it was (no empty list, no reload flash)
  const plain = !q.trim() && status === 'available' && !band && !Object.values(f).some(Boolean);
  const start = () => memo.get(memoKey(listKey, kept('stock.page', 0))) ?? (online && plain && !kept('stock.page', 0) ? memGet<{ rows: unknown[]; total: number }>(`stock_first:${tab}`) : undefined);   // the plain first list also from the phone (owner 23-12-2026)
  const [rows, setRows] = useState<Row[]>(() => (start()?.rows ?? []) as Row[]);
  // seed badge on block / chocolate cards (owner 19-12-2026, PR #3): chocolates carry their seeds; blocks from the server
  const seeds = useSeedState(tab === 'block' ? rows.map((r) => r.id) : []);
  const seedOf = (r: Row): boolean | undefined => (tab === 'chocolate' ? true : tab === 'block' ? seeds.get(r.id) : undefined);
  const [total, setTotal] = useState(() => start()?.total ?? 0);
  const [view, setView] = useListView('stock');   // [ List | Photos ] (owner 16-12-2026), remembered on this phone
  const searching = tab !== 'moly' && !!q.trim();   // owner 19-12-2026: plain text list by default; photos only while searching
  const [page, setPage] = useKept('stock.page', 0); const [sel, setSel] = useState<Record<string, Row>>({}); const [sum, setSum] = useState<Summary | null>(() => (masters.sum?.v as Summary) ?? memGet<Summary>('stock_sum') ?? null);
  const [purchases, setPurchases] = useState<{ id: string; purchase_no: string; purchase_date: string; kind: string; total_pcs: number; weight_ct: number | null; total_value: number | null; party: { name: string } | null }[]>([]);

  useEffect(() => {
    // the fixed lists (sizes, colours, moly types) are read once per app session, the counts at most every 30 s (owner 09-12-2026: little load on the server)
    if (masters.bands) { setBands(masters.bands); setColors(masters.colors ?? []); setMtypes(masters.mtypes ?? []); }
    if (masters.sum) setSum(masters.sum.v as Summary);
    if (!online) return;
    const getSum = (n: number) => void supabase().rpc('stock_summary').then(({ data, error }) => { if (data && !error) { setSum(data as Summary); masters.sum = { v: data, at: Date.now() }; memSet('stock_sum', data); kvSaveSoon({ stock_sum: data }); } else if (n < 2) setTimeout(() => getSum(n + 1), 2000); });
    if (!masters.sum || Date.now() - masters.sum.at > 30_000) getSum(0);
    if (masters.bands) return;
    void Promise.all([supabase().from('size_bands').select('id, label').eq('active', true).order('label'), supabase().from('colors').select('id, code').order('sort_order'),
      supabase().from('moly_types').select('id, code').eq('active', true).order('code')]).then(([b, c, m]) => {
      setBands(b.data ?? []); setColors(c.data ?? []); setMtypes(m.data ?? []);
      if (!b.error && !c.error && !m.error) Object.assign(masters, { bands: b.data ?? [], colors: c.data ?? [], mtypes: m.data ?? [] });
    }); }, [online]);
  useEffect(() => { if (tab === 'moly' || tab === 'purchases') return;
    const k = `${tab}|${status}`; const hit = rangesMemo.get(k); if (hit) setRanges(hit.v);
    if (!online || (hit && Date.now() - hit.at < 60_000)) return;
    void supabase().rpc('stock_ranges', { p_type: tab, p_status: status }).then(({ data, error }) => {
      const v = (data ?? {}) as Record<string, (number | null)[] | null>; setRanges(v); if (!error) rangesMemo.set(k, { v, at: Date.now() }); }); }, [online, tab, status]);
  // Only the newest answer is shown (an older, slower one must not overwrite it), and a failed call says so
  // instead of showing "0 found" (owner 05-12-2026: stock sometimes showed 0 / nothing).
  const seq = useRef(0); const [err, setErr] = useState<string | null>(null); const [loading, setLoading] = useState(() => !memo.has(memoKey(listKey, page))); const [retry, setRetry] = useState(0);
  const load = useCallback(async () => {
    if (!online) return;
    const my = ++seq.current; setLoading(true);
    if (tab === 'purchases') {
      const { data, error } = await supabase().from('purchases').select('id, purchase_no, purchase_date, kind, total_pcs, weight_ct, total_value, party:parties(name)').order('created_at', { ascending: false }).limit(100);
      if (my !== seq.current) return; setLoading(false);
      if (error) { setErr(error.message); return; }
      setErr(null); setPurchases((data ?? []) as unknown as typeof purchases); return;
    }
    const num = (k: string) => (f[k] !== undefined && f[k] !== '' && !Number.isNaN(Number(f[k])) ? Number(f[k]) : null);
    const pf = { wmin: num('wmin'), wmax: num('wmax'), lmin: num('lmin'), lmax: num('lmax'), dmin: num('dmin'), dmax: num('dmax'), hmin: num('hmin'), hmax: num('hmax'),
      color: f.color || null, moly_type: f.moly_type || null };
    // owner 10-12-2026 "after issuing C1074 I could not print it from Stock": a typed number is looked up in every status
    // (an issued chocolate is "at laser", not "available"), and the label code C1074 means chocolate CH_1074
    // prefix shortcuts (owner 19-12-2026, PR #3): "ch …" chocolates, "s10 / s20 / s08 / sr …" seeds; the prefix itself is not searched
    const sc = splitShortcut(q); const want: Tab | null = sc.tag === 'ch' ? 'chocolate' : sc.tag === 'b' || sc.tag === 'fin' ? 'block' : sc.tag && /^s/.test(sc.tag) ? 'seed' : null;
    if (want && want !== tab) { setTab(want); return; }
    // a whole code (B · PE04-DEC01 · 07, S10-0123) goes to the server as it is (0158); "ch 1062", "s10 pe04" search the rest as before
    const whole = /\bPE\d+\s*[-·/ ]\s*\S/i.test(sc.rest) || /^s\d{1,2}\s*-\s*\d{3,}$/i.test(q.trim());
    const raw = want && !whole ? sc.rest : q.trim();
    const qq = tab === 'chocolate' ? raw.replace(/^c(\d+)$/i, 'CH_$1') : raw;
    const st = qq && status === 'available' ? 'all' : status;
    const { data, error } = await supabase().rpc('stock_search_f', { p_type: tab, p_q: qq, p_status: st, p_band: band || null, p_f: pf, p_limit: PAGE, p_offset: page * PAGE });
    if (my !== seq.current) return; setLoading(false);
    if (error || !data) { setErr(error?.message.includes('NOT_ALLOWED') ? 'Your sign-in has ended. Tap your name at the top and enter your PIN again.' : 'Could not load the stock. Check the internet and try again.'); return; }   // keep the last list
    const d = data as { total: number; rows: Row[] }; setErr(null);
    const key = memoKey(listKey, page); const was = memo.get(key);
    // keep the machine + run names already known while they are looked up again, and change nothing on screen if nothing changed
    const prev = new Map(((was?.rows ?? []) as Row[]).map((r) => [r.no, r]));
    const fresh = (d.rows ?? []).map((r) => { const o = prev.get(r.no); return o && (o.machine || o.run) ? { ...r, machine: o.machine, run: o.run } : r; });
    const same = !!was && was.total === (d.total ?? 0) && JSON.stringify(was.rows) === JSON.stringify(fresh);
    if (!same) { setRows(fresh); setTotal(d.total ?? 0); memo.set(key, { rows: fresh, total: d.total ?? 0 }); }
    // machine number and run name (the cycle it last grew in) as badges on every seed / block / chocolate (owner 10-12-2026)
    const nos = (d.rows ?? []).map((r) => r.no); if (tab === 'moly' || !nos.length) return;
    const { data: info } = await supabase().rpc('piece_label_info', { p_keys: nos });
    if (my !== seq.current || !info) return;
    const by = info as Record<string, { machine: string | null; run: string | null }>;
    const withM = (d.rows ?? []).map((r) => (by[r.no] ? { ...r, machine: by[r.no].machine, run: by[r.no].run } : r));
    if (JSON.stringify(withM) === JSON.stringify(memo.get(key)?.rows)) return;
    setRows(withM); memo.set(key, { rows: withM, total: d.total ?? 0 });
    if (plain && page === 0) { const first = { rows: withM, total: d.total ?? 0 }; memSet(`stock_first:${tab}`, first); kvSaveSoon({ [`stock_first:${tab}`]: first }); }
  }, [tab, q, status, band, f, page, online, retry]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {   // a list seen before shows at once (no blank wait), the fresh answer replaces it
    const m = tab === 'purchases' ? null : memo.get(memoKey(listKey, page));
    if (m) { setRows(m.rows as Row[]); setTotal(m.total); setLoading(false); return; }
    if (!online || !plain || page || tab === 'moly' || tab === 'purchases') return;
    let gone = false; const k = memoKey(listKey, page);
    void memLoad<{ rows: unknown[]; total: number }>(`stock_first:${tab}`).then((c) => { if (c && !gone && !memo.has(k)) { setRows(c.rows as Row[]); setTotal(c.total); } }).catch(() => {});
    return () => { gone = true; };
  }, [tab, q, status, band, f, page]);
  useEffect(() => { const t = setTimeout(() => void load(), 250); return () => clearTimeout(t); }, [load]);
  const lastList = useRef(JSON.stringify([tab, q, status, band, f]));   // only when the list really changes: opening keeps the kept page
  useEffect(() => { const k = JSON.stringify([tab, q, status, band, f]); if (k === lastList.current) return; lastList.current = k; setPage(0); setSel({}); }, [tab, q, status, band, f]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!online && !rows.length && !purchases.length) return <p className="p-6">Stock needs internet.</p>;
  const selList = Object.values(sel);
  const canBuy = can('stock.purchase') && !owner;   // owner 19-12-2026: the owner only looks (no + Purchase)
  return (
    <Page title="Stock" sub="Seeds, blocks, chocolates and moly" wide
      action={canBuy ? <Button href="/purchase" ariaLabel="+ Purchase seeds / blocks / moly">+ Purchase</Button> : undefined}>
      {!q.trim() && <StockZones />}
      <Tabs value={tab} onChange={(t) => { setTab(t); setRows([]); setTotal(0); setErr(null); setStatus('available'); setBand(''); setF({}); setMeasures([]); }} items={[
        ['seed', `Seeds ${sum?.totals.seeds?.available ?? ''}`], ['block', `Blocks ${sum?.totals.blocks?.available ?? ''}`],
        ['chocolate', `Chocolates ${sum?.totals.chocolates?.available ?? ''}`], ['moly', `Moly ${sum?.totals.molies?.available ?? ''}`], ['purchases', 'Purchases']]} />
      {tab === 'chocolate' && canBuy && <Link href="/oldstock" className="press flex min-h-12 items-center justify-between rounded-2xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800">
        <span>+ Add old chocolate <span className="block text-xs font-normal text-slate-500">A chocolate from an earlier cycle that is not in the app yet</span></span><span aria-hidden>→</span></Link>}
      <div>
      {tab === 'purchases' ? (
        <ul className="divide-y divide-slate-100 rounded-2xl bg-white text-sm shadow-sm">
          {purchases.map((p) => <li key={p.id} className="flex flex-wrap justify-between gap-2 p-3"><span><b>{p.purchase_no}</b> · {p.kind} · {p.party?.name ?? ''}</span>
            <span className="text-slate-600">{p.purchase_date.split('-').reverse().join('-')} · {p.total_pcs} pcs{p.weight_ct ? ` · ${p.weight_ct} ct` : ''}{p.total_value ? ` · ₹${p.total_value}` : ''}</span>
            {/* owner 20-12-2026: a batch from this purchase's available pieces, ticked and ready for Auto-arrange */}
            {(p.kind === 'seed' || p.kind === 'block') && !owner && can('floor.load_batch') && lotCode(p.purchase_no) && <Link href={`/batches?make=1&pick=${lotCode(p.purchase_no)}`}
              className="flex min-h-11 w-full items-center font-semibold text-sky-700 underline">Make a batch from these {p.total_pcs} pieces →</Link>}</li>)}
          {!purchases.length && <li className="p-3 text-slate-500">No purchases in the new app yet (Kodllin purchases come with the history import).</li>}
        </ul>
      ) : (<>
        {(() => {
          const pieces = tab !== 'moly';
          const MEAS = [['w', 'Carat', 'ct'], ['l', 'Length', 'mm'], ['d', 'Width', 'mm'], ['h', 'Height', 'mm']] as const;
          const toggle = (k: string) => setMeasures((ms) => { if (ms.includes(k)) { setF((x) => ({ ...x, [`${k}min`]: '', [`${k}max`]: '' })); return ms.filter((m) => m !== k); } return [...ms, k]; });
          const slider = (k: string, label: string, unit: string) => {
            const stops = (ranges[k] ?? []).filter((x): x is number => x != null).map(Number);
            if (!stops.length) return <p key={k} className="rounded-xl bg-slate-50 p-3 text-sm text-slate-500">No {label.toLowerCase()} values in this stock.</p>;
            return <RangeSlider key={k} label={label} unit={unit} stops={stops}
              from={f[`${k}min`] ?? ''} to={f[`${k}max`] ?? ''} onChange={(lo, hi) => setF((x) => ({ ...x, [`${k}min`]: lo, [`${k}max`]: hi }))} />;
          };
          const chips: [string, () => void][] = [
            ...(status !== 'available' ? [[`Status: ${status.replace('_', ' ')}`, () => setStatus('available')] as [string, () => void]] : []),
            ...(band ? [[`Size: ${bands.find((b) => b.id === band)?.label ?? ''}`, () => setBand('')] as [string, () => void]] : []),
            ...([['w', 'ct', 'Carat'], ['l', 'mm', 'L'], ['d', 'mm', 'W'], ['h', 'mm', 'H']] as const).filter(([k]) => f[`${k}min`] || f[`${k}max`])
              .map(([k, u, l]) => [`${l} ${f[`${k}min`] || '…'}–${f[`${k}max`] || '…'} ${u}`, () => setF((x) => ({ ...x, [`${k}min`]: '', [`${k}max`]: '' }))] as [string, () => void]),
            ...(f.color ? [[`Colour: ${colors.find((c) => c.id === f.color)?.code ?? ''}`, () => setF((x) => ({ ...x, color: '' }))] as [string, () => void]] : []),
            ...(f.moly_type ? [[`Type: ${mtypes.find((c) => c.id === f.moly_type)?.code ?? ''}`, () => setF((x) => ({ ...x, moly_type: '' }))] as [string, () => void]] : []),
          ];
          return (<>
            <div className="under-bar solid-bar sticky z-30 -mx-4 mb-2 flex gap-2 px-4 py-2 lg:mx-0 lg:rounded-2xl lg:px-2">
              <input className={`${input} min-w-0 flex-1`} placeholder={tab === "moly" ? "Search" : "No., carat or size (212.35, 4.6, 200-250)"} aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') setQ(normalizeScan(q)); }} />
              <button onClick={() => setShowF((x) => !x)} aria-expanded={showF} className={`h-12 shrink-0 rounded-xl px-4 font-semibold ${showF || chips.length ? 'bg-slate-900 text-white' : 'border border-slate-300 bg-white'}`}>
                Filters{chips.length ? ` (${chips.length})` : ''}</button>
            </div>
            {chips.length > 0 && <div className="mb-2 flex flex-wrap gap-1.5">{chips.map(([l, clear]) => (
              <button key={l} onClick={clear} className="h-9 rounded-full bg-sky-100 px-3 text-sm font-medium text-sky-900" aria-label={`Remove filter ${l}`}>{l} ✕</button>))}
              <button onClick={() => { setStatus('available'); setBand(''); setF({}); setMeasures([]); }} className="h-9 px-2 text-sm text-slate-500 underline">Clear all</button></div>}
            {showF && <section className="mb-3 grid grid-cols-1 gap-3 rounded-2xl bg-white p-3 shadow-sm sm:grid-cols-2" aria-label="Filters">
              <label className="text-sm font-medium">Status<select className={`${input} mt-1 w-full`} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">{STATUSES[tab].map((x) => <option key={x} value={x}>{x.replace('_', ' ')}{countOf(sum, tab, x)}</option>)}</select></label>
              {(tab === 'seed' || tab === 'block') && <label className="text-sm font-medium">Size<select className={`${input} mt-1 w-full`} value={band} onChange={(e) => setBand(e.target.value)} aria-label="Size"><option value="">All sizes</option>{bands.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></label>}
              {pieces && <div className="space-y-2 sm:col-span-2">
                <div className="text-sm font-medium">Filter by</div>
                <div className="flex flex-wrap gap-2">{MEAS.map(([k, label]) => { const on = measures.includes(k) || !!(f[`${k}min`] || f[`${k}max`]);
                  return <button key={k} onClick={() => toggle(k)} aria-pressed={on}
                    className={`h-10 rounded-full px-4 text-sm font-semibold ${on ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-300'}`}>{label}</button>; })}</div>
                {MEAS.filter(([k]) => measures.includes(k) || f[`${k}min`] || f[`${k}max`]).map(([k, label, unit]) => <div key={k}><div className="mb-1 text-sm font-semibold">{label}</div>{slider(k, label, unit)}</div>)}
              </div>}
              {(tab === 'seed' || tab === 'block') && <label className="text-sm font-medium">Colour<select className={`${input} mt-1 w-full`} value={f.color ?? ''} onChange={(e) => setF((x) => ({ ...x, color: e.target.value }))} aria-label="Colour"><option value="">All</option>{colors.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</select></label>}
              {tab === 'moly' && <label className="text-sm font-medium">Moly type<select className={`${input} mt-1 w-full`} value={f.moly_type ?? ''} onChange={(e) => setF((x) => ({ ...x, moly_type: e.target.value }))} aria-label="Moly type"><option value="">All</option>{mtypes.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</select></label>}
              <button onClick={() => setShowF(false)} className="h-12 rounded-xl bg-slate-900 font-semibold text-white sm:col-span-2">Show {total} result{total === 1 ? '' : 's'}</button>
            </section>}
          </>);
        })()}
        {(err || !online) && <div role="alert" className="mb-2 flex items-center justify-between gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <span>{!online ? 'Offline: showing the last list.' : err}</span>
          {online && <button onClick={() => setRetry((x) => x + 1)} className="h-9 shrink-0 rounded-lg bg-amber-900 px-3 font-semibold text-white">Try again</button>}</div>}
        <div className="mb-2 flex items-center justify-between text-sm text-slate-600">
          <span aria-live="polite" className="flex items-center gap-2">
            {tab !== 'moly' && rows.length > 0 && <input type="checkbox" className="h-6 w-6" aria-label="Select all shown" checked={rows.every((r) => sel[r.id])}
              onChange={(e) => setSel((s) => { const n = { ...s }; for (const r of rows) { if (e.target.checked) n[r.id] = r; else delete n[r.id]; } return n; })} />}
            {loading && !rows.length ? 'Loading…' : `${total} found`}{selList.length ? ` · ${selList.length} selected` : ''}</span>
          {searching && <ViewToggle value={view} onChange={setView} />}
          {tab !== 'moly' && <button disabled={!selList.length} onClick={() => openLabels(selList.map((r) => ({ no: r.no, barcode: r.barcode ?? null, line2: r.weight != null ? `${Number(r.weight)} ct` : '', code: shortCode(tab as 'seed' | 'block' | 'chocolate', r.barcode, r.no), weight: r.weight, pcs: tab === 'chocolate' ? r.pieces ?? null : null, color: r.color ?? null, length: r.length, width: r.width, height: r.height })), router)}
            className="h-11 rounded-xl border border-slate-300 bg-white px-3 font-semibold disabled:opacity-40">Print labels</button>}
        </div>
        {searching && view === 'photos' ? <PhotoGrid
          extra={!rows.length && !loading && !err && <li className="col-span-2 p-3 text-slate-500">Nothing found.</li>}
          /* Photos view (owner 16-12-2026; 19-12-2026 only while searching): the photo, batch name, ct · H · L × W · colour, status + code */
          cards={rows.map((r) => { const t = tab as 'seed' | 'block' | 'chocolate'; const code = shortCode(t, r.barcode, r.no) ?? r.no;
            const away = r.where ? whereText(r.where) : r.status !== 'available' ? r.status.replace(/_/g, ' ') : null;
            return <PhotoCard key={r.id} kind={t} id={r.id} href={`/piece?q=${encodeURIComponent(r.no)}`} label={code}
              title={<PeCode no={r.no} hint={hintOf(r)} now />}
              line={<><b className="text-slate-900">{num(r.weight)}</b> ct · H {num(r.height)} mm · {num(r.length)} × {num(r.width)}{r.color ? ` · ${r.color}` : ''}</>}
              pill={<>{away ? <Pill tone={r.where?.k === 'hold' ? 'amber' : 'blue'}>{away}</Pill> : <Pill tone="green">in stock</Pill>}{seedOf(r) != null && <SeedBadge attached={seedOf(r)!} />}</>} />; })} /> : <ul className="divide-y divide-slate-100 rounded-2xl bg-white shadow-sm">
          {rows.map((r) => (
            <li key={r.id} className="cv-row flex items-center gap-3 p-2 pl-3">
              {tab !== 'moly' && <input type="checkbox" className="h-6 w-6 shrink-0" checked={!!sel[r.id]} aria-label={`Select ${r.no}`}
                onChange={(e) => setSel((s) => { const n = { ...s }; if (e.target.checked) n[r.id] = r; else delete n[r.id]; return n; })} />}
              {tab === 'moly' ? <span className="min-w-0 flex-1 py-1.5 pr-1"><MolyRow r={r} /></span>
                : <><Link href={`/piece?q=${encodeURIComponent(r.no)}`} onClick={() => sawRow({ ...r, type: tab as 'seed' | 'block' | 'chocolate', code: shortCode(tab as 'seed' | 'block' | 'chocolate', r.barcode, r.no) })} className="min-w-0 flex-1 py-1.5 pr-1"><PieceRow r={r} tab={tab as 'seed' | 'block' | 'chocolate'} seed={seedOf(r)} /></Link></>}
            </li>))}
          {!rows.length && !loading && !err && <li className="p-3 text-slate-500">Nothing found.</li>}
        </ul>}
        {total > PAGE && <div className="mt-3 flex justify-between">
          <button disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="h-11 rounded-xl border border-slate-300 bg-white px-4 disabled:opacity-40">← Prev</button>
          <span className="self-center text-sm">Page {page + 1} / {Math.ceil(total / PAGE)}</span>
          <button disabled={(page + 1) * PAGE >= total} onClick={() => setPage((p) => p + 1)} className="h-11 rounded-xl border border-slate-300 bg-white px-4 disabled:opacity-40">Next →</button></div>}
      </>)}
      </div>
    </Page>
  );
}
