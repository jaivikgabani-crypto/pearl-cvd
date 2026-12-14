'use client';
import Link from 'next/link';
import { BatchName, type Tone } from '@/components/ui';
import { fmtHours, hoursSince, type Machine, readingAge, type MState, STATE_LABEL } from '@/lib/floor';
import { batchTag } from '@/lib/batchName';

export const READING_OVERDUE_H = 4;
const TILE: Record<MState, { tone: Tone; cls: string }> = {
// calm board (owner 10-12-2026: "not colourful"): every card is white, the state is a coloured dot and its name; only a machine
// that is down keeps a light red tint so it is seen
  operational: { tone: 'green', cls: 'bg-white ring-slate-900/[0.06]' }, down: { tone: 'red', cls: 'bg-red-50 ring-red-200' },
  prep_needed: { tone: 'amber', cls: 'bg-white ring-slate-900/[0.06]' }, cleaning: { tone: 'blue', cls: 'bg-white ring-slate-900/[0.06]' },
  available: { tone: 'neutral', cls: 'bg-white ring-slate-900/[0.06]' }, loaded: { tone: 'violet', cls: 'bg-white ring-slate-900/[0.06]' } };
const DOT: Record<Tone, string> = { neutral: 'bg-slate-400', green: 'bg-emerald-500', amber: 'bg-amber-500', red: 'bg-red-500', blue: 'bg-sky-500', violet: 'bg-violet-500' };

export default function MachineTile({ m, now, href, onPick }: { m: Machine; now: number; href: string; /** tap asks what to do (reading or machine page) instead of opening href */ onPick?: () => void }) {
  const shut = m.state === 'operational' && !!m.cycle?.shutdown_at;   // owner 14-12-2026: shut down, waiting for the result
  const run = m.state === 'operational' ? hoursSince(m.cycle?.start_at ?? m.since, shut ? new Date(m.cycle!.shutdown_at!).getTime() : now) : null;
  const { h: read, none } = readingAge(m, now); const late = m.state === 'operational' && !shut && (read == null || read > READING_OVERDUE_H);
  const t = shut ? { tone: 'amber' as Tone, cls: 'bg-amber-50 ring-amber-200' } : TILE[m.state];
  // the batch's name on every machine card (owner 10-12-2026: machine + run name); its first machine in front when it started elsewhere
  const b = m.batch; const runNo = batchTag(b, m.code)?.run ?? m.cycle?.run_no ?? b?.last_cycle?.run_no ?? null;
  return (
    <Link href={href} onClick={onPick ? (e) => { e.preventDefault(); onPick(); } : undefined} className={`relative flex min-h-24 flex-col rounded-2xl p-3 shadow-sm ring-1 transition-transform active:scale-[0.98] ${t.cls}`} aria-label={`${m.code} ${shut ? 'Shut down, waiting for result' : STATE_LABEL[m.state]}`}>
      {!!m.pending && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-sky-500" title="Not synced yet" />}
      <span className="text-lg font-semibold leading-tight text-slate-900">{m.code}</span>
      <span className="flex items-center gap-1.5 text-xs font-medium text-slate-600"><span className={`h-2 w-2 shrink-0 rounded-full ${DOT[t.tone]}`} />{shut ? 'Shut down · result due' : STATE_LABEL[m.state]}{m.state === 'cleaning' ? ` ${m.checklist_done.length}/8` : ''}</span>
      {runNo && <span className="mt-1 flex min-w-0 [&>span]:max-w-full [&>span]:truncate [&>span]:block"><BatchName run={runNo} size="md" /></span>}
      <span className="mt-auto truncate pt-1 text-xs text-slate-600">
        {m.state === 'operational' ? <><span className="font-medium text-slate-800">Cycle {m.cycle?.cycle_no}</span> · {fmtHours(run)}</> : m.state === 'down' ? m.down_reason : m.batch ? (m.batch.batch_no ?? 'new batch') : ''}</span>
      {late && <span className="mt-1 rounded-md bg-red-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-red-700">{none ? `No reading · ${read == null ? '—' : `${Math.floor(read)} h`}` : `Reading ${Math.floor(read!)} h`}</span>}
    </Link>
  );
}

