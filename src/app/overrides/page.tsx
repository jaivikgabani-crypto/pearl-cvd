'use client';
// Admin overrides (owner 19-12-2026; digest 24-12-2026): every locked time changed, step skipped, correction and cancelled start or batch, with what it
// was before and after and the admin's reason. Saved for good (the table cannot be changed); the owner and admins see it here.
import Link from 'next/link';
import { PeCode } from '@/components/PeCode';
import { Empty, Loading, Page, Pill } from '@/components/ui';
import { digest, type Fix, FIX_GROUPS, fixLabel, type FixGroup, fixText, fixTone, groupOf, pieceGroups } from '@/lib/adminFix';
import { useAnswer } from '@/lib/answer';
import { useKept } from '@/lib/keep';
import { batchName } from '@/lib/batchName';
import { useSession } from '@/lib/session';
import { isPlainAdmin } from '@/lib/sop';
import { supabase } from '@/lib/supabase';

const when = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }) : v == null ? '—' : String(v));
const clock = (v: string) => new Date(v).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
const dayName = (d: string) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' });
/** result_edit keeps the whole result before and after: show only what differs */
const LABEL: Record<string, string> = { output: 'Ended as', output_weight: 'Weight', is_final: 'Final', end_at: 'End', end_reason: 'Reason', run_hours: 'Run h', avg_final_height: 'Avg height', avg_growth_rate: 'µm/h' };
const show = (k: string, v: unknown) => (k === 'end_at' ? when(v) : v === true ? 'yes' : v === false ? 'no' : v == null ? '—' : String(v));
const changed = (a: unknown, b: unknown) => { const x = (a ?? {}) as Record<string, unknown>, y = (b ?? {}) as Record<string, unknown>;
  return Object.keys(LABEL).filter((k) => show(k, x[k]) !== show(k, y[k])).map((k) => `${LABEL[k]} ${show(k, x[k])} → ${show(k, y[k])}`); };

/** the pieces of a correction by their company code; many alike stay folded */
function Nos({ nos, moly }: { nos: string[]; moly?: boolean }) {
  const list = <ul className="mt-0.5 flex flex-wrap gap-x-3 gap-y-1">{nos.map((x) => <li key={x}>{moly ? <span className="break-all font-mono text-xs text-slate-700">{x}</span> : <Link href={`/piece?q=${encodeURIComponent(x)}`} className="inline-flex min-h-8 items-center underline decoration-sky-700"><PeCode no={x} /></Link>}</li>)}</ul>;
  return nos.length > 3 ? <details><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-slate-900 underline">{nos.length} {moly ? 'molies' : 'pieces'}</summary>{list}</details> : list;
}
function What({ r }: { r: Fix }) {
  const line = 'tabular-nums text-slate-800';
  if (r.kind === 'start_at' || r.kind === 'shutdown_at' || r.kind === 'pause_at' || r.kind === 'resume_at') return <p className={line}>{when(r.old)} → {when(r.new)}</p>;
  if (r.kind === 'result_edit') return <p className={line}>{changed(r.old, r.new).join(' · ') || r.field}</p>;
  if (r.kind === 'final_approval') return <p className={line}>{r.field === 'approve' ? 'Approved as Final' : 'Kept for the next cycle'}</p>;
  if (r.kind === 'fix_pieces' || r.kind === 'fix_moly') return <>{pieceGroups(r.old, r.new, r.kind === 'fix_moly').map((g) => <div key={g.text}><p className={line}>{g.text}</p><Nos nos={g.nos} moly={r.kind === 'fix_moly'} /></div>)}</>;
  const t = fixText(r, when); return t ? <p className={line}>{t}</p> : null;
}
const about = (r: Fix) => (r.type === 'batch' && r.no ? <Link href={`/batch?id=${r.id_of}`} className="inline-flex min-h-8 items-center underline decoration-sky-700"><PeCode no={r.no} hint={{ kind: 'batch', machine: r.machine, run: r.run_no }} /></Link>
  : r.machine ? <span className="font-semibold text-slate-900">{r.run_no ? batchName(r.machine, r.run_no) : r.machine}{r.cycle_no ? ` · cycle ${r.cycle_no}` : ''}</span> : r.no && r.kind.startsWith('cancel_') ? <span className="font-semibold text-slate-900">{r.no}</span> : null);

export default function Overrides() {
  const { person, boot, online } = useSession(); const { data: rows, err } = useAnswer<Fix[]>(online && person ? `overrides_300:${person.personId}` : null, () => supabase().rpc('admin_overrides_list', { p_limit: 300 }));
  const [g, setG] = useKept<FixGroup | ''>('overrides.group', ''); const d = rows ? digest(rows, undefined, g) : null;
  const more = d ? d.week - d.before : 0;
  return (
    <Page title="Admin overrides" sub="Before and after, who, when and why · cannot be changed" back>
      {err && <p className="text-sm text-red-700">{err}</p>}
      {!rows && !err && <Loading text="Loading…" />}
      {d && !!rows?.length && <section aria-label="This week" className="surface rounded-2xl p-4">
        <p className="text-sm font-medium text-slate-600">Last 7 days</p>
        <p className="flex flex-wrap items-baseline gap-x-2"><b className="text-3xl tabular-nums text-slate-900">{d.week}</b><span className="text-sm text-slate-700">{d.before || d.week ? (more === 0 ? 'the same as the week before' : `${Math.abs(more)} ${more > 0 ? 'more' : 'fewer'} than the week before`) : 'nothing was overridden'}</span></p>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="What to show">{FIX_GROUPS.filter(([k]) => d.counts[k] > 0 || rows.some((r) => groupOf(r.kind, r.field) === k)).map(([k, label]) => <button key={k} type="button" aria-pressed={g === k} onClick={() => setG(g === k ? '' : k)}
          className={`press min-h-11 rounded-full px-3.5 text-sm font-semibold ${g === k ? 'ui-picked' : 'bg-white text-slate-700 ring-1 ring-inset ring-slate-300'}`}>{label} <span className="tabular-nums opacity-80">{d.counts[k]}</span></button>)}</div>
      </section>}
      {isPlainAdmin(person, boot) && <p className="text-sm text-slate-700">To put something right, open the piece, the batch or the moly and tap Correct. For many pieces at once, tick them in <Link href="/stock" className="font-semibold text-slate-900 underline">Stock</Link>.</p>}
      {rows?.length === 0 && <Empty>No overrides yet.</Empty>}
      {d?.days.map(({ day, list }) => <section key={day} aria-label={dayName(day)}>
        <h2 className="mb-1.5 flex items-baseline justify-between px-1 text-sm font-semibold text-slate-700"><span>{dayName(day)}</span><span className="tabular-nums">{list.length}</span></h2>
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/5">{list.map((r) => (
          <li key={r.id} className="space-y-1 px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center gap-2"><Pill tone={fixTone(r.kind, r.field)}>{fixLabel(r.kind, r.field)}{r.kind === 'skip_step' && r.field ? ` · ${r.field.replace(/_/g, ' ')}` : ''}{(r.pcs ?? 0) > 1 ? ` · ${r.pcs}` : ''}</Pill>{about(r)}</div>
            <What r={r} />
            <p className="text-slate-800">“{r.reason}”</p>
            <p className="text-xs text-slate-600">{r.by ?? '—'} · {clock(r.at)}</p></li>))}</ul></section>)}
      {!!rows?.length && d?.days.length === 0 && <Empty>None of these yet.</Empty>}
    </Page>);
}
