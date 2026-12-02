'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { openLabels } from '@/lib/labels';
import { shortCode } from '@/lib/shortcode';
import { normalizeScan } from '@/lib/shortcode';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Tab = 'seed' | 'block' | 'chocolate' | 'moly' | 'purchases';
interface Row { id: string; no: string; barcode?: string | null; status: string; weight?: number; length?: number; width?: number; height?: number; band?: string; color?: string; stress?: string; batch?: string; type?: string; pieces?: number }
interface Summary { seeds_by_band: { band: string; pcs: number; weight: number }[]; molies_by_type: { type: string; available: number; in_use: number; scrapped: number }[];
  totals: Record<string, Record<string, number> | null> }
const STATUSES: Record<Exclude<Tab, 'purchases'>, string[]> = { seed: ['available', 'in_batch', 'at_laser', 'consumed', 'scrapped', 'all'],
  block: ['available', 'in_batch', 'at_laser', 'consumed', 'scrapped', 'all'], chocolate: ['available', 'in_machine', 'at_laser', 'consumed', 'completed', 'all'],
  moly: ['available', 'in_use', 'scrapped', 'all'] };
const PAGE = 100;
const input = 'h-12 rounded-xl border border-slate-300 bg-white px-3';

export default function Stock() {
  const { online, can } = useSession(); const router = useRouter();
  const [tab, setTab] = useState<Tab>('seed'); const [q, setQ] = useState(''); const [status, setStatus] = useState('available'); const [band, setBand] = useState(''); const [wmin, setWmin] = useState(''); const [wmax, setWmax] = useState('');
  const [bands, setBands] = useState<{ id: string; label: string }[]>([]); const [rows, setRows] = useState<Row[]>([]); const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0); const [sel, setSel] = useState<Record<string, Row>>({}); const [sum, setSum] = useState<Summary | null>(null);
  const [purchases, setPurchases] = useState<{ id: string; purchase_no: string; purchase_date: string; kind: string; total_pcs: number; weight_ct: number | null; total_value: number | null; party: { name: string } | null }[]>([]);

  useEffect(() => { if (!online) return; void supabase().rpc('stock_summary').then(({ data }) => setSum(data as Summary));
    void supabase().from('size_bands').select('id, label').eq('active', true).order('label').then(({ data }) => setBands(data ?? [])); }, [online]);
  const load = useCallback(async () => {
    if (!online) return;
    if (tab === 'purchases') {
      const { data } = await supabase().from('purchases').select('id, purchase_no, purchase_date, kind, total_pcs, weight_ct, total_value, party:parties(name)').order('created_at', { ascending: false }).limit(100);
      setPurchases((data ?? []) as unknown as typeof purchases); return;
    }
    const { data } = await supabase().rpc('stock_search_filtered', { p_type: tab, p_q: q.trim(), p_status: status, p_band: band || null,
      p_wmin: wmin !== '' && !Number.isNaN(Number(wmin)) ? Number(wmin) : null, p_wmax: wmax !== '' && !Number.isNaN(Number(wmax)) ? Number(wmax) : null, p_limit: PAGE, p_offset: page * PAGE });
    const d = data as { total: number; rows: Row[] } | null; setRows(d?.rows ?? []); setTotal(d?.total ?? 0);
  }, [tab, q, status, band, wmin, wmax, page, online]);
  useEffect(() => { const t = setTimeout(() => void load(), 250); return () => clearTimeout(t); }, [load]);
  useEffect(() => { setPage(0); setSel({}); }, [tab, q, status, band, wmin, wmax]);

  if (!online) return <p className="p-6">Stock needs internet.</p>;
  const selList = Object.values(sel);
  const canBuy = can('stock.purchase');
  return (
    <main className="mx-auto max-w-5xl p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-bold">Stock</h1>
        {canBuy && <Link href="/purchase" className="flex h-12 items-center rounded-xl bg-slate-900 px-4 font-semibold text-white">+ Add seeds / moly</Link>}
      </div>
      {sum && <div className="mb-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        {(['seeds', 'blocks', 'chocolates', 'molies'] as const).map((k) => (
          <div key={k} className="rounded-2xl bg-white p-3 shadow-sm"><div className="text-xs uppercase text-slate-500">{k}</div>
            <div className="text-2xl font-bold">{sum.totals[k]?.available ?? 0}</div><div className="text-xs text-slate-500">available{sum.totals[k]?.scrapped ? ` · ${sum.totals[k]!.scrapped} scrap` : ''}</div></div>))}
      </div>}
      <div className="mb-3 flex gap-1 overflow-x-auto">
        {(['seed', 'block', 'chocolate', 'moly', 'purchases'] as Tab[]).map((t) => (
          <button key={t} onClick={() => { setTab(t); setStatus('available'); setBand(''); }} className={`h-11 shrink-0 rounded-xl px-4 font-semibold capitalize ${tab === t ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white'}`}>{t === 'purchases' ? 'Purchases' : `${t}s`}</button>))}
      </div>

      {tab === 'seed' && sum && <details className="mb-3 rounded-2xl bg-white p-3 shadow-sm"><summary className="min-h-10 cursor-pointer font-semibold">Available seeds by size band</summary>
        <table className="mt-2 w-full text-sm"><thead><tr className="text-left text-slate-500"><th>Band</th><th className="text-right">Pcs</th><th className="text-right">Ct</th></tr></thead>
          <tbody>{sum.seeds_by_band.map((b) => <tr key={b.band} className="border-t border-slate-100"><td className="py-1">{b.band}</td><td className="text-right">{b.pcs}</td><td className="text-right">{b.weight}</td></tr>)}</tbody></table></details>}
      {tab === 'moly' && sum && <details className="mb-3 rounded-2xl bg-white p-3 shadow-sm"><summary className="min-h-10 cursor-pointer font-semibold">Molies by type</summary>
        <table className="mt-2 w-full text-sm"><thead><tr className="text-left text-slate-500"><th>Type</th><th className="text-right">Avail.</th><th className="text-right">In use</th><th className="text-right">Scrap</th></tr></thead>
          <tbody>{sum.molies_by_type.map((b) => <tr key={b.type} className="border-t border-slate-100"><td className="py-1">{b.type}</td><td className="text-right">{b.available}</td><td className="text-right">{b.in_use}</td><td className="text-right">{b.scrapped}</td></tr>)}</tbody></table></details>}

      {tab === 'purchases' ? (
        <ul className="divide-y divide-slate-100 rounded-2xl bg-white text-sm shadow-sm">
          {purchases.map((p) => <li key={p.id} className="flex flex-wrap justify-between gap-2 p-3"><span><b>{p.purchase_no}</b> · {p.kind} · {p.party?.name ?? ''}</span>
            <span className="text-slate-600">{p.purchase_date.split('-').reverse().join('-')} · {p.total_pcs} pcs{p.weight_ct ? ` · ${p.weight_ct} ct` : ''}{p.total_value ? ` · ₹${p.total_value}` : ''}</span></li>)}
          {!purchases.length && <li className="p-3 text-slate-500">No purchases in the new app yet (Kodllin purchases come with the history import).</li>}
        </ul>
      ) : (<>
        <div className="mb-3 flex flex-wrap gap-2">
          <input className={`${input} min-w-0 flex-1`} placeholder="Search" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') setQ(normalizeScan(q)); }} />
          <select className={input} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">{STATUSES[tab].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}</select>
          {(tab === 'seed' || tab === 'block') && <select className={input} value={band} onChange={(e) => setBand(e.target.value)} aria-label="Size"><option value="">All sizes</option>{bands.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select>}
          {tab !== 'moly' && <span className="flex items-center gap-1" role="group" aria-label="Carat">
            <input className={`${input} w-24`} inputMode="decimal" placeholder="ct from" aria-label="Carat from" value={wmin} onChange={(e) => setWmin(e.target.value.replace(',', '.').replace(/[^0-9.]/g, ''))} />
            <span className="text-slate-400">–</span>
            <input className={`${input} w-24`} inputMode="decimal" placeholder="to" aria-label="Carat to" value={wmax} onChange={(e) => setWmax(e.target.value.replace(',', '.').replace(/[^0-9.]/g, ''))} /></span>}
        </div>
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
    </main>
  );
}
