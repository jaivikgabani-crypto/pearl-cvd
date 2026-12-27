'use client';
// The whole history of a batch or a piece (owner 24-12-2026): Kodllin → paper sheet → this app in one list, with the true cycle numbers, hours added up,
// height and weight step by step. On a batch page the earlier cycles can be linked here.
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import HistoryMatch from '@/components/HistoryMatch';
import HistoryPicker from '@/components/HistoryPicker';
import { PeCode } from '@/components/PeCode';
import SheetCycles from '@/components/SheetCycles';
import { usePinGate } from '@/components/SignOff';
import { Button, Pill } from '@/components/ui';
import { memItem } from '@/lib/answer';
import { peShown } from '@/lib/peNames';
import { memGet } from '@/lib/db';
import { act } from '@/lib/floor';
import { type Candidate, type CycleRow, cyclesText, ERA, type HLink, hoursText, life, ranges, type Story } from '@/lib/runHistory';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

const day = (iso: string | null, y = false) => (iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', ...(y ? { year: '2-digit' } : {}) }) : '?');
const mm = (v: number | null) => (v == null ? '—' : Number(v).toFixed(2)); const DOT = { kodllin: 'bg-violet-600 text-white', sheet: 'bg-amber-700 text-white', live: 'bg-sky-700 text-white' };
const asCandidate = (l: HLink): Candidate => ({ ...l, score: 0, same_run: false, same_machine: false, fits: true, lo: 0, hi: 0, n: 0, start: null, end: null, hours: null, h_out: null, w_out: null, used_by: null });

function Step({ r, own }: { r: CycleRow; own: string | null }) {
  const c = r.c;
  return (
    <li className="relative pb-3 pl-11" aria-label={`Cycle ${c.no}`}>
      <span className={`absolute left-0 top-0 flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold tabular-nums ${DOT[c.era]}`}>C{c.no}</span>
      <div className="flex items-baseline justify-between gap-2"><p className="min-w-0 text-sm font-semibold">{c.machine ?? '—'}<span className="font-normal text-slate-600"> · {day(c.start)} – {c.running ? 'now' : day(c.end, true)}</span></p>
        <p className="shrink-0 text-sm font-semibold tabular-nums">{hoursText(c.hours)}</p></div>
      <p className="text-sm tabular-nums text-slate-800">{mm(c.h_in)} → <b>{c.running ? 'growing' : mm(c.h_out)}</b>{!c.running && c.h_out != null ? ' mm' : ''}{r.grown != null && <span className="text-slate-600"> · {r.grown >= 0 ? '+' : ''}{r.grown.toFixed(2)}{r.rate != null ? ` · ${r.rate.toFixed(1)} µm/h` : ''}</span>}</p>
      <p className="text-xs tabular-nums text-slate-600">{[c.w_out != null && `${Number(c.w_out).toFixed(2)} ct${r.gain != null ? ` (+${r.gain.toFixed(2)})` : ''}`, r.sum != null && `${hoursText(r.sum)} in all`, c.mkb != null && `MKB ${Number(c.mkb)} %`, c.cell != null && `place ${c.cell}`, c.avg && 'batch average', c.by && `typed in by ${c.by}`, c.final && 'final', r.twin && 'number used twice', c.unsure && 'old stock: cycle number not checked'].filter(Boolean).join(' · ')}</p>
      {c.batch_id !== own && <Link href={`/batch?id=${c.batch_id}`} className="inline-flex min-h-8 items-center text-xs"><PeCode no={c.batch_no} hint={{ kind: 'batch', machine: c.machine, run: c.run }} /></Link>}
    </li>);
}

export default function RunHistory({ type, id, canLink = false, canSheet = false, pieces, onStory }: { type: 'batch' | 'seed' | 'block' | 'chocolate'; id: string; canLink?: boolean; /** Admin / Owner: type in a cycle from the paper sheet (0171) */ canSheet?: boolean; pieces?: number | null; onStory?: (n: number) => void }) {
  const key = `story:${type}:${id}`; const { online, person } = useSession(); const { gate, pinEl } = usePinGate();
  const [s, setS] = useState<Story | null | undefined>(() => memGet<Story>(key)); const [all, setAll] = useState(false); const [pick, setPick] = useState(false); const [match, setMatch] = useState<string[] | null>(null); const [sheet, setSheet] = useState<number | null>(null); const [ticked, setTicked] = useState<Candidate[]>([]);
  const load = useCallback(async () => { const { data, error } = await (type === 'batch' ? supabase().rpc('batch_timeline', { p_batch: id }) : supabase().rpc('piece_timeline', { p_type: type, p_id: id }));
    if (!error) { setS((data ?? null) as Story | null); if (data) memItem(key, data); onStory?.((data as Story | null)?.cycles?.length ?? 0); } }, [type, id, key, onStory]);
  useEffect(() => { if (online && id) void load(); }, [online, id, load]);
  if (!s) return null;
  const L = life(s.cycles); const first = s.cycles.length ? Math.min(...s.cycles.map((c) => c.no)) : 0; const mine = s.links.filter((l) => l.of === id); const link = canLink && !!person;
  if (!L.count && !link) return null;
  // a hole is never folded away: it is what somebody has to fill
  const rows = all || L.rows.length <= 5 ? L.rows : L.rows.filter((r, i) => r.kind === 'gap' || i >= L.rows.length - 4); const hidden = L.rows.length - rows.length; const max = Math.max(1, ...L.eras.map((e) => e.hours));
  const open = () => { setTicked(mine.map(asCandidate)); setPick(true); };
  const add = ticked.filter((t) => !mine.some((l) => l.batch_id === t.batch_id)); const gone = mine.filter((l) => !ticked.some((t) => t.batch_id === l.batch_id));
  const takeOff = () => person && gate('Take off the link', async (who) => { await act('history.link', { batch_id: id, add: [], remove: gone.map((x) => x.batch_id), signed_by: who.id }, person.id); setPick(false); await load(); });
  const name = peShown(s.batch?.batch_no, s.batch ? { kind: 'batch', machine: s.batch.machine, run: s.batch.run } : undefined).code;
  return (
    <section className="surface space-y-3 rounded-2xl p-4" aria-label="Whole history">
      <div className="flex items-start justify-between gap-3"><h2 className="font-semibold">Whole history</h2>{link && <button type="button" onClick={() => (mine.length ? open() : setMatch([]))} className="press -my-1 min-h-10 rounded-full px-3 text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300">{mine.length ? 'Change links' : 'Link earlier cycles'}</button>}</div>
      {L.count > 0 && <>
        <dl className="grid grid-cols-3 gap-2 text-center">{([['Cycles', String(L.last), L.missing.length ? `${L.missing.length} not recorded` : 'all recorded'], ['Hours', L.hours ? Math.round(L.hours).toLocaleString('en-IN') : '—', L.unknownHours ? `${L.unknownHours} cycle${L.unknownHours === 1 ? '' : 's'} unknown` : 'in all'],
          L.grown ? ['Grown', `${L.grown.mm >= 0 ? '+' : ''}${L.grown.mm.toFixed(2)}`, L.grown.known < L.grown.of ? `mm, ${L.grown.known} of ${L.grown.of} cycles` : `mm in ${L.grown.of} cycle${L.grown.of === 1 ? '' : 's'}`] : ['Height', L.h ? mm(L.h[1]) : '—', L.h ? `from ${mm(L.h[0])} mm` : 'mm']] as const).map(([k, v, sub]) => <div key={k} className="min-w-0 rounded-xl bg-slate-500/5 px-1 py-2"><dt className="text-[11px] font-medium text-slate-600">{k}</dt><dd className="text-xl font-bold tabular-nums">{v}</dd><dd className="truncate text-[11px] text-slate-600">{sub}</dd></div>)}</dl>
        <ul className="flex gap-1" aria-label="Where it was recorded">{L.eras.map((e, i) => <li key={i} className="min-w-16" style={{ flexGrow: Math.max(1, (e.hours / max) * 6) }}><span className={`block h-1.5 rounded-full ${ERA[e.era].bar}`} aria-hidden /><span className="mt-1 block text-xs font-semibold text-slate-800">{ERA[e.era].label}</span><span className="block text-[11px] tabular-nums text-slate-600">C{ranges(e.nos)}{e.hours ? ` · ${hoursText(e.hours)}` : ''}</span></li>)}</ul>
        {hidden > 0 && <button type="button" onClick={() => setAll(true)} className="press min-h-11 w-full rounded-xl text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300">Show the {hidden} earlier step{hidden === 1 ? '' : 's'}</button>}
        <ol className="relative before:absolute before:bottom-4 before:left-[15px] before:top-2 before:w-0.5 before:bg-slate-200">{rows.map((r) => r.kind === 'cycle' ? <Step key={r.c.id} r={r} own={type === 'batch' ? id : null} />
          : <li key={`g${r.from}`} className="relative pb-3 pl-11"><span className="absolute left-0 top-0 flex h-8 w-8 items-center justify-center rounded-full border-2 border-dashed border-slate-400 bg-white text-xs font-semibold text-slate-600">?</span>
            <p className="pt-1.5 text-sm text-slate-700">{r.from === r.to ? `Cycle ${r.from}` : `Cycles ${r.from}–${r.to}`} not recorded</p>
            {canSheet && <div className="mt-1.5 flex flex-wrap gap-2">{Array.from({ length: r.to - r.from + 1 }, (_, i) => r.from + i).map((no, i, a) => <button key={no} type="button" aria-label={`Fill cycle ${no} from sheet`} onClick={() => setSheet(no)} className="press min-h-11 rounded-xl bg-white px-3 text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-900">{a.length > 3 ? (i ? `+ C${no}` : `+ Fill C${no}`) : `+ Fill cycle ${no}${a.length === 1 ? ' from sheet' : ''}`}</button>)}</div>}</li>)}</ol></>}
      {canSheet && !L.missing.length && s.cycles.some((c) => c.era === 'sheet' && c.batch_id === id) && <button type="button" onClick={() => setSheet(s.cycles.find((c) => c.era === 'sheet' && c.batch_id === id)!.no)} className="min-h-10 text-sm font-semibold text-slate-900 underline">Correct the sheet cycles</button>}
      {link && !mine.length && first > 1 && <div className="rounded-xl bg-amber-500/10 p-3 text-sm text-amber-900" role="status">This batch starts at cycle {first}. Its earlier cycles may be in Kodllin.<div className="mt-2"><Button kind="secondary" onClick={() => setMatch([])}>Find {cyclesText(L.missing.filter((x) => x < first))}</Button></div></div>}
      {mine.length > 0 && <p className="text-xs leading-relaxed text-slate-600">Earlier cycles from {mine.map((l, i) => <span key={l.id}>{i ? ', ' : ''}<PeCode no={l.batch_no} hint={{ kind: 'batch', machine: l.machine, run: l.run }} /></span>)}{mine[0].by ? ` · linked by ${mine[0].by}, ${day(mine[0].at)}` : ''}</p>}
      {s.next.length > 0 && <p className="flex flex-wrap items-center gap-1.5 text-sm"><Pill tone="blue">Goes on as</Pill>{s.next.map((b) => <Link key={b.batch_id} href={`/batch?id=${b.batch_id}`} className="inline-flex min-h-9 items-center underline decoration-sky-700"><PeCode no={b.batch_no} hint={{ kind: 'batch', machine: b.machine, run: b.run }} /></Link>)}</p>}
      {pick && <HistoryPicker batchId={id} pieces={pieces} ticked={ticked} onTick={(c) => setTicked((x) => (x.some((y) => y.batch_id === c.batch_id) ? x.filter((y) => y.batch_id !== c.batch_id) : [...x, c]))} close={() => setPick(false)}
        footer={add.length ? <Button big full onClick={() => { setPick(false); setMatch(add.map((x) => x.batch_id)); }}>Look at {add.length === 1 ? 'the match' : `the ${add.length} matches`}</Button> : <Button big full disabled={!gone.length} onClick={takeOff}>{gone.length ? 'Take the link off · PIN' : 'Tick a batch'}</Button>} />}
      {match && <HistoryMatch batchId={id} name={name} ids={match} close={() => setMatch(null)} done={() => { setMatch(null); void load(); }} />}
      {sheet != null && <SheetCycles key={sheet} batchId={id} name={name} first={sheet} missing={L.missing} have={s.cycles} machine={s.batch?.machine ?? null} run={s.batch?.run ?? null} pieces={pieces ?? null} close={() => setSheet(null)} done={() => { setSheet(null); void load(); }} />}
      {pinEl}
    </section>);
}
