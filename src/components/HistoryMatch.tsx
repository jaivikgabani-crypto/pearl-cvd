'use client';
// A look before linking (owner 25-12-2026): the older batches that fill the missing cycles, together, as one line of cycles: which pieces they share, whether dates and heights go on from
// one to the next, and what the sheet still has to give. The best set is ticked; others can be ticked or searched. Read only until the PIN.
import { useCallback, useEffect, useMemo, useState } from 'react';
import HistoryPicker from '@/components/HistoryPicker';
import { PeCode } from '@/components/PeCode';
import Sheet from '@/components/ui/Sheet';
import { usePinGate } from '@/components/SignOff';
import { Button, Loading, Pill } from '@/components/ui';
import { act } from '@/lib/floor';
import { peShown } from '@/lib/peNames';
import { asCand, type Candidate, cyclesText, life, type Match, type MatchCand, piecesText, pickSet, preview, ranges } from '@/lib/runHistory';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }) : '?'); const mm = (v: number | null) => (v == null ? '—' : Number(v).toFixed(2));
const hint = (b: { machine: string | null; run: string | null }) => ({ kind: 'batch' as const, machine: b.machine, run: b.run }); const nm = (b: { batch_no: string | null; machine: string | null; run: string | null }) => peShown(b.batch_no, hint(b)).code.replace(/ · C\d+$/, '');   // the row says which cycle it is
const HEAD = { ok: ['bg-emerald-500/10 text-emerald-900', '✓ It fits'], look: ['bg-amber-500/10 text-amber-900', '! Look before you link'], bad: ['bg-red-500/10 text-red-800', '✕ This does not fit'] } as const;
const MARK = { ok: ['✓', 'text-emerald-800'], look: ['!', 'text-amber-800'], bad: ['✕', 'text-red-700'], info: ['·', 'text-slate-600'] } as const;

export default function HistoryMatch({ batchId, name, ids, close, done }: { batchId: string; name: string; /** batches somebody ticked already; empty = the best set */ ids: string[]; close: () => void; done: () => void }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate(); const [m, setM] = useState<Match | null | undefined>(undefined); const [err, setErr] = useState(''); const [on, setOn] = useState<string[] | null>(ids.length ? ids : null); const [search, setSearch] = useState<Candidate[] | null>(null);
  const load = useCallback(async (more: string[]) => {
    const [a, b] = await Promise.all([supabase().rpc('history_match', { p_batch: batchId, p_ids: null }), more.length ? supabase().rpc('history_match', { p_batch: batchId, p_ids: more }) : null]); const bad = a.error ?? b?.error;
    if (bad || !a.data) { setErr(bad && navigator.onLine ? bad.message.replace(/_/g, ' ') : 'Looking for older batches needs internet.'); return setM(null); }
    const base = a.data as Match; const extra = ((b?.data as Match | null)?.cands ?? []).filter((x) => !base.cands.some((y) => y.batch_id === x.batch_id)); setErr(''); setM({ ...base, cands: [...base.cands, ...extra] }); }, [batchId]);
  const first = ids.join(); useEffect(() => { void load(first ? first.split(',') : []); }, [load, first]);
  const L = useMemo(() => (m ? life(m.cycles) : null), [m]);
  const best = useMemo(() => (m && L ? pickSet({ have: m.cycles.map((c) => c.no), missing: L.missing, pieces: m.batch.cells || m.batch.pieces, seen: m.seen }, m.cands.map(asCand)).map((c) => c.batch_id) : []), [m, L]);
  const picked = on ?? best; const set = useMemo(() => (m?.cands ?? []).filter((c) => picked.includes(c.batch_id)).sort((a, b) => (a.cycles[0]?.no ?? 0) - (b.cycles[0]?.no ?? 0)), [m, picked]);
  const p = useMemo(() => (m ? preview(m, set, nm) : null), [m, set]); const [all, setAll] = useState(false);
  const tick = (c: MatchCand) => setOn(picked.includes(c.batch_id) ? picked.filter((x) => x !== c.batch_id) : [...picked, c.batch_id]);
  const save = () => person && gate(`Link earlier cycles · ${name}`, async (who) => { await act('history.link', { batch_id: batchId, add: set.map((x) => x.batch_id), remove: [], signed_by: who.id }, person.id); done(); });
  if (search) return <HistoryPicker batchId={batchId} pieces={m?.batch.cells} ticked={search} onTick={(c) => setSearch((x) => (x!.some((y) => y.batch_id === c.batch_id) ? x!.filter((y) => y.batch_id !== c.batch_id) : [...x!, c]))} close={() => setSearch(null)}
    footer={<Button big full disabled={!search.length} onClick={() => { const add = search.map((c) => c.batch_id); setOn([...new Set([...picked, ...add])]); setSearch(null); void load([...new Set([...picked, ...add])]); }}>{search.length ? 'Look at the match' : 'Tick a batch'}</Button>} />;
  const others = (m?.cands ?? []).filter((c) => !picked.includes(c.batch_id)); const shown = [...set, ...(all ? others : others.slice(0, set.length ? 2 : 4))]; const of = m ? m.batch.cells || m.batch.pieces || 0 : 0;
  return (
    <Sheet label="Match preview" title={`${name}: earlier cycles`} close={close} footer={<div className="grid grid-cols-[auto_1fr] gap-2"><Button big kind="secondary" onClick={() => setSearch([])}>Search</Button><Button big full disabled={!set.length || !p?.fills.length} onClick={save}>{set.length ? `Link ${set.length === 1 ? 'it' : `these ${set.length}`} · PIN` : 'Tick a batch'}</Button></div>}>
      {m === undefined ? <Loading text="Looking for the same pieces…" inline /> : err ? <p className="text-sm font-medium text-red-700" role="alert">{err}</p> : m && p && L && <>
        <p className="text-sm text-slate-600">{L.missing.length ? <>Missing: <b className="text-slate-900">{cyclesText(L.missing)}</b> · {of} pieces</> : 'No cycle is missing.'}</p>
        {set.length > 0 && <div className={`rounded-2xl p-3 text-sm ${HEAD[p.level][0]}`} role="status"><p className="text-base font-bold">{HEAD[p.level][1]}</p><p>{p.fills.length ? `Fills ${cyclesText(p.fills)}` : 'Fills no missing cycle'}{p.left.length ? `; ${cyclesText(p.left)} still from the sheet` : ', then nothing is missing'}.</p></div>}
        {set.length > 0 && <ul className="space-y-1.5 text-sm" aria-label="What was checked">{p.checks.map((c) => <li key={c.k} className="flex gap-2"><span className={`w-4 shrink-0 text-center font-bold ${MARK[c.tone][1]}`} aria-label={c.tone}>{MARK[c.tone][0]}</span><span className={`min-w-0 ${c.tone === 'bad' ? 'font-medium text-red-700' : c.tone === 'look' ? 'text-slate-900' : 'text-slate-700'}`}>{c.t}</span></li>)}</ul>}
        {set.length > 0 && <section aria-label="Cycles together"><h3 className="text-sm font-semibold">Cycle by cycle</h3>
          <ol className="mt-1 divide-y divide-slate-100 rounded-2xl ring-1 ring-inset ring-slate-200">{p.rows.map((r, i) => <li key={`${r.no}${r.from?.batch_id ?? ''}${i}`} className="flex items-center gap-3 px-3 py-2 text-sm">
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${!r.c ? 'border-2 border-dashed border-slate-400 text-slate-600' : r.from ? 'bg-violet-600 text-white' : 'bg-sky-700 text-white'}`}>C{r.no}</span>
            {r.c ? <><span className="min-w-0 flex-1"><span className="block truncate font-medium">{r.from ? nm(r.from) : 'This batch'}</span><span className="block text-xs text-slate-600">{[r.c.machine, `${day(r.c.start)} – ${r.c.running ? 'now' : day(r.c.end)}`].filter(Boolean).join(' · ')}</span></span>
              <span className="shrink-0 text-right tabular-nums"><span className="block">{mm(r.c.h_in)} → {r.c.running ? '…' : mm(r.c.h_out)}</span>{r.step != null && <span className={`block text-xs ${r.step > 0.15 || r.step < -1.2 ? 'font-semibold text-amber-800' : 'text-slate-600'}`}>{r.step > 0 ? '+' : r.step < 0 ? '−' : '±'}{Math.abs(r.step).toFixed(2)} since C{r.no - 1}</span>}</span></> : <span className="text-slate-600">not recorded anywhere</span>}</li>)}</ol></section>}
        <section aria-label="Older batches"><h3 className="text-sm font-semibold">{set.length ? 'Ticked batches' : m.cands.length ? 'Nothing fits by itself. Tick what you know is right:' : 'No older batch has these pieces or this name'}</h3>
          {!m.cands.length && <p className="mt-1 text-sm text-slate-600">Search by machine and run (PE23 FEB01), an old batch no. or any piece number{L.missing.length ? ', or fill the cycles from the paper sheet' : ''}.</p>}
          <ul className="mt-1 space-y-2">{shown.map((c) => { const is = picked.includes(c.batch_id); return (
            <li key={c.batch_id}><label className={`flex min-h-14 cursor-pointer items-start gap-3 rounded-2xl p-3 ring-1 ring-inset ${is ? 'bg-sky-500/10 ring-sky-600' : 'bg-white ring-slate-200'}`}><input type="checkbox" className="mt-0.5 h-6 w-6 shrink-0" checked={is} onChange={() => tick(c)} aria-label={`${c.batch_no ?? ''} C${ranges(c.cycles.map((x) => x.no))}`} />
              <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-x-2 gap-y-0.5"><PeCode no={c.batch_no} hint={hint(c)} />{c.kodllin && <Pill tone="violet">Kodllin</Pill>}{best.includes(c.batch_id) && <Pill tone="green">Best match</Pill>}</span>
                <span className="mt-0.5 block text-sm font-medium text-slate-800">C{ranges(c.cycles.map((x) => x.no))} · {piecesText(c, of) || (m.seen ? `none of the ${of} pieces` : c.by_name ? 'same machine and run name' : 'pieces cannot be compared')}</span>
                {c.note && <span className="mt-0.5 line-clamp-3 block text-xs text-slate-600">“{c.note}”</span>}{c.used_by && <span className="block text-xs font-medium text-amber-800">Linked to <PeCode no={c.used_by} serial={false} /> already</span>}</span></label></li>); })}</ul>
          {others.length > shown.length - set.length && <button type="button" onClick={() => setAll(true)} className="press mt-2 min-h-11 w-full rounded-xl text-sm font-semibold text-sky-700 ring-1 ring-inset ring-slate-300">Show {others.length - (shown.length - set.length)} more with some of these pieces</button>}</section>
        {m.batch.note && <p className="text-xs text-slate-600">Note on this batch: “{m.batch.note}”</p>}</>}
      {pinEl}
    </Sheet>);
}
