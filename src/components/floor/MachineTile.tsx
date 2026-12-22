'use client';
import Link from 'next/link';
import { BatchName, type Tone } from '@/components/ui';
import { LIMIT } from '@/lib/command';
import { depositionHours, hhmm, hoursSince, type Machine, machineStatus, machineStatusLabel, nextCycleNo, readingAge, type MState } from '@/lib/floor';
import { bareRun, batchTag } from '@/lib/batchName';
import { EVENTS, ISSUES, remarkIssues, rpPct } from '@/lib/runInsight';


export const READING_OVERDUE_H = 4;
// calm board (owner 10-12-2026 "not colourful"; 20-12-2026): white cards; dot + label: Running green, Maintenance red, Shut down blue,
// idle / ready grey. Only Maintenance / Down tints the card red (owner 20-12-2026); a Running machine with a critical alarm
// (Arcing, Power trip, RP% > 5 %) keeps the white card and only its footer pill turns red; routine defects are a small grey pill.
const WHITE = 'bg-white ring-slate-900/[0.06]'; const RED = 'bg-red-50 ring-red-200';
const TONE: Record<MState, Tone> = { operational: 'green', down: 'red', prep_needed: 'neutral', cleaning: 'neutral', available: 'neutral', loaded: 'neutral' };
const DOT: Record<Tone, string> = { neutral: 'bg-slate-400', green: 'bg-emerald-500', amber: 'bg-amber-500', red: 'bg-red-500', blue: 'bg-sky-500', violet: 'bg-violet-500' };

export default function MachineTile({ m, now, href, onPick }: { m: Machine; now: number; href: string; /** tap asks what to do (reading or machine page) instead of opening href */ onPick?: () => void;
  /** the cleaning checklist steps (floor.checklist_steps): the count shows only the visible ones */ steps?: { step_no: number; title: string }[] }) {
  const status = machineStatus(m);   // one status for every screen (audit P1-6)
  const shut = status === 'shut';   // owner 14-12-2026: shut down, waiting for the result
  // active methane hours as H:MM, the same depositionHours() as the machine page (owner 21-12-2026)
  const run = m.state === 'operational' ? (m.cycle?.start_at ? depositionHours(m.cycle, now) : hoursSince(m.since, shut ? new Date(m.cycle!.shutdown_at!).getTime() : now)) : null;
  const { h: read, none } = readingAge(m, now); const late = m.state === 'operational' && !shut && (read == null || read > READING_OVERDUE_H);
  // the batch's name on every machine card (owner 10-12-2026: machine + run name); its first machine in front when it started elsewhere
  // owner 20-12-2026: a machine in Maintenance shows "No run" (no stale run name or piece count), only its reason pill
  const down = m.state === 'down';
  const b = down ? null : m.batch; const runNo = down ? null : batchTag(b, m.code)?.run ?? m.cycle?.run_no ?? b?.last_cycle?.run_no ?? null;
  // owner 19-12-2026: every card the same height, five one-line slots in the same place: code + pieces · state · run · cycle and hours ·
  // one alert (late reading, a defect written in the last reading's remark, or maintenance)
  // owner 19-12-2026: the run's latest defect report shows at once (⚠ Arcing); serious ones red. Else a defect written in the last remark.
  const ld = m.state === 'operational' ? m.cycle?.latest_defect : null;
  const reported = ld ? [...ISSUES.filter((i) => (ld.defects?.[i.key] ?? 0) > 0).map((i) => ({ label: i.label, serious: i.serious })),
    ...EVENTS.filter((e) => ld.events?.includes(e.key)).map((e) => ({ label: e.label, serious: e.key === 'arc' || e.key === 'trip' }))] : [];
  const defect = reported.length ? { label: reported.map((x) => x.label).join(', '), serious: reported.some((x) => x.serious) }
    : (ld?.note ? remarkIssues(ld.note)[0] : null)   // a report with only a written note (pieces ticked, no count)
      ?? (m.state === 'operational' && !shut ? remarkIssues(typeof m.last_reading?.remark === 'string' ? m.last_reading.remark : null)[0] ?? null : null);
  const rp = m.state === 'operational' && !shut ? rpPct(m.last_reading as never) : null;
  const alarm = (m.state === 'operational' && !shut && reported.some((x) => x.serious && EVENTS.some((e) => e.label === x.label))) || (rp !== null && rp > LIMIT.rpRed);
  const t = { tone: shut ? 'blue' as Tone : status === 'available' ? 'neutral' as Tone : TONE[m.state], cls: down ? RED : WHITE };
  const state = shut ? 'Shut down' : machineStatusLabel(m);
  const cyc = status === 'running' || status === 'shut';
  // owner 22-12-2026: the board is the reactors only; checklist progress, next steps and signers live on Today. Line 3 = the batch's run
  // without a machine code ("Dec 04 · C2", never "PE02 · PE01 …") and the cycle it is on (or goes into next); line 4 = H:MM when growing
  const cycNo = cyc ? m.cycle?.cycle_no : b ? nextCycleNo(b) : null;
  const tag = bareRun(runNo);   // the machine it started on stays in the aria-label and on the machine page
  // only urgent alerts (owner 22-12-2026): RP, an alarm or a serious defect, a reading due, the maintenance reason; written in full (2 lines at most)
  const pill = 'block max-w-full rounded-md px-1.5 py-0.5 text-xs font-semibold leading-4 line-clamp-2';
  const alert = rp !== null && rp > LIMIT.rpRed ? { t: `RP ${rp.toFixed(1)}%`, c: 'bg-red-500/10 text-red-700' }
    : defect && (alarm || ('serious' in defect && defect.serious)) ? { t: `⚠ ${defect.label}`, c: 'bg-red-500/10 text-red-700' }
    : late ? { t: none ? `No reading · ${read == null ? '—' : `${Math.floor(read)}h`}` : `Reading due · ${Math.floor(read!)}h`, c: 'bg-amber-500/10 text-amber-800' }
    : down ? { t: m.down_reason ?? 'Maintenance', c: 'bg-red-500/10 text-red-700' } : null;
  return (
    <Link href={href} onClick={onPick ? (e) => { e.preventDefault(); onPick(); } : undefined} className={`relative flex h-full min-h-[6.5rem] min-w-0 flex-col gap-1 rounded-2xl p-3 shadow-sm ring-1 transition-transform active:scale-[0.98] ${t.cls}`}
      aria-label={[m.code, state, runNo ? `run ${runNo}` : null, cycNo ? `cycle ${cycNo}` : null, cyc ? hhmm(run) : null, alert?.t].filter(Boolean).join(', ')}>
      <span className="flex min-w-0 items-baseline justify-between gap-1">
        <span className="flex items-center gap-1 text-lg font-semibold leading-tight text-slate-900">{m.code}{!!m.pending && <span className="h-2 w-2 shrink-0 rounded-full bg-sky-500" title="Not synced yet" />}</span>
        {b?.total_pieces ? <span className="whitespace-nowrap text-xs font-medium tabular-nums text-slate-600">{b.total_pieces} pcs</span> : null}</span>
      <span className="flex items-center gap-1.5 whitespace-nowrap text-sm font-medium text-slate-700"><span className={`h-2 w-2 shrink-0 rounded-full ${DOT[t.tone]}`} />{state}</span>
      <span className="flex min-h-5 flex-wrap items-baseline gap-x-1.5 text-sm">{runNo ? <><BatchName run={tag} asTitle />{cycNo ? <span className="text-xs font-semibold text-slate-600">· C{cycNo}</span> : null}</>
        : <span className="text-slate-500">No run</span>}</span>
      {cyc && <span className="text-sm tabular-nums text-slate-700"><span className="font-semibold text-slate-900">{hhmm(run)}</span> active</span>}
      {alert && <span className="mt-auto"><span className={`${pill} ${alert.c}`}>{alert.t}</span></span>}
    </Link>
  );
}

