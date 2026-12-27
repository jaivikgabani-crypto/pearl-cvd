'use client';
// Laser and polish load (owner 24-12-2026, 0173): what waits at each step and how long, the lots on L01–L14 and G01–G07, and the losses to check.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { PeCode } from '@/components/PeCode';
import { PassRow } from '@/components/Passes';
import { Empty, Loading, Page, Section } from '@/components/ui';
import { useAnswer } from '@/lib/answer';
import { stationOf } from '@/lib/desk';
import { flowCards } from '@/lib/flow';
import { fmtHours, useFloor } from '@/lib/floor';
import { useHandovers } from '@/lib/handover';
import { type Laser, useLaser } from '@/lib/laser';
import { useChocPcs } from '@/lib/lotFacts';
import { AGES, ageOf, ages, lossOf, type Pass } from '@/lib/passes';
import { type PolishBoard, usePolish } from '@/lib/polish';
import { type Lot, type Stage, stagesOf, type Unit, unitsOf } from '@/lib/processLoad';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

interface Side { n: number; h: number | null; on: Record<string, { n: number; h: number | null }> }
interface Turn { days: number; laser: Side | null; polish: Side | null; passes: Pass[] }
const TONE = ['bg-slate-500/10 text-slate-700', 'bg-amber-400/20 text-amber-900', 'bg-amber-700 text-white', 'bg-red-600 text-white'];

function Lots({ list }: { list: Lot[] }) {
  return <ul className="divide-y divide-slate-100 border-t border-slate-200">{list.slice(0, 30).map((x) => (
    <li key={x.key}><Link href={x.href} className="flex min-h-14 items-center justify-between gap-3 px-3 py-2"><span className="min-w-0"><PeCode no={x.no} hint={x.hint} /><span className="block break-words text-xs text-slate-600">{[x.pcs ? `${x.pcs} pcs` : null, x.ct ? `${Number(x.ct).toFixed(2)} ct` : null, x.what].filter(Boolean).join(' · ')}</span></span>
      <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${TONE[ageOf(x.h)]}`}>{fmtHours(x.h)}</span></Link></li>))}
    {list.length > 30 && <li className="px-3 py-2 text-sm text-slate-600">and {list.length - 30} more</li>}</ul>;
}

function StageRow({ s }: { s: Stage }) {
  const [open, setOpen] = useState(false); const n = ages(s.lots.map((l) => l.h));
  return (
    <li><button type="button" aria-expanded={open} disabled={!s.lots.length} onClick={() => setOpen(!open)} className="grid min-h-12 w-full grid-cols-[1fr_repeat(4,2.75rem)] items-center gap-1 px-3 py-2 text-left">
      <span className="text-sm font-semibold text-slate-900">{s.label} <span className="font-normal text-slate-600">({s.lots.length})</span></span>
      {n.map((x, k) => <span key={k} className="text-center">{x ? <span className={`inline-block min-w-8 rounded-full px-1.5 py-0.5 text-sm font-semibold tabular-nums ${TONE[k]}`}>{x}</span> : <span className="text-sm text-slate-500">0</span>}</span>)}
    </button>{open && <Lots list={s.lots} />}</li>);
}

function Units({ list, none }: { list: Unit[]; none: Lot[] }) {
  const [sel, setSel] = useState<string | null>(null); const on = list.find((u) => u.code === sel);
  return (
    <div className="space-y-3">
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">{list.map((u) => { const busy = u.lots.length > 0; return (
        <li key={u.code}><button type="button" disabled={!busy} aria-pressed={sel === u.code} onClick={() => setSel(sel === u.code ? null : u.code)} className={`flex h-full w-full flex-col justify-start rounded-2xl p-3 text-left ring-1 ring-inset ${sel === u.code ? 'bg-slate-500/10 ring-slate-900' : busy ? 'bg-white ring-slate-300' : 'bg-slate-500/5 ring-transparent'}`}>
          <span className="flex items-baseline justify-between gap-2"><b className="text-slate-900">{u.code}</b><span className={`text-sm font-semibold ${busy ? 'text-slate-900' : 'text-slate-600'}`}>{busy ? `${u.lots.length} ${u.lots.length === 1 ? 'lot' : 'lots'}` : 'Free'}</span></span>
          {busy && <span className="block text-sm tabular-nums text-slate-700">{u.pcs} pcs{u.ct ? ` · ${u.ct.toFixed(1)} ct` : ''}</span>}
          {busy && <span className="block text-xs text-slate-600">oldest {fmtHours(u.oldest)}</span>}
          <span className="block text-xs text-slate-600">{u.usual != null ? `usual ${fmtHours(u.usual)} (${u.n})` : 'no lots timed yet'}</span></button></li>); })}</ul>
      {on && <div className="overflow-hidden rounded-2xl bg-white shadow-sm"><p className="px-3 py-2 text-sm font-semibold">On {on.code} · {on.name}</p><Lots list={on.lots} /></div>}
      {none.length > 0 && <details className="overflow-hidden rounded-2xl bg-white shadow-sm"><summary className="flex min-h-12 cursor-pointer items-center px-3 text-sm font-semibold">{none.length} {none.length === 1 ? 'lot has' : 'lots have'} no machine noted</summary><Lots list={none} /></details>}
    </div>);
}

// each station reads only its own board (the server refuses the other one)
const LaserOnly = () => <Load laser={useLaser().laser} board={null} />;
const PolishOnly = () => <Load laser={null} board={usePolish().board} />;
const Both = () => <Load laser={useLaser().laser} board={usePolish().board} />;
export default function LoadPage() {
  const { person, boot } = useSession(); const station = stationOf(person, boot);
  return station === 'laser' ? <LaserOnly /> : station === 'polish' ? <PolishOnly /> : <Both />;
}

function Load({ laser, board }: { laser: Laser | null; board: PolishBoard | null }) {
  const { person, boot } = useSession(); const { floor } = useFloor(); const { handovers } = useHandovers(); const station = stationOf(person, boot);
  const [now, setNow] = useState(() => Date.now()); useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  const { data: turn } = useAnswer<Turn>(person ? `turnaround:${person.role}` : null, () => supabase().rpc('process_turnaround', { p_days: 30 }));
  const chocPcs = useChocPcs((laser?.pending ?? []).flatMap((j) => j.inputs.filter((i) => i.piece_type === 'chocolate' && !i.cells?.length).map((i) => i.piece_id)));
  if (!floor && !laser && !board) return <Loading text="Loading…" hint="First time needs internet" />;
  const all = stagesOf({ laser, polish: board, pending: handovers?.pending ?? [], cards: floor && !station ? flowCards(floor) : [], pcs: chocPcs }, now);
  const stages = all.filter((s) => (!station || s.who === station || s.k === 'back')); const lots = (k: string) => all.find((s) => s.k === k)?.lots ?? [];
  const L = unitsOf(laser?.machines ?? [], lots('laser'), (id) => (laser?.job_machines?.[id] ?? []).map((m) => m.code), turn?.laser?.on); const G = unitsOf(board?.ghantis ?? [], lots('polish'), (id) => [board?.extra?.[id]?.ghanti ?? ''], turn?.polish?.on);
  const noL = lots('laser').filter((x) => !laser?.job_machines?.[x.key]?.length && !laser?.pending.find((j) => j.id === x.key)?.outside), noG = lots('polish').filter((x) => !board?.extra?.[x.key]?.ghanti);
  const odd = (turn?.passes ?? []).filter((p) => lossOf(p)?.warn); const late = stages.reduce((a, s) => a + ages(s.lots.map((l) => l.h))[3], 0);
  const usual = (s: Side | null | undefined) => (s?.h != null ? `usual ${fmtHours(s.h)} per lot, last 30 days (${s.n})` : undefined);
  return (
    <Page title="Laser and polish load" sub={late ? `${late} ${late === 1 ? 'lot waits' : 'lots wait'} more than 3 days` : 'Nothing waits more than 3 days'} back>
      <Section title="What waits, and how long">
        <div className="overflow-hidden rounded-2xl bg-white shadow-sm">
          <div className="grid grid-cols-[1fr_repeat(4,2.75rem)] items-end gap-1 border-b border-slate-200 px-3 py-2 text-[11px] font-medium leading-tight text-slate-600"><span>Lots</span>{AGES.map((a) => <span key={a.label} className="text-center">{a.label}</span>)}</div>
          <ul className="divide-y divide-slate-100">{stages.map((s) => <StageRow key={s.k} s={s} />)}</ul></div>
      </Section>
      {L.length > 0 && station !== 'polish' && <Section title={`Laser machines · ${L.filter((u) => u.lots.length).length} of ${L.length} in use`}>{usual(turn?.laser) && <p className="mb-2 text-sm text-slate-600">{usual(turn?.laser)}</p>}<Units list={L} none={noL} /></Section>}
      {G.length > 0 && station !== 'laser' && <Section title={`Polish ghantis · ${G.filter((u) => u.lots.length).length} of ${G.length} in use`}>{usual(turn?.polish) && <p className="mb-2 text-sm text-slate-600">{usual(turn?.polish)}</p>}<Units list={G} none={noG} /></Section>}
      {turn && <Section title={`Losses to check, last 30 days (${odd.length})`}>
        {!odd.length ? <Empty>Ct and height fit together in every lot that has both.</Empty> : <ul className="divide-y divide-slate-100 rounded-2xl bg-white px-4 shadow-sm">{odd.slice(0, 20).map((p) => (
          <PassRow key={`${p.id}:${p.send ?? ''}`} p={p} title={<>{p.batch_no ? <Link href={`/batch?id=${p.batch_id}`} className="underline decoration-slate-400"><PeCode no={p.batch_no} hint={{ kind: 'batch' }} /></Link> : 'Loose pieces'} <span className="font-normal text-slate-600">· {p.dept === 'laser' ? 'Laser' : 'Polish'}</span></>} />))}</ul>}
      </Section>}
    </Page>);
}
