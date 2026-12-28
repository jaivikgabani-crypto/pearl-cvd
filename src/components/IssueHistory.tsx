'use client';
// Every issue and every receipt, each in its own tab (0183), newest first, page by page from the server (owner 27-12-2026, 0179 issue_history): which packet, how it was split, ct,
// from, to, who approved it and when. The same list on Transfers, To receive, Laser and Polish; each shows what its reader may see.
import FilterBar from '@/components/ui/FilterBar';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PeCode } from '@/components/PeCode';
import { HoldsBadge } from '@/components/PacketCard';
import RouteLine from '@/components/RouteLine';
import { Button, Empty, Loading, Swap } from '@/components/ui';
import { useKept } from '@/lib/keep';
import { DIRS, type HistoryDir, type HistoryFilter, historyFilters, type HistoryPage, type HistoryRow, type HistorySide, historySide, KIND_TAG, rowDone, rowRoute, rowSaid, rowSlip, serverDir, sideKeeps } from '@/lib/issueHistory';
import { lineText, pktCt, pktPcs } from '@/lib/packetCard';
import { usePeNames } from '@/lib/peNames';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });
const TONE = { sky: 'bg-slate-500/10 text-slate-900', green: 'bg-emerald-100 text-emerald-800', violet: 'bg-violet-100 text-violet-800', amber: 'bg-amber-100 text-amber-800', grey: 'bg-slate-200 text-slate-700' } as const;

function Item({ r, side }: { r: HistoryRow; side: HistorySide }) {
  const [open, setOpen] = useState(false); const [tag, tone] = KIND_TAG(r, side); const slip = rowSlip(r, usePathname() || '/transfers'); const done = rowDone(r); const n = r.lines?.length ?? 0;
  return (
    <li className="space-y-1.5 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5">
      <div className="flex items-start justify-between gap-2 text-xs"><span className={`rounded-full px-2 py-0.5 font-semibold ${TONE[tone]}`}>{tag}</span><time dateTime={r.at} className="shrink-0 tabular-nums text-slate-600">{when(r.at)}</time></div>
      {r.packets?.length ? <ul className="space-y-1">{r.packets.map((p) => { const line = lineText(p.line); return (
        <li key={p.id} className="flex items-start justify-between gap-2"><span className="min-w-0 text-sm"><PeCode no={p.no} /><span className="block text-xs tabular-nums text-slate-600">{[pktPcs({ pcs: p.pcs, holds: p.holds ?? 'blocks' }), p.ct != null ? pktCt(p) : null, p.parent ? `part of ${p.parent}` : null].filter(Boolean).join(' · ')}{line && <> · <b className="whitespace-nowrap">{line}</b></>}{p.now ? ' · its packet now' : ''}</span></span>{p.holds && <HoldsBadge holds={p.holds} />}</li>); })}</ul>
        : r.lines?.[0] ? <p className="text-sm"><PeCode no={r.lines[0].no} />{n > 1 ? <span className="text-slate-600"> and {n - 1} more</span> : null}</p> : r.batch_no ? <p className="text-sm"><PeCode no={r.batch_no} hint={{ kind: 'batch' }} /></p> : null}
      <p className="text-sm font-semibold tabular-nums">{rowSaid(r)}</p>
      <RouteLine r={rowRoute(r)} />
      {done && <p className={`text-sm ${done.bad ? 'font-medium text-red-700' : done.wait ? 'text-amber-900' : 'text-slate-600'}`}>{done.text}{r.done_at && !done.wait ? ` · ${when(r.done_at)}` : ''}</p>}
      <div className="flex items-center justify-between gap-2"><span className="text-xs text-slate-600">{r.ref_no}</span><span className="flex">
        {slip && <Link href={slip.href} className="press flex min-h-11 items-center px-2 text-sm font-semibold text-slate-900 underline">{slip.label}</Link>}
        {n > 0 && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="press min-h-11 px-2 text-sm font-semibold text-slate-900 underline">{open ? 'Hide pieces' : `${n} piece${n === 1 ? '' : 's'}`}</button>}</span></div>
      {open && <ul className="divide-y divide-slate-100 border-t border-slate-100 text-sm">{r.lines!.map((l, k) => <li key={`${l.no}-${k}`} className="flex justify-between gap-3 py-1.5"><PeCode no={l.no} /><span className="shrink-0 tabular-nums text-slate-600">{l.weight != null ? `${Number(l.weight).toFixed(3)} ct` : ''}</span></li>)}</ul>}
    </li>);
}

/** `only`: the list of one station, without the filters */
export default function IssueHistory({ only, title }: { only?: 'laser' | 'polish'; title?: string }) {
  const { person, can } = useSession(); const side = historySide(person?.role, only); const [tab, setTab] = useKept<HistoryDir>(`history.tab:${only ?? 'all'}`, 'out'); const dir = serverDir(side, tab);
  // a station's own Issues are one kind only: without the filter the lot the laser passed on to polish would show as polish's issue
  const fixed = only ?? (side !== 'lab' && tab === 'out' ? side : null);
  const filters = historyFilters(person?.role, can('reports.view') || can('admin.manage'), dir);
  const [kept, setKept] = useKept<HistoryFilter>('history.kind', 'all'); const filter: HistoryFilter = fixed ?? (filters.some(([k]) => k === kept) ? kept : 'all');
  const [text, setText] = useKept(`history.q:${only ?? 'all'}`, ''); const [q, setQ] = useState(text.trim());
  const [rows, setRows] = useState<HistoryRow[] | null>(null); const [next, setNext] = useState<HistoryPage['next'] | null>(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const turn = useRef(0);
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 350); return () => clearTimeout(t); }, [text]);
  const load = useCallback(async (from: HistoryPage['next'] | null) => {
    const mine = ++turn.current; setErr(''); setBusy(true); if (!from) setRows(null);
    if (!navigator.onLine) { setErr('No internet: the history is on the server.'); setBusy(false); return; }
    const { data, error } = await supabase().rpc('issue_history', { p_dir: dir, p_filter: filter, p_q: q || null, ...(from ? { p_before: from.at, p_before_id: from.id } : {}) });
    if (mine !== turn.current) return; setBusy(false); if (error) { setErr(`Could not read the history (${error.message.replace(/^NOT_ALLOWED: ?/, 'not allowed: ')}).`); return; }
    const p = data as HistoryPage; setRows((x) => (from ? [...(x ?? []), ...p.rows] : p.rows)); setNext(p.next ?? null);
  }, [dir, filter, q]);
  const pid = person?.personId; useEffect(() => { if (pid) void load(null); }, [load, pid]);
  const shown = (rows ?? []).filter((r) => sideKeeps(side, r));
  usePeNames((rows ?? []).flatMap((r) => [...(r.packets ?? []).map((p) => p.no), r.lines?.[0]?.no, r.batch_no]));
  return (
    <section aria-label={title ?? 'Issue and receive history'} className="space-y-3">
      {title && <h2 className="text-[15px] font-semibold text-slate-700">{title}</h2>}
      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-slate-500/10 p-1" role="tablist" aria-label="Issues or receives">{DIRS.map(([k, t]) => (
        <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`press min-h-12 rounded-xl px-3 text-base font-semibold ${tab === k ? 'ui-picked' : 'text-slate-700'}`}>{t}</button>))}</div>
      <input className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" placeholder="Search packet, code, piece or slip no." aria-label="Search the history" value={text} onChange={(e) => setText(e.target.value)} />
      {!fixed && <FilterBar label="Type" value={filter} onChange={setKept} items={filters} />}
      {err && <div role="alert" className="flex items-center justify-between gap-2 text-sm text-amber-900"><span>{err}</span><Button kind="secondary" onClick={() => void load(rows ? next : null)}>Try again</Button></div>}
      {!rows && !err && <Loading text="Loading the history…" inline />}
      {rows && (shown.length ? <ul className="grid gap-3 lg:grid-cols-2">{shown.map((r) => <Item key={r.id} r={r} side={side} />)}</ul> : <Empty>{q ? `Nothing found for “${q}”.` : tab === 'out' ? 'Nothing issued yet.' : 'Nothing received yet.'}</Empty>)}
      {rows && next && <Button full kind="secondary" disabled={busy} onClick={() => void load(next)}><Swap on={busy} busy="Loading…">Load more</Swap></Button>}
    </section>);
}
