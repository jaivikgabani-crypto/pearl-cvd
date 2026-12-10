'use client';
import Link from 'next/link';
import { RunBadge, type Tone } from '@/components/ui';
import { fmtHours, hoursSince, type Machine, type MState, STATE_LABEL } from '@/lib/floor';

export const READING_OVERDUE_H = 4;
const TILE: Record<MState, { tone: Tone; cls: string }> = {
  operational: { tone: 'green', cls: 'bg-emerald-50 ring-emerald-200' }, down: { tone: 'red', cls: 'bg-red-50 ring-red-300' },
  prep_needed: { tone: 'amber', cls: 'bg-amber-50 ring-amber-200' }, cleaning: { tone: 'blue', cls: 'bg-sky-50 ring-sky-200' },
  available: { tone: 'neutral', cls: 'bg-white ring-slate-200' }, loaded: { tone: 'violet', cls: 'bg-violet-50 ring-violet-200' } };
const DOT: Record<Tone, string> = { neutral: 'bg-slate-400', green: 'bg-emerald-500', amber: 'bg-amber-500', red: 'bg-red-500', blue: 'bg-sky-500', violet: 'bg-violet-500' };

export default function MachineTile({ m, now, href }: { m: Machine; now: number; href: string }) {
  const run = m.state === 'operational' ? hoursSince(m.cycle?.start_at ?? m.since, now) : null;
  const read = hoursSince(m.last_reading?.taken_at, now); const late = m.state === 'operational' && (read == null || read > READING_OVERDUE_H);
  const t = TILE[m.state];
  // the batch's name on every machine card (owner 10-12-2026: machine + run name); its first machine in front when it started elsewhere
  const b = m.batch; const runNo = b?.ident_run ? (b.ident_machine && b.ident_machine !== m.code ? `${b.ident_machine} ${b.ident_run}` : b.ident_run)
    : m.cycle?.run_no ?? b?.last_cycle?.run_no ?? null;
  return (
    <Link href={href} className={`relative flex min-h-24 flex-col rounded-2xl p-3 ring-1 active:scale-[0.98] ${t.cls}`} aria-label={`${m.code} ${STATE_LABEL[m.state]}`}>
      {!!m.pending && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-sky-500" title="Not synced yet" />}
      <span className="text-lg font-bold leading-tight">{m.code}</span>
      <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"><span className={`h-2 w-2 rounded-full ${DOT[t.tone]}`} />{STATE_LABEL[m.state]}{m.state === 'cleaning' ? ` ${m.checklist_done.length}/8` : ''}</span>
      {runNo && <span className="mt-1 flex min-w-0 [&>span]:max-w-full [&>span]:truncate [&>span]:block"><RunBadge run={runNo} machine={m.code} /></span>}
      <span className="mt-auto truncate pt-1 text-xs text-slate-600">
        {m.state === 'operational' ? <><b className="text-slate-900">Cycle {m.cycle?.cycle_no}</b> · {fmtHours(run)}</> : m.state === 'down' ? m.down_reason : m.batch ? (m.batch.batch_no ?? 'new batch') : ''}</span>
      {late && <span className="mt-1 rounded-md bg-red-600 px-1.5 py-0.5 text-[11px] font-bold text-white">Reading {read == null ? 'missing' : `${Math.floor(read)} h`}</span>}
    </Link>
  );
}

