'use client';
// Kodllin migration workbench (owner 24-12-2026): which batches still miss their earlier cycles, which are joined, which are only an archive. The best match can be
// linked with one tap, other batches searched, and what Kodllin never had is typed in from the paper sheet.
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import HistoryPicker from '@/components/HistoryPicker';
import { PeCode } from '@/components/PeCode';
import SheetCycles from '@/components/SheetCycles';
import { usePinGate } from '@/components/SignOff';
import { Button, Loading, nameMatch, Pill } from '@/components/ui';
import { memItem } from '@/lib/answer';
import { memGet } from '@/lib/db';
import { act } from '@/lib/floor';
import { peShown } from '@/lib/peNames';
import { bench, BENCH_TABS, type BenchRow, type Candidate, cyclesText, hoursText, ranges, type Story } from '@/lib/runHistory';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useKept } from '@/lib/keep';

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: '2-digit' }) : '—');
const box = 'h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 text-sm'; const hintOf = (b: { machine: string | null; run: string | null }) => ({ kind: 'batch' as const, machine: b.machine, run: b.run });
const span = (lo: number, hi: number) => (lo === hi ? `cycle ${lo}` : `cycles ${lo}–${hi}`);

export default function HistoryBench() {
  const { person, online } = useSession(); const { gate, pinEl } = usePinGate(); const [err, setErr] = useState('');
  const [data, setData] = useState<BenchRow[] | null>(() => memGet<BenchRow[]>('history_bench') ?? null);
  const load = useCallback(async () => { const { data: d, error } = await supabase().rpc('history_workbench'); if (error) return setErr(navigator.onLine ? error.message.replace(/_/g, ' ') : 'The workbench needs internet.'); setErr(''); setData((d ?? []) as BenchRow[]); memItem('history_bench', d ?? []); }, []);
  useEffect(() => { if (online) void load(); }, [online, load]);
  const [tab, setTab] = useKept<(typeof BENCH_TABS)[number][0]>('bench.tab', 'todo'); const [machine, setMachine] = useKept('bench.machine', ''); const [from, setFrom] = useKept('bench.from', ''); const [to, setTo] = useKept('bench.to', ''); const [q, setQ] = useState(''); const [max, setMax] = useState(40);
  const [pick, setPick] = useState<BenchRow | null>(null); const [ticked, setTicked] = useState<Candidate[]>([]); const [sheet, setSheet] = useState<{ r: BenchRow; have: Story['cycles'] } | null>(null); const [msg, setMsg] = useState('');
  const b = useMemo(() => (data ? bench(data, { machine, from, to, q }, (x, t) => nameMatch(x, t)) : null), [data, machine, from, to, q]);
  const link = (r: BenchRow, ids: string[], after?: () => void) => person && gate(`Link earlier cycles · ${peShown(r.batch_no, hintOf(r)).code}`, async (who) => { await act('history.link', { batch_id: r.batch_id, add: ids, remove: [], signed_by: who.id }, person.id); after?.(); await load(); });
  const openSheet = async (r: BenchRow) => { setMsg(''); const { data: s, error } = await supabase().rpc('batch_timeline', { p_batch: r.batch_id }); if (error || !s) return setMsg('Could not read this batch. Check the internet and try again.'); setSheet({ r, have: (s as Story).cycles }); };
  if (!b) return err ? <p className="text-sm font-medium text-red-700" role="alert">{err}</p> : <Loading text="Loading…" />;
  const rows = b.by[tab]; const pct = b.total ? Math.round((b.done / b.total) * 100) : 100; const filtered = !!(machine || from || to || q);
  return (
    <div className="space-y-3">
      <section className="surface rounded-2xl p-4" aria-label="Reconciliation">
        <div className="flex items-baseline justify-between gap-3"><h2 className="font-semibold">Batches that began before this app</h2><p className="shrink-0 text-sm text-slate-600"><b className="text-2xl tabular-nums text-slate-900">{b.done}</b> of {b.total} complete</p></div>
        <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Complete"><div className="h-full rounded-full bg-emerald-600" style={{ width: `${pct}%` }} /></div>
        <p className="mt-2 text-sm text-slate-600">{b.missing ? `${b.missing} earlier cycle${b.missing === 1 ? '' : 's'} still missing in ${b.total - b.done} batch${b.total - b.done === 1 ? '' : 'es'} in work.` : 'Every batch in work has its whole history.'}</p>
      </section>
      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1" role="tablist" aria-label="Which batches">{BENCH_TABS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => { setTab(k); setMax(40); }} className={`min-h-12 rounded-xl px-1 text-sm font-semibold leading-tight ${tab === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-700'}`}>{l}<span className="block text-xs font-normal tabular-nums">{b.by[k].length}</span></button>)}</div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><input className={`${box} col-span-2 sm:col-span-1`} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="PE23 FEB01, P00324 …" aria-label="Search batches" />
        <select className={`${box} col-span-2 sm:col-span-1`} value={machine} onChange={(e) => setMachine(e.target.value)} aria-label="Machine"><option value="">All machines</option>{b.machines.map((m) => <option key={m}>{m}</option>)}</select>
        <label className="text-xs font-medium text-slate-600 sm:flex sm:items-center sm:gap-2">Started from<input type="date" className={box} value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label><label className="text-xs font-medium text-slate-600 sm:flex sm:items-center sm:gap-2">to<input type="date" className={box} value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label></div>
      {filtered && <button type="button" className="min-h-11 text-sm font-semibold text-sky-700 underline" onClick={() => { setMachine(''); setFrom(''); setTo(''); setQ(''); }}>Clear the filters</button>}
      {msg && <p className="text-sm font-medium text-red-700" role="alert">{msg}</p>}
      <ul className="space-y-3" aria-label="Batches">{rows.slice(0, max).map((r) => (
        <li key={r.batch_id} className="surface space-y-2 rounded-2xl p-4" data-batch={r.batch_no ?? ''}>
          <div className="flex items-start justify-between gap-2"><Link href={`/batch?id=${r.batch_id}`} className="min-w-0"><PeCode no={r.batch_no} hint={hintOf(r)} /></Link><span className="flex shrink-0 gap-1">{r.kodllin && <Pill tone="violet">Kodllin</Pill>}{r.live ? <Pill tone="green">In work</Pill> : <Pill>{r.status}</Pill>}</span></div>
          <p className="text-sm tabular-nums text-slate-700">{[r.now && r.now !== r.machine ? `now on ${r.now}` : null, r.last != null && (r.first === r.last ? `cycle ${r.last}` : `cycles ${r.first}–${r.last}`), `from ${day(r.start)}`, r.pieces && `${r.pieces} pcs`, tab === 'archived' && r.hours ? hoursText(r.hours) : null].filter(Boolean).join(' · ')}</p>
          {r.missing.length > 0 && <p className={`text-sm font-semibold ${r.live ? 'text-amber-900' : 'text-slate-600'}`}>{r.live ? `Missing: ${cyclesText(r.missing)}` : `Kodllin has no ${cyclesText(r.missing)}`}</p>}
          {r.links.length > 0 && <p className="text-sm text-slate-700">Joined: {r.links.map((l, i) => <span key={l.batch_id}>{i ? ', ' : ''}<PeCode no={l.batch_no} hint={hintOf(l)} /> ({span(l.lo, l.hi)})</span>)}</p>}
          {r.sheet.length > 0 && <p className="text-sm text-slate-700"><Pill tone="amber">Paper sheet</Pill> cycle{r.sheet.length === 1 ? '' : 's'} {ranges(r.sheet)}</p>}
          {r.next.length > 0 && <p className="text-sm text-slate-700">Goes on as {r.next.map((l, i) => <span key={l.batch_id}>{i ? ', ' : ''}<PeCode no={l.batch_no} hint={hintOf(l)} /></span>)}</p>}
          {!!r.match?.length && <div className="rounded-xl bg-emerald-500/10 p-3 text-sm text-emerald-900"><p className="font-semibold">Same machine and run in Kodllin</p><ul className="mt-1 space-y-0.5">{r.match.map((c) => <li key={c.batch_id}><PeCode no={c.batch_no} hint={hintOf(c)} /> · {span(c.lo, c.hi)} · {hoursText(c.hours)}{c.pieces ? ` · ${c.pieces} pcs` : ''}</li>)}</ul>
            <div className="mt-2"><Button full onClick={() => link(r, r.match!.map((c) => c.batch_id))}>Link {r.match.length === 1 ? 'it' : `all ${r.match.length}`} · PIN</Button></div></div>}
          {(tab === 'todo' || r.sheet.length > 0) && <div className={`grid gap-2 ${tab === 'todo' ? 'grid-cols-2' : ''}`}>{tab === 'todo' && <Button kind="secondary" onClick={() => { setTicked([]); setPick(r); }}>Search Kodllin</Button>}<Button kind="secondary" onClick={() => void openSheet(r)}>{r.sheet.length && !r.missing.length ? 'Correct the sheet cycles' : 'Add from sheet'}</Button></div>}
        </li>))}
        {!rows.length && <li className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">{filtered ? 'No batch fits these filters.' : tab === 'todo' ? 'Nothing left to do: every batch in work has its earlier cycles.' : 'Nothing here yet.'}</li>}</ul>
      {rows.length > max && <Button kind="secondary" full onClick={() => setMax((n) => n + 60)}>Show {Math.min(60, rows.length - max)} more</Button>}
      {pick && <HistoryPicker batchId={pick.batch_id} pieces={pick.pieces} ticked={ticked} onTick={(c) => setTicked((x) => (x.some((y) => y.batch_id === c.batch_id) ? x.filter((y) => y.batch_id !== c.batch_id) : [...x, c]))} close={() => setPick(null)}
        footer={<Button big full disabled={!ticked.length} onClick={() => link(pick, ticked.map((c) => c.batch_id), () => setPick(null))}>{ticked.length ? `Link ${ticked.length} batch${ticked.length === 1 ? '' : 'es'}` : 'Tick a batch'} · PIN</Button>} />}
      {sheet && <SheetCycles batchId={sheet.r.batch_id} name={peShown(sheet.r.batch_no, hintOf(sheet.r)).code} missing={sheet.r.missing} have={sheet.have} machine={sheet.r.machine} run={sheet.r.run} pieces={sheet.r.pieces} close={() => setSheet(null)} done={() => { setSheet(null); void load(); }} />}
      {pinEl}
    </div>);
}
