'use client';
// "Link Kodllin history" (owner 24-12-2026): which batches hold the earlier cycles of this run. Good guesses first (same machine and run name, numbers that fit),
// and a search by any name or number. Several can be ticked. Nothing is moved: only the history is joined.
import { useEffect, useState } from 'react';
import { PeCode } from '@/components/PeCode';
import Sheet from '@/components/ui/Sheet';
import { Loading, Pill } from '@/components/ui';
import { type Candidate, cyclesText, hoursText, why } from '@/lib/runHistory';
import { supabase } from '@/lib/supabase';

const month = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', month: 'short', year: '2-digit' }) : '');
const span = (lo: number, hi: number) => cyclesText(Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)).replace(/^c/, 'C');

export default function HistoryPicker({ batchId, start = '', pieces, ticked, onTick, close, footer }: { batchId: string | null; /** first search text, e.g. where the pieces come from */ start?: string; pieces?: number | null; ticked: Candidate[]; onTick: (c: Candidate) => void; close: () => void; footer: React.ReactNode }) {
  const [q, setQ] = useState(start); const [rows, setRows] = useState<Candidate[] | null>(null); const [err, setErr] = useState('');
  useEffect(() => { let stop = false;
    const t = setTimeout(() => { void supabase().rpc('history_search', { p_batch: batchId, p_q: q.trim() || null, p_limit: 30 }).then(({ data, error }) => { if (stop) return;
      setErr(error ? (navigator.onLine ? error.message.replace(/_/g, ' ') : 'Searching older batches needs internet.') : ''); setRows((data ?? []) as Candidate[]); }); }, q ? 300 : 0);
    return () => { stop = true; clearTimeout(t); }; }, [batchId, q]);
  const on = (c: Candidate) => ticked.some((x) => x.batch_id === c.batch_id);
  const show = [...ticked.filter((t) => !(rows ?? []).some((r) => r.batch_id === t.batch_id)), ...(rows ?? [])];
  return (
    <Sheet label="Link earlier cycles" title="Earlier cycles of this run" close={close} footer={footer}>
      <p className="text-sm text-slate-600">Tick the older batch (or batches) this run comes from. Their cycles are shown before this batch&apos;s own; nothing is moved.</p>
      <input className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" type="search" value={q} onChange={(e) => { setQ(e.target.value); setRows(null); }} aria-label="Search older batches" placeholder="PE23 FEB01, P00317, GBI/0318 …" />
      {err && <p className="text-sm font-medium text-red-700" role="alert">{err}</p>}
      {rows === null && !err ? <Loading text="Looking…" inline /> : <ul className="space-y-2" aria-label="Older batches">
        {!q && !!rows?.length && <li className="text-sm font-semibold text-slate-700">Looks like the same run</li>}
        {show.map((c) => { const w = why(c, pieces); return (
          <li key={c.batch_id}><label className={`flex min-h-14 cursor-pointer items-start gap-3 rounded-2xl p-3 ring-1 ring-inset ${on(c) ? 'bg-slate-500/10 ring-slate-900' : 'bg-white ring-slate-200'}`}>
            <input type="checkbox" className="mt-0.5 h-6 w-6 shrink-0" checked={on(c)} onChange={() => onTick(c)} aria-label={`${c.batch_no ?? ''} ${span(c.lo, c.hi)}`} />
            <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-x-2 gap-y-0.5"><PeCode no={c.batch_no} hint={{ kind: 'batch', machine: c.machine, run: c.run }} />{c.kodllin && <Pill tone="violet">Kodllin</Pill>}{w.strong && <Pill tone="green">Best match</Pill>}</span>
              <span className="mt-0.5 block text-sm font-medium text-slate-800">{span(c.lo, c.hi)}{c.n < c.hi - c.lo + 1 ? ` (${c.n} of them)` : ''} · {hoursText(c.hours)}</span>
              <span className="block text-xs tabular-nums text-slate-600">{[month(c.start) === month(c.end) ? month(c.start) : `${month(c.start)} – ${month(c.end)}`, c.pieces && `${c.pieces} pcs`, c.h_out != null && `ended at ${Number(c.h_out).toFixed(2)} mm`, c.w_out != null && `${Number(c.w_out).toFixed(1)} ct`].filter(Boolean).join(' · ')}</span>
              {w.t && <span className="block text-xs text-slate-600">{w.t}</span>}{c.used_by && !on(c) && <span className="block text-xs font-medium text-amber-800">Linked to <PeCode no={c.used_by} serial={false} /> already</span>}</span></label></li>); })}
        {!show.length && rows !== null && !err && <li className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">{q ? `Nothing found for “${q.trim()}”. Try the machine and run (PE23 FEB01) or the old batch no.` : 'No older batch looks like this run. Search by machine and run, or the old batch no.'}</li>}</ul>}
    </Sheet>);
}
