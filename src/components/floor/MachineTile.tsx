'use client';
import Link from 'next/link';
import RecipeCheck from '@/components/floor/RecipeCheck';
import { BatchName, type Tone } from '@/components/ui';
import { LIMIT } from '@/lib/command';
import { FAILED, machineLeakFailures } from '@/lib/leakRules';
import { depositionHours, hhmm, hoursSince, type Machine, machineStatus, machineStatusLabel, nextCycleNo, readingAge, stoppedSince, type MState } from '@/lib/floor';
import { bareRun, batchTag, nowOn } from '@/lib/batchName';
import { cycleDefects, rpPct } from '@/lib/runInsight';
import { readyText } from '@/lib/maintenance';
import { byLine, clock, countdown, handoverOf, unreadFor } from '@/lib/shiftHandover';
import type { PrepView } from '@/lib/prepView';
import type { PlcHours } from '@/lib/runSignal';
import { gasAlerts, type Live } from '@/lib/telemetry';
import PlcMark from './PlcMark';


export const READING_OVERDUE_H = 4;
// calm board (owner 10-12-2026 "not colourful"; 20-12-2026): white cards; dot + label: Running green, Maintenance red, Shut down blue,
// idle / ready grey. Only Maintenance / Down tints the card red (owner 20-12-2026); a Running machine with a critical alarm
// (Arcing, Power trip, RP% > 5 %) keeps the white card and only its footer pill turns red; routine defects are a small grey pill.
const WHITE = 'bg-white ring-slate-900/[0.06]'; const RED = 'bg-red-50 ring-red-200';
const TONE: Record<MState, Tone> = { operational: 'green', down: 'red', prep_needed: 'neutral', cleaning: 'neutral', available: 'neutral', loaded: 'neutral' };
const DOT: Record<Tone, string> = { neutral: 'bg-slate-400', green: 'bg-emerald-500', amber: 'bg-amber-500', red: 'bg-red-500', blue: 'bg-sky-500', violet: 'bg-violet-500' };

export default function MachineTile({ m, now, href, onPick, me, prep, live, plc }: { m: Machine; now: number; href: string; /** the person looking: their own notes are not unread to them */ me?: string | null; /** tap asks what to do (reading or machine page) instead of opening href */ onPick?: () => void;
  /** prep, cleaning and shut-down progress: only for the CVD operator and the Shift Incharge (owner 25-12-2026) */ prep?: PrepView | null;
  /** the reactor PC's reading, passed only while it is fresh: the detected recipe and gas check (0198) */ live?: Live; /** growth hours from the machine's log (0200) */ plc?: PlcHours | null }) {
  const status = machineStatus(m);   // one status for every screen (audit P1-6)
  const shut = status === 'shut';   // owner 14-12-2026: shut down, waiting for the result
  // active methane hours as H:MM, the same depositionHours() as the machine page (owner 21-12-2026)
  const run = m.state === 'operational' ? (plc?.growth_h ? plc.growth_h : m.cycle?.start_at ? depositionHours(m.cycle, now) : hoursSince(m.since, shut ? new Date(m.cycle!.shutdown_at!).getTime() : now)) : null;
  const { h: read, none } = readingAge(m, now); const late = m.state === 'operational' && !shut && (read == null || read > READING_OVERDUE_H);
  // the batch's name on every machine card (owner 10-12-2026: machine + run name); its first machine in front when it started elsewhere
  // owner 20-12-2026: a machine in Maintenance shows "No run" (no stale run name or piece count), only its reason pill
  const down = m.state === 'down';
  const b = down ? null : m.batch ?? prep?.batch ?? null; const runNo = down ? null : batchTag(b, m.code)?.run ?? m.cycle?.run_no ?? b?.last_cycle?.run_no ?? null;
  // owner 19-12-2026: every card the same height, five one-line slots in the same place: code + pieces · state · run · cycle and hours ·
  // one alert (late reading, a defect written in the last reading's remark, or maintenance)
  // owner 19-12-2026: the run's defects show at once (⚠ Arcing), serious ones red. The whole cycle counts (22-12-2026, 0149): a newer reading
  // without a remark no longer hides an older Crack
  const def = m.state === 'operational' ? cycleDefects(m.cycle, !shut && typeof m.last_reading?.remark === 'string' ? m.last_reading.remark : null) : { serious: [], routine: [] };
  const rp = m.state === 'operational' && !shut ? rpPct(m.last_reading as never) : null;
  const t = { tone: !shut && stoppedSince(m.cycle) ? 'amber' as Tone : shut ? 'blue' as Tone : status === 'available' ? 'neutral' as Tone : TONE[m.state], cls: down ? RED : WHITE };
  const off = !shut && !!stoppedSince(m.cycle); const state = shut ? 'Shut down' : off ? 'Methane off' : machineStatusLabel(m);   // short: the full words are on the machine page
  const cyc = status === 'running' || status === 'shut';
  // owner 22-12-2026: the board is the reactors only; checklist progress, next steps and signers live on Today (25-12-2026: for the CVD operator and
  // the Shift Incharge the progress and the next step show here too, `prep`). Line 3 = the batch's run
  // without a machine code ("DEC 04 · C2"; a batch that started elsewhere keeps its own first machine, "PE01 · DEC 04", owner 23-12-2026) and the cycle it is on (or goes into next); line 4 = H:MM when growing
  const cycNo = cyc ? m.cycle?.cycle_no : b ? nextCycleNo(b) : null;
  const tag = nowOn(m.code, runNo) ? runNo : bareRun(runNo);
  // only urgent alerts (owner 22-12-2026): RP, an alarm or a serious defect, a reading due, the maintenance reason; written in full (2 lines at most)
  const pill = 'block max-w-full rounded-md px-1.5 py-0.5 text-xs font-semibold leading-4 line-clamp-2';
  const red = [rp !== null && rp > LIMIT.rpRed ? `RP ${rp.toFixed(1)}%` : null, def.serious.length ? `⚠ ${def.serious.join(', ')}` : null].filter(Boolean).join(' · ');
  // a Crack stays for the whole cycle, so it may not take the place of "Reading due": both show. Routine defects only fill an empty line
  const alerts: { t: string; c: string; /** one line only, with who and when under it */ by?: string }[] = [machineLeakFailures(m).length ? { t: FAILED, c: 'bg-red-500/10 text-red-700' } : null, red ? { t: red, c: 'bg-red-500/10 text-red-700' } : null,
    late ? { t: none ? `No reading · ${read == null ? '—' : `${Math.floor(read)}h`}` : `Reading due · ${Math.floor(read!)}h`, c: 'bg-amber-500/10 text-amber-800' }
      : down ? { t: m.down_reason ?? 'Maintenance', c: 'bg-red-500/10 text-red-700' } : null].filter((x) => x !== null);
  if (prep) alerts.push({ t: prep.short, by: `→ ${prep.next}`, c: `w-fit ${prep.kind === 'shutdown' ? 'bg-sky-500/10 text-sky-800' : 'bg-emerald-500/10 text-emerald-800'}` });
  // the handover (owner 24-12-2026): the plan that is on with its time left, and what was seen last with who wrote it; at most three lines so every card keeps its height
  const ho = handoverOf(m, now); const unread = unreadFor(ho, me); const plans = ho.items.filter((i) => i.plan); const p = plans.find((i) => i.plan!.kind === 'shut') ?? plans[0];
  if (p) { const c = p.plan!.kind === 'shut' ? countdown(p.plan!.due_at!, now) : null; alerts.push({ t: `${c ? `Shut ${c.t} · ${clock(p.plan!.due_at!)}` : p.text}${plans.length > 1 ? ` +${plans.length - 1}` : ''}`, c: c?.tone === 'red' ? 'bg-red-500/10 text-red-700' : c?.tone === 'amber' ? 'bg-amber-500/10 text-amber-800' : 'bg-sky-500/10 text-sky-800' }); }
  const rd = m.state === 'down' ? readyText(m.maintenance?.expected_at, now) : null; if (rd) alerts.push({ t: rd.t, c: rd.late ? 'bg-red-500/10 text-red-700' : 'bg-slate-500/10 text-slate-700' });
  if (ho.latest && alerts.length < 3) alerts.push({ t: ho.latest.text, by: byLine(ho.latest), c: 'bg-slate-500/10 text-slate-700' });
  else if (!alerts.length && def.routine.length) alerts.push({ t: def.routine.join(', '), c: 'bg-slate-500/10 text-slate-700' });
  return (
    <Link href={href} onClick={onPick ? (e) => { e.preventDefault(); onPick(); } : undefined} className={`relative flex h-full min-h-[6.5rem] min-w-0 flex-col gap-1 rounded-2xl p-3 shadow-sm ring-1 transition-transform active:scale-[0.98] ${t.cls}`}
      aria-label={[m.code, unread ? 'handover not read' : null, state, runNo ? `run ${runNo}` : null, cycNo ? `cycle ${cycNo}` : null, cyc ? hhmm(run) : null, ...alerts.map((x) => x.t), live?.detected_recipe ? `recipe ${live.detected_recipe}` : null, ...(live ? gasAlerts(live).map((g) => g.text) : []), prep ? `next ${prep.next}` : null].filter(Boolean).join(', ')}>
      <span className="flex min-w-0 items-baseline justify-between gap-1">
        <span className="flex items-center gap-1 text-lg font-semibold leading-tight text-slate-900">{m.code}{unread && <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-sky-600" title="Handover not read yet" />}{!!m.pending && <span className="h-2 w-2 shrink-0 rounded-full bg-sky-500" title="Not synced yet" />}</span>
        {b?.total_pieces ? <span className="whitespace-nowrap text-xs font-medium tabular-nums text-slate-600">{b.total_pieces} pcs</span> : null}</span>
      <span className="flex items-center gap-1.5 whitespace-nowrap text-sm font-medium text-slate-700"><span className={`h-2 w-2 shrink-0 rounded-full ${DOT[t.tone]}`} />{state}</span>
      <span className="flex min-h-5 flex-wrap items-baseline gap-x-1.5 text-sm">{runNo ? <><BatchName run={tag} asTitle />{cycNo ? <span className="text-xs font-semibold text-slate-600">· C{cycNo}</span> : null}</>
        : <span className="text-slate-500">No run</span>}</span>
      {cyc && <span className="text-sm tabular-nums text-slate-700"><span className="font-semibold text-slate-900">{hhmm(run)}</span> active{plc?.growth_h ? <PlcMark /> : null}</span>}
      {live && <RecipeCheck l={live} compact />}
      {alerts.length > 0 && <span className="mt-auto flex flex-col items-start gap-1">{alerts.map((x) => <span key={x.t} className="max-w-full"><span className={`${pill} ${x.by || plans.length ? 'line-clamp-1!' : ''} ${x.c}`}>{x.t}</span>{x.by && <span className="block truncate px-1.5 text-[11px] leading-4 text-slate-600">{x.by}</span>}</span>)}</span>}
    </Link>
  );
}

