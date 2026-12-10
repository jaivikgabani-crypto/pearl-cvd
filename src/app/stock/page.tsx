'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { evLabel } from '@/lib/events';
import { openLabels } from '@/lib/labels';
import { shortCode } from '@/lib/shortcode';
import { normalizeScan } from '@/lib/shortcode';
import RangeSlider from '@/components/RangeSlider';
import { BatchName, Button, Page, Tabs } from '@/components/ui';
import { diameter, extras, isFlat, kindName, serial, thickness, type Moly } from '@/lib/moly';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Tab = 'seed' | 'block' | 'chocolate' | 'moly' | 'purchases';
interface Row { id: string; no: string; barcode?: string | null; status: string; weight?: number; length?: number; width?: number; height?: number; band?: string; color?: string; stress?: string; batch?: string; type?: string; pieces?: number;
  lot?: string | null; grade?: string | null; party?: string | null; bought?: string | null; since?: string | null; from_seed?: string | null; grown?: number; first_weight?: number | null;
  last?: { type: string; at: string } | null; where?: Where | null; machine?: string | null; run?: string | null; inside?: Inside | null }
/** where a piece is right now and with whom (owner 10-12-2026): open laser / polish job, owner issue, or the batch and machine */
interface Where { k: 'laser' | 'polish' | 'issued' | 'batch'; job?: string | null; who?: string | null; at?: string | null }
const WHERE_TONE: Record<Where['k'], string> = { laser: 'bg-sky-50 text-sky-900 ring-sky-200', polish: 'bg-teal-50 text-teal-900 ring-teal-200',
  issued: 'bg-amber-50 text-amber-900 ring-amber-200', batch: 'bg-violet-50 text-violet-900 ring-violet-200' };
const WHERE_DOT: Record<Where['k'], string> = { laser: 'bg-sky-500', polish: 'bg-teal-500', issued: 'bg-amber-500', batch: 'bg-violet-500' };
function whereText(w: Where): string {
  const head = w.k === 'laser' ? 'At laser' : w.k === 'polish' ? 'At polish' : w.k === 'issued' ? 'Issued' : w.who ? `In ${w.who}` : 'In batch';
  const rest = w.k === 'batch' ? [w.job, !w.who && 'waiting'] : [w.who && (w.k === 'issued' ? `to ${w.who}` : w.who), w.job];
  return [head, ...rest].filter(Boolean).join(' · ');
}
const day = (iso?: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' }) : '');
const num = (v: number | null | undefined, d = 2) => (v == null ? '—' : String(Number(Number(v).toFixed(d))));
const STATUS_TONE: Record<string, string> = { available: 'bg-emerald-50 text-emerald-800', in_batch: 'bg-violet-50 text-violet-800', in_machine: 'bg-violet-50 text-violet-800', at_laser: 'bg-sky-50 text-sky-800',
  at_polish: 'bg-sky-50 text-sky-800', finished: 'bg-amber-50 text-amber-800', scrapped: 'bg-red-50 text-red-800' };

/** length × width × height as one segmented chip with small L / W / H labels, so each size is read at a glance */
function Dims({ l, w, h, title = 'Size' }: { l?: number | null; w?: number | null; h?: number | null; title?: string }) {
  if (l == null && w == null && h == null) return null;
  return (
    <span className="inline-flex items-stretch overflow-hidden rounded-lg ring-1 ring-inset ring-slate-200" aria-label={`${title}: length ${num(l)}, width ${num(w)}, height ${num(h)} mm`}>
      {([['L', l], ['W', w], ['H', h]] as const).map(([k, v]) => (
        <span key={k} className="flex items-baseline gap-1 border-r border-slate-200 bg-slate-50 px-2 py-0.5 last:border-r-0">
          <span className="text-[10px] font-bold text-slate-500">{k}</span><span className="font-semibold tabular-nums text-slate-900">{num(v)}</span></span>))}
      <span className="self-center px-1.5 text-[10px] font-medium text-slate-500">mm</span>
    </span>);
}
/** the pieces that went into a chocolate's batch: count and their average size when loaded */
interface Inside { n: number; l: number | null; w: number | null; h: number | null; ct: number | null }

/** one piece: code + number, carat big on the right; batch name (machine · run) and where it is; sizes; band, colour, stress, grade as chips;
 *  for a chocolate the pieces in it and their average size; where it came from and the last thing that happened (owner 10-12-2026: "richly shown") */
function PieceRow({ r, tab }: { r: Row; tab: 'seed' | 'block' | 'chocolate' }) {
  const chips = [r.band, r.color, r.stress, r.grade && `Grade ${r.grade}`].filter(Boolean) as string[];
  const origin = tab === 'seed' ? [r.lot && `Lot ${r.lot}`, r.party, r.bought && `bought ${day(r.bought)}`]
    : tab === 'block' ? [r.from_seed && `From seed ${r.from_seed}`, r.grown ? `grown ${r.grown}×` : null, r.batch]
    : [r.batch && `Batch ${r.batch}`, r.first_weight != null && Number(r.first_weight) !== Number(r.weight) && `was ${num(r.first_weight)} ct`];
  const named = !!(r.machine || r.run);   // the batch name is the title (owner 10-12-2026), the number goes under it
  return (
    <span className="block min-w-0">
      <span className="flex items-start gap-2">
        <span className="min-w-0 flex-1">
          {named ? <>
            <BatchName machine={r.machine} run={r.run} big />
            <b className="mt-1 block truncate text-base text-slate-900">{shortCode(tab, r.barcode, r.no)}</b></>
          : <><b className="block text-lg leading-tight text-slate-900">{shortCode(tab, r.barcode, r.no)}</b>
</>}
        </span>
        <span className="shrink-0 rounded-xl bg-indigo-50 px-2.5 py-1 text-right ring-1 ring-inset ring-indigo-100">
          <span className="text-2xl font-extrabold leading-none tabular-nums text-indigo-950">{num(r.weight)}</span><span className="ml-0.5 text-xs font-semibold text-indigo-700">ct</span>
        </span>
      </span>
      <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
        {r.where ? <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold ring-1 ring-inset ${WHERE_TONE[r.where.k]}`} aria-label={`Where: ${whereText(r.where)}`}>
            <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${WHERE_DOT[r.where.k]}`} />{whereText(r.where)}{r.where.at && <span className="font-normal opacity-70">since {day(r.where.at)}</span>}</span>
          : r.status !== 'available' && <span className={`rounded-md px-1.5 py-0.5 font-medium ${STATUS_TONE[r.status] ?? 'bg-slate-100 text-slate-700'}`}>{r.status.replace(/_/g, ' ')}</span>}
      </span>
      {tab === 'chocolate' ? <>
        {/* a chocolate's height and its number of pieces matter most (owner 10-12-2026): two big tiles; length × width beside */}
        <span className="mt-2 grid grid-cols-2 gap-1.5">
          <span className="rounded-xl bg-emerald-50 px-2.5 py-1.5 ring-1 ring-inset ring-emerald-200" aria-label={`Height ${num(r.height)} mm`}>
            <span className="block text-[11px] font-bold uppercase tracking-wide text-emerald-800">Height</span>
            <span className="text-2xl font-extrabold leading-tight tabular-nums text-emerald-950">{num(r.height)}</span><span className="ml-0.5 text-xs font-semibold text-emerald-800">mm</span></span>
          <span className="rounded-xl bg-amber-50 px-2.5 py-1.5 ring-1 ring-inset ring-amber-200" aria-label={`${r.pieces ?? r.inside?.n ?? 'unknown'} pieces`}>
            <span className="block text-[11px] font-bold uppercase tracking-wide text-amber-800">Pieces</span>
            <span className="text-2xl font-extrabold leading-tight tabular-nums text-amber-950">{r.pieces ?? r.inside?.n ?? '—'}</span><span className="ml-0.5 text-xs font-semibold text-amber-800">pcs</span></span>
        </span>
        <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-slate-700"><span className="font-bold text-slate-500">L × W </span><b className="tabular-nums text-slate-900">{num(r.length)} × {num(r.width)}</b> mm</span>
          {r.inside && r.inside.n > 0 && <span className="rounded-md bg-slate-50 px-1.5 py-0.5 text-slate-600 ring-1 ring-inset ring-slate-200">avg piece when loaded <b className="tabular-nums text-slate-800">{num(r.inside.l)} × {num(r.inside.w)} × {num(r.inside.h)} mm</b></span>}
        </span></>
      : tab === 'block' || tab === 'seed' ? <span className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        {/* a seed or block: carat and height matter; size band, colour, stress, seed and history are on the piece page (owner 10-12-2026) */}
        <span className="rounded-xl bg-emerald-50 px-2.5 py-1 ring-1 ring-inset ring-emerald-200" aria-label={`Height ${num(r.height)} mm`}>
          <span className="mr-1.5 text-[11px] font-bold uppercase tracking-wide text-emerald-800">Height</span>
          <span className="text-xl font-extrabold tabular-nums text-emerald-950">{num(r.height)}</span><span className="ml-0.5 font-semibold text-emerald-800">mm</span></span>
        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-slate-700"><span className="font-bold text-slate-500">L × W </span><b className="tabular-nums text-slate-900">{num(r.length)} × {num(r.width)}</b> mm</span>
      </span>
      : <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
        <Dims l={r.length} w={r.width} h={r.height} />
        {chips.map((c) => <span key={c} className="rounded-md bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">{c}</span>)}
      </span>}
      {tab === 'seed' && (origin.some(Boolean) || r.last) && <span className="mt-1 line-clamp-2 block text-xs text-slate-500">
        {[...origin.filter(Boolean), r.last && `Last: ${evLabel(r.last.type)} ${day(r.last.at)}`].filter(Boolean).join(' · ')}</span>}
    </span>);
}
/** one moly, read from its number (owner 10-12-2026): kind / diameter / full thickness / ring / groove depth(groove diameter) / no.
 *  "G/64/4/G/0.5(G50)/0003" = groove moly, Ø 64 mm, 4 mm thick, groove 0.5 mm deep with a Ø 50 mm grooved part, no. 3 */
function MolyRow({ r }: { r: Row }) {
  const m = { id: r.id, moly_no: r.no, code: r.type ?? null } as unknown as Moly;   // sizes are read from the moly number
  const flat = isFlat(m); const sn = serial(m);
  const gm = r.no.split('/')[4]?.match(/([\d.]+)\s*\(\s*G\s*([\d.]+)\s*\)/i);
  const tile = (label: string, v: string | number | null, tone: string) => v == null ? null : (
    <span className={`rounded-xl px-2 py-1 ring-1 ring-inset ${tone}`}><span className="block truncate text-[10px] font-bold uppercase tracking-wide opacity-80">{label}</span>
      <span className="text-lg font-extrabold tabular-nums">{v}</span><span className="ml-0.5 text-xs font-semibold opacity-80">mm</span></span>);
  return (
    <span className="block min-w-0">
      <span className="flex items-center gap-2">
        <span className={`rounded-lg px-2.5 py-1 text-sm font-black ${flat ? 'bg-sky-700 text-white' : 'bg-violet-700 text-white'}`}>{kindName(m)}</span>
        {sn && <b className="text-lg text-slate-900">No. {sn}</b>}
        <span className={`ml-auto rounded-md px-1.5 py-0.5 text-xs font-medium ${r.status === 'available' ? 'bg-emerald-50 text-emerald-800' : r.status === 'scrapped' ? 'bg-red-50 text-red-800' : 'bg-violet-50 text-violet-800'}`}>{r.status.replace(/_/g, ' ')}</span>
      </span>
      <span className="mt-2 grid grid-cols-4 gap-1 text-slate-900">
        {tile('Diameter', num(diameter(m)), 'bg-slate-50 ring-slate-200')}
        {tile('Thickness', num(thickness(m)), 'bg-emerald-50 ring-emerald-200 text-emerald-950')}
        {!flat && gm && tile('Groove Ø', num(Number(gm[2])), 'bg-violet-50 ring-violet-200 text-violet-950')}
        {!flat && gm && tile('Depth', num(Number(gm[1])), 'bg-violet-50 ring-violet-200 text-violet-950')}
      </span>
      <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
        {extras(m).filter((x) => !x.startsWith('button') || !gm).map((x) => <span key={x} className="rounded-md bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">{x}</span>)}
        <span className="truncate">{r.no}</span></span>
    </span>);
}
interface Summary { seeds_by_band: { band: string; pcs: number; weight: number }[]; molies_by_type: { type: string; available: number; in_use: number; scrapped: number }[];
  totals: Record<string, Record<string, number> | null> }
const STATUSES: Record<Exclude<Tab, 'purchases'>, string[]> = { seed: ['available', 'in_batch', 'at_laser', 'at_polish', 'finished', 'issued', 'consumed', 'scrapped', 'all'],
  block: ['available', 'in_batch', 'at_laser', 'at_polish', 'finished', 'issued', 'consumed', 'scrapped', 'all'], chocolate: ['available', 'in_machine', 'at_laser', 'consumed', 'completed', 'all'],
  moly: ['available', 'in_use', 'scrapped', 'all'] };
const PAGE = 100;
// the last answer for each list (tab, search, filters) is shown at once when that list opens again, then refreshed
// quietly in the background (owner 09-12-2026: "everything loads fast"); kept until the app is closed
const memo = new Map<string, { rows: unknown[]; total: number }>();
const rangesMemo = new Map<string, { v: Record<string, (number | null)[] | null>; at: number }>();
const masters: { bands?: { id: string; label: string }[]; colors?: { id: string; code: string }[]; mtypes?: { id: string; code: string }[]; sum?: { v: unknown; at: number } } = {};
const input = 'h-12 rounded-xl border border-slate-300 bg-white px-3';

export default function Stock() {
  const { online, can } = useSession(); const router = useRouter();
  const [tab, setTab] = useState<Tab>('seed'); const [q, setQ] = useState(''); const [status, setStatus] = useState('available'); const [band, setBand] = useState('');
  const [f, setF] = useState<Record<string, string>>({}); const [showF, setShowF] = useState(false);
  // owner 02-12-2026: pick a measure first (carat, length, …), then a from–to slider appears for just that one
  const [measures, setMeasures] = useState<string[]>([]); const [ranges, setRanges] = useState<Record<string, (number | null)[] | null>>({});
  const [colors, setColors] = useState<{ id: string; code: string }[]>([]); const [mtypes, setMtypes] = useState<{ id: string; code: string }[]>([]);
  const [bands, setBands] = useState<{ id: string; label: string }[]>([]); const [rows, setRows] = useState<Row[]>([]); const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0); const [sel, setSel] = useState<Record<string, Row>>({}); const [sum, setSum] = useState<Summary | null>(null);
  const [purchases, setPurchases] = useState<{ id: string; purchase_no: string; purchase_date: string; kind: string; total_pcs: number; weight_ct: number | null; total_value: number | null; party: { name: string } | null }[]>([]);

  useEffect(() => {
    // the fixed lists (sizes, colours, moly types) are read once per app session, the counts at most every 30 s (owner 09-12-2026: little load on the server)
    if (masters.bands) { setBands(masters.bands); setColors(masters.colors ?? []); setMtypes(masters.mtypes ?? []); }
    if (masters.sum) setSum(masters.sum.v as Summary);
    if (!online) return;
    const getSum = (n: number) => void supabase().rpc('stock_summary').then(({ data, error }) => { if (data && !error) { setSum(data as Summary); masters.sum = { v: data, at: Date.now() }; } else if (n < 2) setTimeout(() => getSum(n + 1), 2000); });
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
  const seq = useRef(0); const [err, setErr] = useState<string | null>(null); const [loading, setLoading] = useState(true); const [retry, setRetry] = useState(0);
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
    const qq = tab === 'chocolate' ? q.trim().replace(/^c(\d+)$/i, 'CH_$1') : q.trim();
    const st = qq && status === 'available' ? 'all' : status;
    const { data, error } = await supabase().rpc('stock_search_f', { p_type: tab, p_q: qq, p_status: st, p_band: band || null, p_f: pf, p_limit: PAGE, p_offset: page * PAGE });
    if (my !== seq.current) return; setLoading(false);
    if (error || !data) { setErr(error?.message.includes('NOT_ALLOWED') ? 'Your sign-in has ended. Tap your name at the top and enter your PIN again.' : 'Could not load the stock. Check the internet and try again.'); return; }   // keep the last list
    const d = data as { total: number; rows: Row[] }; setErr(null); setRows(d.rows ?? []); setTotal(d.total ?? 0);
    const key = JSON.stringify([tab, q.trim(), status, band, f, page]);
    memo.set(key, { rows: d.rows ?? [], total: d.total ?? 0 });
    // machine number and run name (the cycle it last grew in) as badges on every seed / block / chocolate (owner 10-12-2026)
    const nos = (d.rows ?? []).map((r) => r.no); if (tab === 'moly' || !nos.length) return;
    const { data: info } = await supabase().rpc('piece_label_info', { p_keys: nos });
    if (my !== seq.current || !info) return;
    const by = info as Record<string, { machine: string | null; run: string | null }>;
    const withM = (d.rows ?? []).map((r) => (by[r.no] ? { ...r, machine: by[r.no].machine, run: by[r.no].run } : r));
    setRows(withM); memo.set(key, { rows: withM, total: d.total ?? 0 });
    // a chocolate's pieces: the cells of its batch (not released), their average size when loaded (owner 10-12-2026)
    if (tab !== 'chocolate') return;
    const { data: ch } = await supabase().from('chocolates').select('id, batch_id').in('id', withM.map((r) => r.id));
    const bids = [...new Set((ch ?? []).map((c) => c.batch_id as string | null).filter((x): x is string => !!x))]; if (my !== seq.current || !bids.length) return;
    const parts = await Promise.all(Array.from({ length: Math.ceil(bids.length / 25) }, (_, i) => supabase().from('batch_cells')
      .select('batch_id, start_length, start_width, start_height, start_weight').in('batch_id', bids.slice(i * 25, i * 25 + 25)).is('released_at', null).is('deleted_at', null).limit(2000)));
    if (my !== seq.current) return;
    const acc = new Map<string, { n: number; s: number[]; c: number[] }>();
    for (const p of parts) for (const c of (p.data ?? []) as Record<string, number | string | null>[]) {
      const a = acc.get(c.batch_id as string) ?? { n: 0, s: [0, 0, 0, 0], c: [0, 0, 0, 0] }; a.n++;
      (['start_length', 'start_width', 'start_height', 'start_weight'] as const).forEach((k, i) => { if (c[k] != null) { a.s[i] += Number(c[k]); a.c[i]++; } }); acc.set(c.batch_id as string, a);
    }
    const avg = (a: { s: number[]; c: number[] }, i: number) => (a.c[i] ? a.s[i] / a.c[i] : null);
    const bOf = new Map((ch ?? []).map((c) => [c.id as string, c.batch_id as string | null]));
    const withIn = withM.map((r) => { const a = acc.get(bOf.get(r.id) ?? ''); return a ? { ...r, inside: { n: a.n, l: avg(a, 0), w: avg(a, 1), h: avg(a, 2), ct: avg(a, 3) } } : r; });
    setRows(withIn); memo.set(key, { rows: withIn, total: d.total ?? 0 });
  }, [tab, q, status, band, f, page, online, retry]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {   // a list seen before shows at once (no blank wait), the fresh answer replaces it
    const m = tab === 'purchases' ? null : memo.get(JSON.stringify([tab, q.trim(), status, band, f, page]));
    if (m) { setRows(m.rows as Row[]); setTotal(m.total); setLoading(false); }
  }, [tab, q, status, band, f, page]);
  useEffect(() => { const t = setTimeout(() => void load(), 250); return () => clearTimeout(t); }, [load]);
  useEffect(() => { setPage(0); setSel({}); }, [tab, q, status, band, f]);

  if (!online && !rows.length && !purchases.length) return <p className="p-6">Stock needs internet.</p>;
  const selList = Object.values(sel);
  const canBuy = can('stock.purchase');
  return (
    <Page title="Stock" sub="Seeds, blocks, chocolates and moly" wide
      action={canBuy ? <Button href="/purchase" ariaLabel="+ Purchase seeds / blocks / moly">+ Purchase</Button> : undefined}>
      <Tabs value={tab} onChange={(t) => { setTab(t); setRows([]); setTotal(0); setErr(null); setStatus('available'); setBand(''); setF({}); setMeasures([]); }} items={[
        ['seed', `Seeds ${sum?.totals.seeds?.available ?? ''}`], ['block', `Blocks ${sum?.totals.blocks?.available ?? ''}`],
        ['chocolate', `Chocolates ${sum?.totals.chocolates?.available ?? ''}`], ['moly', `Moly ${sum?.totals.molies?.available ?? ''}`], ['purchases', 'Purchases']]} />
      {tab === 'chocolate' && canBuy && <Link href="/oldstock" className="press flex min-h-12 items-center justify-between rounded-2xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800">
        <span>+ Add old chocolate <span className="block text-xs font-normal text-slate-500">A chocolate from an earlier cycle that is not in the app yet</span></span><span aria-hidden>→</span></Link>}
      <div>
      {tab === 'purchases' ? (
        <ul className="divide-y divide-slate-100 rounded-2xl bg-white text-sm shadow-sm">
          {purchases.map((p) => <li key={p.id} className="flex flex-wrap justify-between gap-2 p-3"><span><b>{p.purchase_no}</b> · {p.kind} · {p.party?.name ?? ''}</span>
            <span className="text-slate-600">{p.purchase_date.split('-').reverse().join('-')} · {p.total_pcs} pcs{p.weight_ct ? ` · ${p.weight_ct} ct` : ''}{p.total_value ? ` · ₹${p.total_value}` : ''}</span></li>)}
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
            <div className="under-bar lg-bar sticky z-30 -mx-4 mb-2 flex gap-2 px-4 py-2 lg:mx-0 lg:rounded-2xl lg:px-2">
              <input className={`${input} min-w-0 flex-1`} placeholder={tab === "moly" ? "Search" : "No., carat or size (212.35, 4.6, 200-250)"} aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') setQ(normalizeScan(q)); }} />
              <button onClick={() => setShowF((x) => !x)} aria-expanded={showF} className={`h-12 shrink-0 rounded-xl px-4 font-semibold ${showF || chips.length ? 'bg-slate-900 text-white' : 'border border-slate-300 bg-white'}`}>
                Filters{chips.length ? ` (${chips.length})` : ''}</button>
            </div>
            {chips.length > 0 && <div className="mb-2 flex flex-wrap gap-1.5">{chips.map(([l, clear]) => (
              <button key={l} onClick={clear} className="h-9 rounded-full bg-sky-100 px-3 text-sm font-medium text-sky-900" aria-label={`Remove filter ${l}`}>{l} ✕</button>))}
              <button onClick={() => { setStatus('available'); setBand(''); setF({}); setMeasures([]); }} className="h-9 px-2 text-sm text-slate-500 underline">Clear all</button></div>}
            {showF && <section className="mb-3 grid grid-cols-1 gap-3 rounded-2xl bg-white p-3 shadow-sm sm:grid-cols-2" aria-label="Filters">
              <label className="text-sm font-medium">Status<select className={`${input} mt-1 w-full`} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">{STATUSES[tab].map((x) => <option key={x} value={x}>{x.replace('_', ' ')}</option>)}</select></label>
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
          {tab !== 'moly' && <button disabled={!selList.length} onClick={() => openLabels(selList.map((r) => ({ no: r.no, barcode: r.barcode ?? null, line2: r.weight != null ? `${Number(r.weight)} ct` : '', code: shortCode(tab as 'seed' | 'block' | 'chocolate', r.barcode, r.no), weight: r.weight, pcs: tab === 'chocolate' ? r.pieces ?? null : null, color: r.color ?? null, length: r.length, width: r.width, height: r.height })), router)}
            className="h-11 rounded-xl border border-slate-300 bg-white px-3 font-semibold disabled:opacity-40">Print labels</button>}
        </div>
        <ul className="divide-y divide-slate-100 rounded-2xl bg-white shadow-sm">
          {rows.map((r) => (
            <li key={r.id} className="cv-row flex items-center gap-3 p-2 pl-3">
              {tab !== 'moly' && <input type="checkbox" className="h-6 w-6 shrink-0" checked={!!sel[r.id]} aria-label={`Select ${r.no}`}
                onChange={(e) => setSel((s) => { const n = { ...s }; if (e.target.checked) n[r.id] = r; else delete n[r.id]; return n; })} />}
              {tab === 'moly' ? <span className="min-w-0 flex-1 py-1.5 pr-1"><MolyRow r={r} /></span>
                : <Link href={`/piece?q=${encodeURIComponent(r.no)}`} className="min-w-0 flex-1 py-1.5 pr-1"><PieceRow r={r} tab={tab as 'seed' | 'block' | 'chocolate'} /></Link>}
            </li>))}
          {!rows.length && !loading && !err && <li className="p-3 text-slate-500">Nothing found.</li>}
        </ul>
        {total > PAGE && <div className="mt-3 flex justify-between">
          <button disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="h-11 rounded-xl border border-slate-300 bg-white px-4 disabled:opacity-40">← Prev</button>
          <span className="self-center text-sm">Page {page + 1} / {Math.ceil(total / PAGE)}</span>
          <button disabled={(page + 1) * PAGE >= total} onClick={() => setPage((p) => p + 1)} className="h-11 rounded-xl border border-slate-300 bg-white px-4 disabled:opacity-40">Next →</button></div>}
      </>)}
      </div>
    </Page>
  );
}
