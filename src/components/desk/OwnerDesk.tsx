'use client';
// Owner desk = 30-sec Exception Triage (owner 20-12-2026, Phase 6; was the whole-factory desk of 08-12-2026): Red / Amber reactor
// alerts first, then overnight results and the latest admin overrides. Read only: every row opens a page, nothing here saves.
import Icon from '@/components/Icon';
import { List, Loading, Row, Section, Stat, Pill } from '@/components/ui';
import { laserLot, polishLot, useLotTexts } from '@/components/LotTitle';
import { type Fix, fixLabel } from '@/lib/adminFix';
import { useEffect } from 'react';
import { useAnswer, useReload } from '@/lib/answer';
import { alertSummary, alertWhere as where, reactorAlerts, useCycles, type Alert, type LeakAlertRow } from '@/lib/command';
import { machineLeakFailures } from '@/lib/leakRules';
import { machineStatus, useFloor } from '@/lib/floor';
import { useHandovers } from '@/lib/handover';
import { useLaser } from '@/lib/laser';
import { usePolish } from '@/lib/polish';
import { supabase } from '@/lib/supabase';
import { CATEGORY_WORD } from '@/lib/alarmRules';
import { deskText, useAlarmDesk } from '@/lib/telemetry';
import { useSession } from '@/lib/session';
import { isOwner } from '@/lib/desk';

type Ovr = Pick<Fix, 'id' | 'kind' | 'field' | 'reason' | 'at' | 'machine' | 'by'>;
const OVERNIGHT_H = 16;

/** reactor + station + handover alerts for the signed-in person (shared by the owner, admin and shift incharge desks) */
export function useAlerts(now: number): Alert[] | null {
  const { floor } = useFloor(); const { laser } = useLaser(); const { board } = usePolish(); const { handovers } = useHandovers();
  const lj = laser?.pending ?? [], pj = board?.open ?? []; const names = useLotTexts([...lj.map((j) => laserLot(j)), ...pj.map((j) => polishLot(j))]);
  // failed leak tests from the server (they stay after the cycle's result is saved): asked again when the floor shows a new one, and every 5 min
  const { data: leaks, reload } = useReload<LeakAlertRow[]>('leak_failures', () => supabase().rpc('leak_failures', { p_hours: 72 }));
  const seen = `${(floor?.machines ?? []).flatMap((m) => machineLeakFailures(m).map((t) => t.id)).join()}|${Math.floor(now / 300_000)}`;
  useEffect(() => { void reload(); }, [seen, reload]);
  // machine alarms from the live telemetry (0187): Admin and Owner only
  const { person, boot } = useSession(); const desk = useAlarmDesk(person?.role === 'admin' || isOwner(person, boot) ? person?.personId : null);
  if (!floor) return null;
  return reactorAlerts(floor.machines, now, { leaks, alarms: desk.rows.map((d) => ({ code: d.code, title: `${CATEGORY_WORD[d.category]} · ${d.label}`, sub: deskText(d), ack: () => desk.ack(d) })),
    laser: lj.map((j, k) => ({ id: j.id, issued_at: j.issued_at, name: names[k] })),
    polish: pj.map((j, k) => ({ id: j.id, issued_at: j.issued_at, name: names[lj.length + k] })),
    handovers: (handovers?.pending ?? []).filter((h) => h.status !== 'rejected') });
}

/** the alert's own sign: what it is about by its shape, how urgent by its colour */
const alertIcon = (a: Alert) => <Icon k={a.kind === 'overdue' ? (a.href === '/polish' ? 'polish' : 'laser') : a.kind === 'leak' || a.kind === 'alarm' ? 'gap' : a.kind ?? 'defect'} tone={a.level} />;
export function AlertList({ alerts, limit = 12 }: { alerts: Alert[] | null; limit?: number }) {
  if (!alerts) return <Loading text="Loading alerts…" inline />;
  return <List>
    {alerts.slice(0, limit).map((a) => <Row key={a.key} href={a.href} lead={a.kind === 'alarm' ? <Pill tone="red">{a.item}</Pill> : alertIcon(a)} title={a.title} sub={a.sub} wrap={a.kind === 'alarm'}
      foot={a.ack && <div className="flex justify-end px-4 pb-2"><button type="button" onClick={a.ack} aria-label={`Acknowledge ${a.item} ${a.title}`} className="min-h-11 rounded-full px-3 text-sm font-semibold text-slate-700 ring-1 ring-inset ring-slate-400">Acknowledge</button></div>} />)}
    {alerts.length > limit && <Row href="/machines" lead={<Icon k="heat" />} title={`${alerts.length - limit} more`} sub="Open the heat grid" />}
    {!alerts.length && <Row lead={<Icon k="back" tone="green" />} title="No exceptions" sub="Readings on time, no defects, nothing overdue" />}
  </List>;
}

export default function OwnerDesk({ now, part }: { now: number; /** which Today tab asks (page.tsx) */ part: 'alerts' | 'actions' | 'plant' }) {
  const { floor } = useFloor(); const alerts = useAlerts(now); const cycles = useCycles(30);
  const { data, err } = useAnswer<Ovr[]>('overrides_20', () => supabase().rpc('admin_overrides_list', { p_limit: 20 })); const ovr = data ?? (err ? [] : null);
  const code = (id: string) => floor?.machines.find((m) => m.id === id)?.code;
  const night = (cycles ?? []).filter((c) => c.end_at && now - Date.parse(c.end_at) < OVERNIGHT_H * 3_600_000);
  const red = alertSummary(alerts ?? [], 'red'); const amber = alertSummary(alerts ?? [], 'amber');
  const ms = floor?.machines ?? []; const recent = (ovr ?? []).filter((o) => now - Date.parse(o.at) < 864e5);
  return (
    <>
      {part === 'alerts' && <>
      {/* Urgent / Watch (owner 21-12-2026): a name, what each counts, and on how many reactors / jobs, not a bare "Red 19" */}
      <div className="grid grid-cols-2 gap-2">
        <Stat icon="down" label="Urgent (Red)" value={alerts ? <>{red.n}{red.n > 0 && <span className="ml-1 text-sm font-medium text-slate-600">on {where(red)}</span>}</> : '—'} tone={red.n ? 'red' : 'green'}
          sub={<span className="line-clamp-1">{red.parts || 'Down, overdue or defects: none'}</span>} />
        <Stat icon="gap" label="Watch (Amber)" value={alerts ? <>{amber.n}{amber.n > 0 && <span className="ml-1 text-sm font-medium text-slate-600">on {where(amber)}</span>}</> : '—'} tone={amber.n ? 'amber' : 'green'}
          sub={<span className="line-clamp-1">{amber.parts || 'Reading gap, idle or handover: none'}</span>} />
      </div>
      <Section title="Exceptions"><AlertList alerts={alerts} /></Section>
      </>}
      {part === 'actions' && <>
      {(!cycles || night.length > 0) && <Section title={`Overnight results (${night.length})`}>
        {!cycles ? <Loading text="Loading results…" inline /> : <List>
          {night.map((c) => <Row key={c.id} href={`/machine?code=${code(c.machine_id) ?? ''}`} lead={<Icon k="result" />} title={`${code(c.machine_id) ?? '—'} · ${c.run_no ?? `cycle ${c.cycle_no ?? ''}`}`}
            sub={[c.avg_growth_rate != null ? `${Number(c.avg_growth_rate).toFixed(1)} µm/h` : null, c.net_weight != null ? `+${Number(c.net_weight).toFixed(2)} ct` : null, c.run_hours != null ? `${Math.round(Number(c.run_hours))} h` : null].filter(Boolean).join(' · ') || 'Result entered'} />)}
        </List>}
      </Section>}
      <Section title="Admin overrides">
        <List>
          <Row href="/overrides" lead={<Icon k="override" tone={recent.length ? 'amber' : undefined} />} title={ovr ? `${recent.length} in the last 24 h` : 'Loading…'}
            sub={recent.slice(0, 3).map((o) => `${[o.machine, fixLabel(o.kind, o.field)].filter(Boolean).join(' · ')}: ${o.reason}`).join(' | ') || 'This week, day by day, before and after'} />
        </List>
      </Section>
      </>}
      {part === 'plant' && <>
      <Stat icon="growth" label="Growing" value={floor ? `${ms.filter((m) => machineStatus(m) === 'running').length}/${ms.length}` : '—'} />
      <Section title="Command center">
        <List>
          <Row href="/machines" lead={<Icon k="heat" />} title="Machines" sub="30-reactor heat grid" />
          <Row href="/load" lead={<Icon k="laser" />} title="Laser and polish load" sub="What waits and how long, per machine, losses to check" />
          <Row href="/economics" lead={<Icon k="economics" />} title="Yield, energy & loss" sub="Leaderboard, ₹/ct, colour mix, loss waterfall" />
        </List>
      </Section>
      </>}
    </>
  );
}
