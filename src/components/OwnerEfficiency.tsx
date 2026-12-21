'use client';
// Owner efficiency / loss view for /laser and /polish (owner 19-12-2026, PR #3; cards 20-12-2026): read-only. KPI tiles on top, one card per operator
// (shift from settings 'station_roster', tap for the per-process breakdown), on-leave / past operators folded away, machine strip (busy vs free).
// One RPC (station_efficiency); trial runs and owner test jobs left out, turnaround and loss only where the numbers are sound (migration 0139).
import { useEffect, useState } from 'react';
import { useKept } from '@/lib/keep';
import { Loading } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { OUTSIDE_EDGE, OutsideBadge, WhoChips, whoKeeps, type Who } from '@/components/laser/Outside';

interface EffRow { operator: string; process: string; outside?: boolean; jobs: number; done: number; pending?: number; turnaround_h: number | null; ta_sum_h?: number; ta_n?: number;
  loss_pct: number | null; loss_ct?: number; base_ct?: number; height_loss_mm: number | null; h_sum?: number; h_n?: number; hold_reject_pct: number | null;
  overdue: number; overdue_48?: number; wip_ct: number | null; wip_pcs?: number; wip_age_h: number | null; acid_pending?: number }
interface Roster { name: string; label?: string; shift?: 'day' | 'night' | 'on_leave'; note?: string }
interface Machine { code: string; name?: string; busy: boolean }
interface Eff { rows?: EffRow[]; roster?: Roster[]; machines?: Machine[] }

const n = (v: unknown) => Number(v) || 0;
const f = (v: number | null | undefined, d = 1, u = '') => (v == null || !Number.isFinite(v) ? '—' : `${Number(v).toFixed(d)}${u}`);
const SHIFT: Record<string, [string, string]> = { day: ['Day', 'bg-amber-100 text-amber-900'], night: ['Night', 'bg-indigo-100 text-indigo-900'], on_leave: ['On leave', 'bg-slate-200 text-slate-700'] };

interface Card { key: string; name: string; outside: boolean; roster?: Roster; rows: EffRow[]; jobs: number; done: number; pending: number; overdue: number;
  ta: number | null; loss: number | null; wip: number }
// one operator's totals: turnaround and loss from the sums (weighted), falling back to the row averages if the RPC is the older one
function card(name: string, rows: EffRow[], station: 'laser' | 'polish', roster?: Roster): Card {
  const s = (k: keyof EffRow) => rows.reduce((a, r) => a + n(r[k]), 0);
  const taN = s('ta_n'); const avg = (k: keyof EffRow) => { const v = rows.map((r) => r[k]).filter((x) => x != null) as number[]; return v.length ? v.reduce((a, b) => a + Number(b), 0) / v.length : null; };
  const ta = taN ? s('ta_sum_h') / taN : rows.some((r) => r.ta_n != null) ? null : avg('turnaround_h');
  const loss = station === 'laser' ? (s('base_ct') ? (s('loss_ct') * 100) / s('base_ct') : rows.some((r) => r.base_ct != null) ? null : avg('loss_pct'))
    : (s('h_n') ? s('h_sum') / s('h_n') : rows.some((r) => r.h_n != null) ? null : avg('height_loss_mm'));
  return { key: name, name: roster?.label ?? name, outside: rows.some((r) => r.outside), roster, rows, jobs: s('jobs'), done: s('done'),
    pending: rows.some((r) => r.pending != null) ? s('pending') : s('jobs') - s('done'), overdue: rows.some((r) => r.overdue_48 != null) ? s('overdue_48') : s('overdue'),
    ta, loss, wip: station === 'laser' ? s('wip_ct') : s('wip_pcs') };
}

function Tile({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return <div className="rounded-xl bg-slate-100 px-3 py-2"><p className="text-xs text-slate-600">{label}</p><p className={`whitespace-nowrap text-lg font-semibold tabular-nums ${tone ?? ''}`}>{value}</p></div>;
}

function OperatorCard({ c, station }: { c: Card; station: 'laser' | 'polish' }) {
  const [open, setOpen] = useState(false); const sh = c.roster?.shift ? SHIFT[c.roster.shift] : undefined;
  const lossTxt = station === 'laser' ? f(c.loss, 2, ' %') : f(c.loss, 3, ' mm'); const wipTxt = station === 'laser' ? `${c.wip.toFixed(2)} ct` : `${c.wip} pcs`;
  return (
    <li className={`rounded-xl border border-slate-200 ${c.outside ? OUTSIDE_EDGE : ''}`}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="w-full space-y-2 p-3 text-left">
        <div className="flex flex-wrap items-center gap-2"><b className="text-[15px]">{c.name}</b>
          {c.outside && <OutsideBadge />}
          {sh && <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${sh[1]}`}>{sh[0]}</span>}
          {c.roster?.note && <span className="text-xs text-slate-500">{c.roster.note}</span>}
          <span className="ml-auto text-xs text-slate-500" aria-hidden>{open ? '▲' : '▼'}</span></div>
        <dl className="grid grid-cols-3 gap-x-3 gap-y-1 text-sm tabular-nums">
          <div><dt className="text-xs text-slate-500">Jobs done</dt><dd className="whitespace-nowrap font-semibold">{c.done}/{c.jobs}</dd></div>
          <div><dt className="text-xs text-slate-500">Avg turnaround</dt><dd className="whitespace-nowrap font-semibold">{f(c.ta, 1, ' h')}</dd></div>
          <div><dt className="text-xs text-slate-500">{station === 'laser' ? 'Ct loss' : 'H loss'}</dt><dd className="whitespace-nowrap font-semibold">{lossTxt}</dd></div>
          <div><dt className="text-xs text-slate-500">Overdue</dt><dd className={`whitespace-nowrap font-semibold ${c.overdue ? 'text-red-700' : ''}`}>{c.overdue}</dd></div>
          <div><dt className="text-xs text-slate-500">Pending</dt><dd className="whitespace-nowrap font-semibold">{c.pending}</dd></div>
          <div><dt className="text-xs text-slate-500">WIP</dt><dd className="whitespace-nowrap font-semibold">{wipTxt}</dd></div></dl>
      </button>
      {open && (c.rows.length ? <ul className="divide-y divide-slate-100 border-t border-slate-200 px-3 pb-2 text-sm tabular-nums">{c.rows.map((r) => (
        <li key={r.process} className="py-1.5"><p className="font-medium">{r.process}</p>
          <p className="flex flex-wrap gap-x-3 text-xs text-slate-600">
            <span className="whitespace-nowrap">{r.done}/{r.jobs} done</span><span className="whitespace-nowrap">{f(r.turnaround_h, 1, ' h')}</span>
            {station === 'laser' && <span className="whitespace-nowrap">{f(r.loss_pct, 2, ' %')} ct loss</span>}
            <span className="whitespace-nowrap">{f(r.height_loss_mm, 3, ' mm')} H</span><span className="whitespace-nowrap">{f(r.hold_reject_pct, 1, ' %')} hold/rej.</span>
            {n(r.overdue_48 ?? r.overdue) > 0 && <span className="whitespace-nowrap font-semibold text-red-700">{n(r.overdue_48 ?? r.overdue)} overdue</span>}
            <span className="whitespace-nowrap">WIP {station === 'laser' ? f(r.wip_ct, 2, ' ct') : `${r.wip_pcs ?? 0} pcs`} · {f(r.wip_age_h, 0, ' h')}</span></p></li>))}</ul>
        : <p className="border-t border-slate-200 px-3 py-2 text-sm text-slate-500">No jobs in this period.</p>)}
    </li>);
}

export default function OwnerEfficiency({ station }: { station: 'laser' | 'polish' }) {
  const [days, setDays] = useKept(`eff.${station}.days`, 30); const [eff, setEff] = useState<Eff | null>(null); const [err, setErr] = useState<string | null>(null);
  const [who, setWho] = useKept<Who>(`eff.${station}.who`, 'all'); const [past, setPast] = useKept(`eff.${station}.past`, false);
  useEffect(() => {
    let live = true;
    void supabase().rpc('station_efficiency', { p_station: station, p_days: days }).then(({ data, error }) => {
      if (!live) return; if (error) setErr(error.message); else { setErr(null); setEff((data as Eff) ?? {}); } });
    return () => { live = false; };
  }, [station, days]);
  const rows = eff?.rows ?? []; const roster = eff?.roster ?? [];
  const by = new Map<string, EffRow[]>(); for (const r of rows) by.set(r.operator, [...(by.get(r.operator) ?? []), r]);
  const rosterOf = (name: string) => roster.find((p) => p.name.toLowerCase() === name.toLowerCase());
  // roster people first (even with no jobs yet), then the others; on leave / not on the roster = historical (only when a roster is set)
  const cards = [...roster.map((p) => card(p.name, by.get(p.name) ?? [...by.entries()].find(([k]) => k.toLowerCase() === p.name.toLowerCase())?.[1] ?? [], station, p)),
    ...[...by.entries()].filter(([k]) => !rosterOf(k)).map(([k, v]) => card(k, v, station))];
  const isPast = (c: Card) => c.roster ? c.roster.shift === 'on_leave' : !c.outside && roster.length > 0;
  const hasOut = cards.some((c) => c.outside);
  const shown = cards.filter((c) => whoKeeps(who, c.outside));
  const active = shown.filter((c) => !isPast(c)); const hist = shown.filter(isPast);
  // KPI tiles over every row of the period (all operators)
  const all = card('all', rows, station); const acid = rows.reduce((a, r) => a + n(r.acid_pending), 0);
  const machines = eff?.machines ?? []; const busy = machines.filter((m) => m.busy).length;
  return (
    <section aria-label="Efficiency" className="surface space-y-3 rounded-2xl p-4">
      <div className="flex items-center justify-between gap-2"><h2 className="text-[15px] font-semibold">Efficiency & loss · read only</h2>
        <select aria-label="Period" value={days} onChange={(e) => { setEff(null); setDays(Number(e.target.value)); }} className="h-10 rounded-xl border border-slate-300 bg-white px-2 text-sm">
          {[7, 30, 90].map((d) => <option key={d} value={d}>{d} days</option>)}</select></div>
      {err ? <p className="text-sm text-red-600" role="alert">{err}</p> : !eff ? <Loading inline text="Loading…" /> : <>
        <div className="grid grid-cols-2 gap-2">
          <Tile label="Pending jobs" value={String(all.pending)} />
          {station === 'laser' ? <Tile label="Overdue (> 48 h)" value={String(all.overdue)} tone={all.overdue ? 'text-red-700' : ''} />
            : <Tile label="Waiting for acid" value={String(acid)} tone={acid ? 'text-amber-800' : ''} />}
          <Tile label={station === 'laser' ? 'WIP (ct)' : 'WIP (pcs)'} value={station === 'laser' ? `${all.wip.toFixed(2)} ct` : `${all.wip} pcs`} />
          <Tile label={station === 'laser' ? 'Avg ct loss' : 'Avg H loss'} value={station === 'laser' ? f(all.loss, 2, ' %') : f(all.loss, 3, ' mm')} /></div>
        {machines.length > 0 && <div aria-label={`${station === 'laser' ? 'Machines' : 'Ghantis'}: ${busy} of ${machines.length} in use`}>
          <p className="mb-1 text-xs text-slate-600">{station === 'laser' ? 'Machines' : 'Ghantis'} · <b className="text-slate-900">{busy}</b> active · {machines.length - busy} free</p>
          <ul className="flex flex-wrap gap-1">{machines.map((m) => (
            <li key={m.code} title={`${m.code}${m.name ? ` ${m.name}` : ''} · ${m.busy ? 'active' : 'free'}`}
              className={`whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums ${m.busy ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-500'}`}>{m.code}</li>))}</ul></div>}
        {hasOut && <WhoChips value={who} onChange={setWho} />}
        {!rows.length && !roster.length ? <p className="text-sm text-slate-500">No jobs in this period.</p> : <>
          <ul className="space-y-2">{active.map((c) => <OperatorCard key={c.key} c={c} station={station} />)}</ul>
          {hist.length > 0 && <div>
            <button type="button" aria-expanded={past} onClick={() => setPast((p) => !p)} className="min-h-9 text-sm font-semibold text-slate-700">
              {past ? '▲' : '▼'} Historical / On leave ({hist.length})</button>
            {past && <ul className="mt-2 space-y-2">{hist.map((c) => <OperatorCard key={c.key} c={c} station={station} />)}</ul>}</div>}</>}</>}
    </section>);
}
