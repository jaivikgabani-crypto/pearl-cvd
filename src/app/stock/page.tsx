'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { openLabels } from '@/lib/labels';
import { shortCode } from '@/lib/shortcode';
import { normalizeScan } from '@/lib/shortcode';
import RangeSlider from '@/components/RangeSlider';
import { Button, Page, Tabs } from '@/components/ui';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Tab = 'seed' | 'block' | 'chocolate' | 'moly' | 'purchases';
interface Row { id: string; no: string; barcode?: string | null; status: string; weight?: number; length?: number; width?: number; height?: number; band?: string; color?: string; stress?: string; batch?: string; type?: string; pieces?: number }
interface Summary { seeds_by_band: { band: string; pcs: number; weight: number }[]; molies_by_type: { type: string; available: number; in_use: number; scrapped: number }[];
  totals: Record<string, Record<string, number> | null> }
const STATUSES: Record<Exclude<Tab, 'purchases'>, string[]> = { seed: ['available', 'in_batch', 'at_laser', 'at_polish', 'finished', 'issued', 'consumed', 'scrapped', 'all'],
  block: ['available', 'in_batch', 'at_laser', 'at_polish', 'finished', 'issued', 'consumed', 'scrapped', 'all'], chocolate: ['available', 'in_machine', 'at_laser', 'consumed', 'completed', 'all'],
  moly: ['available', 'in_use', 'scrapped', 'all'] };
const PAGE = 100;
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

  useEffect(() => { if (!online) return; void supabase().rpc('stock_summary').then(({ data }) => setSum(data as Summary));
    void supabase().from('size_bands').select('id, label').eq('active', true).order('label').then(({ data }) => setBands(data ?? []));
    void supabase().from('colors').select('id, code').order('sort_order').then(({ data }) => setColors(data ?? []));
    void supabase().from('moly_types').select('id, code').eq('active', true).order('code').then(({ data }) => setMtypes(data ?? [])); }, [online]);
  useEffect(() => { if (!online || tab === 'moly' || tab === 'purchases') return;
    void supabase().rpc('stock_ranges', { p_type: tab, p_status: status }).then(({ data }) => setRanges((data ?? {}) as Record<string, (number | null)[] | null>)); }, [online, tab, status]);
  const load = useCallback(async () => {
    if (!online) return;
    if (tab === 'purchases') {
      const { data } = await supabase().from('purchases').select('id, purchase_no, purchase_date, kind, total_pcs, weight_ct, total_value, party:parties(name)').order('created_at', { ascending: false }).limit(100);
      setPurchases((data ?? []) as unknown as typeof purchases); return;
    }
    const num = (k: string) => (f[k] !== undefined && f[k] !== '' && !Number.isNaN(Number(f[k])) ? Number(f[k]) : null);
    const pf = { wmin: num('wmin'), wmax: num('wmax'), lmin: num('lmin'), lmax: num('lmax'), dmin: num('dmin'), dmax: num('dmax'), hmin: num('hmin'), hmax: num('hmax'),
      color: f.color || null, moly_type: f.moly_type || null };
    const { data } = await supabase().rpc('stock_search_f', { p_type: tab, p_q: q.trim(), p_status: status, p_band: band || null, p_f: pf, p_limit: PAGE, p_offset: page * PAGE });
    const d = data as { total: number; rows: Row[] } | null; setRows(d?.rows ?? []); setTotal(d?.total ?? 0);
  }, [tab, q, status, band, f, page, online]);
  useEffect(() => { const t = setTimeout(() => void load(), 250); return () => clearTimeout(t); }, [load]);
  useEffect(() => { setPage(0); setSel({}); }, [tab, q, status, band, f]);

  if (!online) return <p className="p-6">Stock needs internet.</p>;
  const selList = Object.values(sel);
  const canBuy = can('stock.purchase');
  return (
    <Page title="Stock" sub="Seeds, blocks, chocolates and moly" wide
      action={canBuy ? <Button href="/purchase" ariaLabel="+ Purchase seeds / blocks / moly">+ Purchase</Button> : undefined}>
      <Tabs value={tab} onChange={(t) => { setTab(t); setStatus('available'); setBand(''); setF({}); setMeasures([]); }} items={[
        ['seed', `Seeds ${sum?.totals.seeds?.available ?? ''}`], ['block', `Blocks ${sum?.totals.blocks?.available ?? ''}`],
        ['chocolate', `Chocolates ${sum?.totals.chocolates?.available ?? ''}`], ['moly', `Moly ${sum?.totals.molies?.available ?? ''}`], ['purchases', 'Purchases']]} />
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
            <div className="mb-2 flex gap-2">
              <input className={`${input} min-w-0 flex-1`} placeholder="Search" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') setQ(normalizeScan(q)); }} />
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
        <div className="mb-2 flex items-center justify-between text-sm text-slate-600">
          <span>{total} found{selList.length ? ` · ${selList.length} selected` : ''}</span>
          {tab !== 'moly' && <button disabled={!selList.length} onClick={() => openLabels(selList.map((r) => ({ no: r.no, barcode: r.barcode ?? null, line2: r.weight != null ? `${Number(r.weight)} ct` : '', code: shortCode(tab as 'seed' | 'block' | 'chocolate', r.barcode, r.no), weight: r.weight, length: r.length, width: r.width, height: r.height })), router)}
            className="h-11 rounded-xl border border-slate-300 bg-white px-3 font-semibold disabled:opacity-40">Print labels</button>}
        </div>
        <ul className="divide-y divide-slate-100 rounded-2xl bg-white shadow-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 p-2 pl-3">
              {tab !== 'moly' && <input type="checkbox" className="h-6 w-6 shrink-0" checked={!!sel[r.id]} aria-label={`Select ${r.no}`}
                onChange={(e) => setSel((s) => { const n = { ...s }; if (e.target.checked) n[r.id] = r; else delete n[r.id]; return n; })} />}
              <Link href={tab === 'moly' ? '#' : `/piece?q=${encodeURIComponent(r.no)}`} className="min-w-0 flex-1 py-1">
                <span className="block truncate font-semibold">{tab !== 'moly' && <b className="mr-2 text-slate-900">{shortCode(tab as 'seed' | 'block' | 'chocolate', r.barcode, r.no)}</b>}<span className="font-normal">{r.no}</span></span>
                <span className="text-xs text-slate-500">{tab === 'moly' ? r.type : `${r.weight ?? '—'} ct · ${r.length ?? '—'}×${r.width ?? '—'}×${r.height ?? '—'}`}{r.band ? ` · ${r.band}` : ''}{r.batch ? ` · ${r.batch}` : ''} · {r.status.replace('_', ' ')}</span>
              </Link>
            </li>))}
          {!rows.length && <li className="p-3 text-slate-500">Nothing found.</li>}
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
