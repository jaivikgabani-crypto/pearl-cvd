'use client';
// Kodllin backlog workbench (owner 24-12-2026, 25-12-2026): which batches still miss their earlier cycles, which are still growing in Kodllin, which are joined, which are only an archive.
// The best set of older batches is found by the pieces and looked at before it is linked; what Kodllin never had is typed in from the paper sheet, cycle by cycle.
// "Archive" only puts rows out of the way (a reason, PIN, can be taken back): stock and batch stay as they are. Finished Kodllin batches are in the archive by themselves.
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import HistoryMatch from '@/components/HistoryMatch';
import { PeCode } from '@/components/PeCode';
import Sheet from '@/components/Sheet';
import SheetCycles from '@/components/SheetCycles';
import { usePinGate } from '@/components/SignOff';
import { Button, Loading, nameMatch, Pill } from '@/components/ui';
import { memItem } from '@/lib/answer';
import { memGet } from '@/lib/db';
import { act } from '@/lib/floor';
import { peShown } from '@/lib/peNames';
import { bench, BENCH_TABS, type BenchRow, type Candidate, cyclesText, hoursText, piecesText, pickSet, ranges, type Story } from '@/lib/runHistory';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useKept } from '@/lib/keep';

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: '2-digit' }) : '—');
const box = 'h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 text-sm'; const hintOf = (b: { machine: string | null; run: string | null }) => ({ kind: 'batch' as const, machine: b.machine, run: b.run });
const span = (lo: number, hi: number) => (lo === hi ? `cycle ${lo}` : `cycles ${lo}–${hi}`);
const WHY = ['Nothing more to add', 'Test batch', 'Entered twice', 'Closed in Kodllin'];
const TIP: Record<string, string> = { todo: 'In work here, but earlier cycles are missing.', open: 'Came from Kodllin and still grows there. Nothing is missing.', linked: 'Joined with their earlier cycles, or complete.', archived: 'Finished in Kodllin, or put away by hand. Still found by every search.' };

export default function HistoryBench() {
  const { person, online } = useSession(); const { gate, pinEl } = usePinGate(); const [err, setErr] = useState('');
  const [data, setData] = useState<BenchRow[] | null>(() => memGet<BenchRow[]>('history_bench') ?? null);
  const load = useCallback(async () => { const { data: d, error } = await supabase().rpc('history_workbench'); if (error) return setErr(navigator.onLine ? error.message.replace(/_/g, ' ') : 'The workbench needs internet.'); setErr(''); setData((d ?? []) as BenchRow[]); memItem('history_bench', d ?? []); }, []);
  useEffect(() => { if (online) void load(); }, [online, load]);
  const [tab, setTab] = useKept<(typeof BENCH_TABS)[number][0]>('bench.tab', 'todo'); const [machine, setMachine] = useKept('bench.machine', ''); const [from, setFrom] = useKept('bench.from', ''); const [to, setTo] = useKept('bench.to', ''); const [q, setQ] = useState(''); const [max, setMax] = useState(40);
  const [match, setMatch] = useState<{ id: string; name: string; ids: string[] } | null>(null); const [sheet, setSheet] = useState<{ r: BenchRow; have: Story['cycles']; first?: number } | null>(null); const [msg, setMsg] = useState('');
  const [dates, setDates] = useState(false); const [sel, setSel] = useState<string[] | null>(null); const [why, setWhy] = useState<string | null>(null); const [undo, setUndo] = useState<{ ids: string[]; on: boolean } | null>(null);
  // a piece, chocolate or packet number is not on the rows: the server knows in which batches it stood
  const [found, setFound] = useState<{ q: string; ids: string[] }>({ q: '', ids: [] }); const word = q.trim();
  useEffect(() => { if (word.length < 3) return; let stop = false; const t = setTimeout(() => { void supabase().rpc('history_search', { p_batch: null, p_q: word, p_limit: 60 }).then(({ data: d }) => { if (!stop) setFound({ q: word, ids: ((d ?? []) as Candidate[]).map((x) => x.batch_id) }); }); }, 350); return () => { stop = true; clearTimeout(t); }; }, [word]);
  const b = useMemo(() => (data ? bench(data, { machine, from, to, q, ids: found.q === word ? found.ids : [] }, (x, t) => nameMatch(x, t)) : null), [data, machine, from, to, q, word, found]);
  const live = useMemo(() => new Set((data ?? []).filter((r) => r.live).map((r) => r.batch_id)), [data]);
  const best = useMemo(() => new Map((data ?? []).filter((r) => r.tab === 'todo' && r.cands?.length).map((r) => [r.batch_id, pickSet({ have: r.have, missing: r.missing, pieces: r.pieces, seen: r.seen ?? 0 }, r.cands!)])), [data]);
  const nameOf = (r: { batch_no: string | null; machine: string | null; run: string | null }) => peShown(r.batch_no, hintOf(r)).code;
  const archive = (ids: string[], on: boolean, reason: string) => person && gate(on ? `Archive ${ids.length} batch${ids.length === 1 ? '' : 'es'}` : `Take ${ids.length} batch${ids.length === 1 ? '' : 'es'} back`, async (who) => { await act('history.archive', { batch_ids: ids, on, reason, signed_by: who.id }, person.id); setSel(null); setWhy(null); setUndo({ ids, on }); await load(); });
  const openSheet = async (r: BenchRow, first?: number) => { setMsg(''); const { data: s, error } = await supabase().rpc('batch_timeline', { p_batch: r.batch_id }); if (error || !s) return setMsg('Could not read this batch. Check the internet and try again.'); setSheet({ r, first, have: (s as Story).cycles }); };
  if (!b) return err ? <p className="text-sm font-medium text-red-700" role="alert">{err}</p> : <Loading text="Loading…" />;
  const rows = b.by[tab]; const can = person?.role === 'admin'; const tickable = rows.filter((r) => (tab === 'archived' ? !!r.archive : true)); const pct = b.total ? Math.round((b.done / b.total) * 100) : 100; const filtered = !!(machine || from || to || q);
  return (
    <div className="space-y-3">
      <section className="surface rounded-2xl p-4" aria-label="Reconciliation">
        <div className="flex items-baseline justify-between gap-3"><h2 className="font-semibold">Batches that began before this app</h2><p className="shrink-0 text-sm text-slate-600"><b className="text-2xl tabular-nums text-slate-900">{b.done}</b> of {b.total} complete</p></div>
        <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Complete"><div className="h-full rounded-full bg-emerald-600" style={{ width: `${pct}%` }} /></div>
        <p className="mt-2 text-sm text-slate-600">{b.missing ? `${b.missing} earlier cycle${b.missing === 1 ? '' : 's'} still missing in ${b.total - b.done} batch${b.total - b.done === 1 ? '' : 'es'} in work.` : 'Every batch in work has its whole history.'}</p>
      </section>
      <div className="grid grid-cols-4 gap-1 rounded-2xl bg-slate-100 p-1" role="tablist" aria-label="Which batches">{BENCH_TABS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => { setTab(k); setMax(40); setSel(null); }} className={`flex min-h-14 flex-col justify-between rounded-xl px-1 py-1.5 text-[13px] font-semibold leading-tight sm:text-sm ${tab === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-700'}`}>{l}<span className="block text-xs font-normal tabular-nums">{b.by[k].length}</span></button>)}</div>
      <p className="text-sm text-slate-600">{TIP[tab]}</p>
      <div className="flex gap-2"><input className={`${box} flex-1`} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Run, batch or piece no." aria-label="Search batches" />
        <select className={`${box} max-w-[9.5rem] shrink-0`} value={machine} onChange={(e) => setMachine(e.target.value)} aria-label="Machine"><option value="">All machines</option>{b.machines.map((m) => <option key={m}>{m}</option>)}</select></div>
      {(dates || from || to) && <div className="grid grid-cols-2 gap-2"><label className="text-xs font-medium text-slate-600 sm:flex sm:items-center sm:gap-2">Started from<input type="date" className={box} value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label><label className="text-xs font-medium text-slate-600 sm:flex sm:items-center sm:gap-2">to<input type="date" className={box} value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label></div>}
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4">{filtered ? <button type="button" className="min-h-11 text-sm font-semibold text-sky-700 underline" onClick={() => { setMachine(''); setFrom(''); setTo(''); setQ(''); setDates(false); }}>Clear the filters</button> : <button type="button" className="min-h-11 text-sm font-semibold text-sky-700 underline" aria-expanded={dates} onClick={() => setDates(!dates)}>{dates ? 'Hide the dates' : 'Filter by date'}</button>}
        {can && tickable.length > 0 && (sel ? <span className="flex gap-4"><button type="button" className="min-h-11 text-sm font-semibold text-sky-700 underline" onClick={() => setSel(sel.length === tickable.length ? [] : tickable.map((r) => r.batch_id))}>{sel.length === tickable.length ? 'Tick none' : `Tick all ${tickable.length}`}</button><button type="button" className="min-h-11 text-sm font-semibold text-slate-700 underline" onClick={() => setSel(null)}>Cancel</button></span>
          : <button type="button" className="min-h-11 text-sm font-semibold text-sky-700 underline" onClick={() => { setSel([]); setUndo(null); }}>{tab === 'archived' ? 'Take some back' : 'Tick to archive'}</button>)}</div>
      {undo && <div role="status" className="flex min-h-12 items-center justify-between gap-3 rounded-xl bg-emerald-500/10 px-4 py-2 text-sm font-medium text-emerald-900"><span>{undo.ids.length} batch{undo.ids.length === 1 ? '' : 'es'} {undo.on ? 'archived' : 'taken back'}. Stock did not change.</span>{undo.on && <button type="button" className="min-h-10 shrink-0 font-semibold underline" onClick={() => archive(undo.ids, false, '')}>Undo</button>}</div>}
      {msg && <p className="text-sm font-medium text-red-700" role="alert">{msg}</p>}
      <ul className="space-y-3" aria-label="Batches">{rows.slice(0, max).map((r) => { const set = best.get(r.batch_id) ?? []; const fills = r.missing.filter((x) => set.some((c) => c.nos.includes(x))); const left = r.missing.filter((x) => !fills.includes(x)); const may = (r.cands?.length ?? 0) - set.length; const on = !!sel?.includes(r.batch_id); const canTick = !!sel && tickable.includes(r); const code = nameOf(r); return (
        <li key={r.batch_id} className={`surface space-y-2 rounded-2xl p-4 ${on ? 'ring-2 ring-sky-600' : ''}`} data-batch={r.batch_no ?? ''}>
          <div className="flex items-start justify-between gap-2">{canTick && <label className="-m-2 flex h-11 w-11 shrink-0 items-center justify-center"><input type="checkbox" className="h-6 w-6" checked={on} onChange={() => setSel(on ? sel!.filter((x) => x !== r.batch_id) : [...sel!, r.batch_id])} aria-label={`Tick ${r.batch_no ?? ''}`} /></label>}
            <Link href={`/batch?id=${r.batch_id}`} className="min-w-0 flex-1"><PeCode no={r.batch_no} hint={hintOf(r)} /></Link><span className="flex shrink-0 gap-1">{r.kodllin && <Pill tone="violet">Kodllin</Pill>}{r.live ? <Pill tone="green">In work</Pill> : <Pill>{r.status}</Pill>}</span></div>
          <p className="text-sm tabular-nums text-slate-700">{[r.now && r.now !== r.machine ? `now on ${r.now}` : null, r.last != null && (r.first === r.last ? `cycle ${r.last}` : `cycles ${r.first}–${r.last}`), `from ${day(r.start)}`, r.pieces && `${r.pieces} pcs`, tab === 'archived' && r.hours ? hoursText(r.hours) : null].filter(Boolean).join(' · ')}</p>
          {r.archive && <p className="text-sm text-slate-700">Put away: {r.archive.reason}<span className="text-slate-600"> · {[r.archive.by, day(r.archive.at)].filter(Boolean).join(', ')}</span></p>}
          {r.twin && <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-900">Also in stock as <Link href={`/batch?id=${r.twin.batch_id}`} className="font-semibold underline"><PeCode no={r.twin.batch_no} hint={hintOf(r.twin)} /></Link>: same machine, pieces, ct and end day. Probably one batch counted twice.</p>}
          {r.missing.length > 0 && <p className={`text-sm font-semibold ${r.live ? 'text-amber-900' : 'text-slate-600'}`}>{r.live ? `Missing: ${cyclesText(r.missing)}` : `Kodllin has no ${cyclesText(r.missing)}`}</p>}
          {r.links.length > 0 && <p className="text-sm text-slate-700">Joined: {r.links.map((l, i) => <span key={l.batch_id}>{i ? ', ' : ''}<PeCode no={l.batch_no} hint={hintOf(l)} /> ({span(l.lo, l.hi)})</span>)}</p>}
          {r.sheet.length > 0 && <p className="text-sm text-slate-700"><Pill tone="amber">Paper sheet</Pill> cycle{r.sheet.length === 1 ? '' : 's'} {ranges(r.sheet)}</p>}
          {r.next.length > 0 && <p className="text-sm text-slate-700">Goes on as {r.next.map((l, i) => <span key={l.batch_id}>{i ? ', ' : ''}<PeCode no={l.batch_no} hint={hintOf(l)} /></span>)}</p>}
          {!!r.went?.length && !sel && <div className="rounded-xl bg-sky-500/10 p-3 text-sm text-sky-900">{(r.went.some((w) => live.has(w.batch_id)) ? r.went.filter((w) => live.has(w.batch_id)) : r.went.slice(0, 1)).map((w) => <div key={w.batch_id} className="flex items-center justify-between gap-2"><p className="min-w-0">{w.same} of its pieces are in <PeCode no={w.batch_no} hint={hintOf(w)} /></p><button type="button" className="min-h-11 shrink-0 font-semibold underline" onClick={() => setMatch({ id: w.batch_id, name: nameOf(w), ids: [r.batch_id] })}>Look</button></div>)}</div>}
          {set.length > 0 && <div className="rounded-xl bg-emerald-500/10 p-3 text-sm text-emerald-900"><p className="font-semibold">Kodllin has {cyclesText(fills)}</p><ul className="mt-1 space-y-1">{set.map((c) => <li key={c.batch_id}><PeCode no={c.batch_no} hint={hintOf(c)} /> · C{ranges(c.nos)}<span className="block text-xs">{piecesText(c, r.pieces ?? 0) || 'same machine and run name; pieces cannot be compared'}</span></li>)}</ul></div>}
          {tab === 'todo' && !sel && <><Button full kind={set.length ? 'primary' : 'secondary'} onClick={() => setMatch({ id: r.batch_id, name: code, ids: [] })}>{set.length ? `Look at the match${set.length > 1 ? ` (${set.length} batches)` : ''}` : may > 0 ? `Look at ${may} possible batch${may === 1 ? '' : 'es'}` : 'Search Kodllin'}</Button>
            <div className="flex flex-wrap gap-2">{(set.length ? left : r.missing).map((no, i, all) => <button key={no} type="button" aria-label={`Fill cycle ${no} from sheet`} onClick={() => void openSheet(r, no)} className="press min-h-11 rounded-xl bg-white px-3 text-sm font-semibold text-sky-700 ring-1 ring-inset ring-sky-600/50">{all.length > 3 && i ? `+ C${no}` : `+ Fill cycle ${no}${all.length === 1 ? ' from sheet' : ''}`}</button>)}</div></>}
          {tab !== 'todo' && !sel && r.sheet.length > 0 && <Button kind="secondary" onClick={() => void openSheet(r, r.sheet[0])}>Correct the sheet cycles</Button>}
        </li>); })}
        {!rows.length && <li className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">{filtered ? 'No batch fits these filters.' : tab === 'todo' ? 'Nothing left to do: every batch in work has its earlier cycles.' : tab === 'open' ? 'No batch grows in Kodllin only.' : 'Nothing here yet.'}</li>}</ul>
      {rows.length > max && <Button kind="secondary" full onClick={() => setMax((n) => n + 60)}>Show {Math.min(60, rows.length - max)} more</Button>}
      {tab === 'todo' && b.unsure.length > 0 && <details className="surface rounded-2xl p-4"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Old stock: cycle number not checked ({b.unsure.length})</summary>
        <p className="text-sm text-slate-600">These were counted in as &quot;cycle 1&quot; when the app started, and nobody wrote which cycle it really was. If one was cycle 4, open the batch and use Admin fix → cycle number; the missing cycles then show up above.</p>
        <ul className="mt-2 divide-y divide-slate-100">{b.unsure.map((r) => <li key={r.batch_id}><Link href={`/batch?id=${r.batch_id}`} className="flex min-h-12 items-center justify-between gap-3 py-2"><span className="min-w-0"><PeCode no={r.batch_no} hint={hintOf(r)} />{(r.twin || r.note) && <span className="block truncate text-xs text-slate-600">{r.twin ? `Also in stock as ${nameOf(r.twin)}` : r.note}</span>}</span><span className="shrink-0 text-sm tabular-nums text-slate-600">{r.pieces ? `${r.pieces} pcs` : ''} ›</span></Link></li>)}</ul></details>}
      {sel && sel.length > 0 && <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+5rem)] z-20"><Button big full onClick={() => (tab === 'archived' ? archive(sel, false, '') : setWhy(''))}>{tab === 'archived' ? `Take ${sel.length} back · PIN` : `Archive ${sel.length} batch${sel.length === 1 ? '' : 'es'}`}</Button></div>}
      {why !== null && sel && <Sheet label="Archive batches" title={`Archive ${sel.length} batch${sel.length === 1 ? '' : 'es'}`} close={() => setWhy(null)} footer={<Button big full disabled={why.trim().length < 3} onClick={() => archive(sel, true, why.trim())}>Archive · PIN</Button>}>
        <p className="text-sm text-slate-600">They leave this list and the counter. Stock, the batch and its machine stay as they are, every search still finds them, and you can take them back.</p>
        <div className="flex flex-wrap gap-2">{WHY.map((w) => <button key={w} type="button" aria-pressed={why === w} onClick={() => setWhy(w)} className={`press min-h-11 rounded-full px-4 text-sm font-semibold ${why === w ? 'bg-slate-900 text-white' : 'ring-1 ring-inset ring-slate-300'}`}>{w}</button>)}</div>
        <label className="block text-sm font-medium">Reason<input className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3" value={why} onChange={(e) => setWhy(e.target.value)} /></label></Sheet>}
      {match && <HistoryMatch batchId={match.id} name={match.name} ids={match.ids} close={() => setMatch(null)} done={() => { setMatch(null); void load(); }} />}
      {sheet && <SheetCycles key={sheet.first} first={sheet.first} batchId={sheet.r.batch_id} name={peShown(sheet.r.batch_no, hintOf(sheet.r)).code} missing={sheet.r.missing} have={sheet.have} machine={sheet.r.machine} run={sheet.r.run} pieces={sheet.r.pieces} close={() => setSheet(null)} done={() => { setSheet(null); void load(); }} />}
      {pinEl}
    </div>);
}
