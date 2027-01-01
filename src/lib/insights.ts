// Owner insights (owner 09-12-2026): "monitor the total process and the work inside the company, analyse all metrics and
// interpret them, to help decision making". The server sends the numbers (owner_insights RPC, migration 0078); this file
// turns them into short sentences: what changed, where time and weight are lost, what is stuck, and what to do about it.

export interface Period {
  cycles: number; final_cycles: number; net_weight: number; growth_rate: number | null; mkb: number | null; cycle_hours: number | null;
  laser_jobs: number; laser_in: number; laser_out: number; laser_hours: number | null;
  polish_jobs: number; polish_hours: number | null; issued_pieces: number; issued_weight: number; purchased_ct: number;
  machine_hours: Partial<Record<'operational' | 'loaded' | 'available' | 'cleaning' | 'prep_needed' | 'down', number>>; machines: number;
}
interface Wait { n: number; avg_h: number | null; max_h: number | null; items?: string[]; ct?: number }
export interface Insights {
  days: number; server_time: string;
  periods: { cur: Period; prev: Period };
  waiting: { to_start: Wait; idle: Wait; at_laser: Wait; at_polish: Wait; finished: Wait; hold: { n: number } };
  team: { name: string; role: string; total: number; last_at: string; kinds: Record<string, number> }[];
}
export type Tone = 'good' | 'warn' | 'bad' | 'info';
export interface Finding { tone: Tone; title: string; detail: string; href?: string }

const ct = (v: number) => `${v.toLocaleString('en-IN', { maximumFractionDigits: 1 })} ct`;
const pct = (v: number) => `${Math.round(v)}%`;
const hrs = (h: number) => (h >= 48 ? `${Math.round(h / 24)} days` : `${Math.round(h)} h`);
/** change in percent from b to a; null when there is nothing to compare with */
export const change = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null || b === 0 ? null : ((a - b) / b) * 100);
const lossPct = (p: Period) => (p.laser_in > 0 ? ((p.laser_in - p.laser_out) / p.laser_in) * 100 : null);

/** share of machine time per group, for the "where machine time goes" bar */
export function machineTime(p: Period) {
  const h = p.machine_hours; const total = Object.values(h).reduce((s, v) => s + (v ?? 0), 0);
  const g = { running: h.operational ?? 0, waiting: (h.loaded ?? 0) + (h.available ?? 0), cleaning: (h.cleaning ?? 0) + (h.prep_needed ?? 0), down: h.down ?? 0 };
  return { total, ...g, share: (k: keyof typeof g) => (total > 0 ? (g[k] / total) * 100 : 0) };
}

/** the findings, most important first (bad, then warn, then good / info) */
export function interpret(d: Insights): Finding[] {
  const { cur, prev } = d.periods; const w = d.waiting; const out: Finding[] = []; const span = `${d.days} days`;
  const add = (f: Finding) => out.push(f);

  // 1. output: net weight grown, against the period before
  const dw = change(cur.net_weight, prev.net_weight);
  if (cur.cycles === 0) add({ tone: 'warn', title: `No cycle ended in the last ${span}`, detail: 'No output to measure yet. Check the machines are running.', href: '/machines' });
  else if (dw != null && dw <= -10) add({ tone: 'bad', title: `Output down ${pct(-dw)}`, detail: `${ct(cur.net_weight)} grown in the last ${span}, against ${ct(prev.net_weight)} the ${span} before (${cur.cycles} cycles, ${prev.cycles} before).`, href: '/dashboard' });
  else if (dw != null && dw >= 10) add({ tone: 'good', title: `Output up ${pct(dw)}`, detail: `${ct(cur.net_weight)} grown in the last ${span}, against ${ct(prev.net_weight)} the ${span} before.`, href: '/dashboard' });
  else add({ tone: 'info', title: `${ct(cur.net_weight)} grown in the last ${span}`, detail: dw == null ? `${cur.cycles} cycles ended.` : `About the same as the ${span} before (${ct(prev.net_weight)}).`, href: '/dashboard' });

  // 2. growth rate: the speed of the process itself — the plain average of each cycle's rate (owner 09-12-2026), not total height / total hours
  const dg = change(cur.growth_rate, prev.growth_rate);
  if (dg != null && dg <= -5) add({ tone: 'bad', title: `Average growth rate slowed ${pct(-dg)}`, detail: `${cur.growth_rate} µm/h now (average of ${cur.cycles} cycles), ${prev.growth_rate} µm/h before. Look at the slowest machines on the dashboard: recipe, gas, power or seed quality.`, href: '/dashboard' });
  else if (dg != null && dg >= 5) add({ tone: 'good', title: `Average growth rate up ${pct(dg)}`, detail: `${cur.growth_rate} µm/h now (average of ${cur.cycles} cycles), ${prev.growth_rate} µm/h before. Find what changed and keep it.`, href: '/dashboard' });

  // 3. machine time: what share actually grew diamond, and what the rest cost
  const t = machineTime(cur);
  if (t.total > 0) {
    const run = t.share('running'); const perH = t.running > 0 ? cur.net_weight / t.running : 0;   // ct grown per running machine-hour
    const lostH = t.waiting + t.cleaning + t.down; const lostCt = perH * lostH;
    const biggest = (['waiting', 'cleaning', 'down'] as const).map((k) => [k, t.share(k)] as const).sort((a, b) => b[1] - a[1])[0];
    const words = { waiting: 'waiting to be loaded or started', cleaning: 'cleaning and preparing', down: 'in maintenance' } as const;
    add({ tone: run >= 80 ? 'good' : run >= 60 ? 'warn' : 'bad', title: `Machines grew ${pct(run)} of the time`,
      detail: `The biggest loss is ${words[biggest[0]]} (${pct(biggest[1])} of machine time).${perH > 0 && lostCt >= 1 ? ` At the present rate, the time not growing cost about ${ct(lostCt)} of output.` : ''}`,
      href: biggest[0] === 'down' ? '/dashboard' : '/machines' });
  }

  // 4. stuck right now: machines loaded but not started, free machines with nothing loaded
  if (w.to_start.n > 0 && (w.to_start.max_h ?? 0) >= 2) add({ tone: 'bad', title: `${w.to_start.n} machine${w.to_start.n === 1 ? '' : 's'} loaded but not started`, detail: `${(w.to_start.items ?? []).join(', ')}. The oldest has waited ${hrs(w.to_start.max_h ?? 0)}. Every hour waiting is an hour of growth lost.`, href: '/machines' });
  if (w.idle.n > 0) add({ tone: w.idle.n >= 3 ? 'warn' : 'info', title: `${w.idle.n} machine${w.idle.n === 1 ? '' : 's'} free or being cleaned, no batch`, detail: `${(w.idle.items ?? []).slice(0, 8).join(', ')}${w.idle.n > 8 ? ' …' : ''}. Plan the next batches so they start as soon as cleaning ends.`, href: '/batches' });

  // 5. laser: weight lost and how long it takes
  const lc = lossPct(cur); const lp = lossPct(prev);
  if (lc != null) {
    const worse = lp != null && lc - lp >= 2;
    add({ tone: worse ? 'bad' : lc > 15 ? 'warn' : 'info', title: `Laser loss ${lc.toFixed(1)}%`, detail: `${ct(cur.laser_in - cur.laser_out)} lost of ${ct(cur.laser_in)} sent (${cur.laser_jobs} jobs)${lp != null ? `; ${lp.toFixed(1)}% the ${span} before` : ''}.${worse ? ' Loss went up: check the cutting plan and who did the jobs.' : ''}`, href: '/laser' });
  }
  if (w.at_laser.n > 0 && cur.laser_hours != null && (w.at_laser.max_h ?? 0) > Math.max(24, cur.laser_hours * 2))
    add({ tone: 'warn', title: `Laser is slow to return pieces`, detail: `${w.at_laser.n} pieces at the laser, the oldest for ${hrs(w.at_laser.max_h ?? 0)}; a job usually takes ${hrs(cur.laser_hours)}.`, href: '/laser' });
  if (w.at_polish.n > 0 && (w.at_polish.max_h ?? 0) > Math.max(24, (cur.polish_hours ?? 0) * 2))
    add({ tone: 'warn', title: `Polish is slow to return pieces`, detail: `${w.at_polish.n} job${w.at_polish.n === 1 ? '' : 's'} at polish, the oldest for ${hrs(w.at_polish.max_h ?? 0)}${cur.polish_hours != null ? `; a job usually takes ${hrs(cur.polish_hours)}` : ''}.`, href: '/polish' });

  // 6. finished pieces not handed over
  if (w.finished.n > 0) add({ tone: (w.finished.max_h ?? 0) > 72 ? 'warn' : 'info', title: `${w.finished.n} finished pieces not issued yet`, detail: `${ct(w.finished.ct ?? 0)} ready${(w.finished.max_h ?? 0) > 0 ? `, the oldest for ${hrs(w.finished.max_h ?? 0)}` : ''}. Issue them to the owner to close the batch.`, href: '/final' });
  if (w.hold.n > 0) add({ tone: 'info', title: `${w.hold.n} piece${w.hold.n === 1 ? '' : 's'} on hold`, detail: 'Taken out of batches: put them back, back to stock, or scrap.', href: '/hold' });

  // 7. supply: seeds bought against seeds used
  if (cur.purchased_ct > 0) add({ tone: 'info', title: `${ct(cur.purchased_ct)} of seeds bought`, detail: `In the last ${span}.`, href: '/stock' });

  // 8. the team: who is entering the work
  if (d.team.length) {
    const top = d.team[0]; const total = d.team.reduce((s, p) => s + p.total, 0);
    add({ tone: 'info', title: `${total} entries by ${d.team.length} people`, detail: `Most by ${top.name} (${top.total}). See "Work by person" below for who did what.` });
  } else add({ tone: 'warn', title: 'No work entered in the app', detail: `Nobody made an entry in the last ${span}.` });

  const rank: Record<Tone, number> = { bad: 0, warn: 1, good: 2, info: 3 };
  return out.map((f, i) => [f, i] as const).sort((a, b) => rank[a[0].tone] - rank[b[0].tone] || a[1] - b[1]).map(([f]) => f);
}

const KIND: Record<string, string> = {
  'reading.add': 'readings', 'plan.add': 'plans written', 'plan.close': 'plans closed', 'handover.seen': 'handovers read', 'cycle.start': 'cycles started', 'cycle.shutdown': 'shut downs', 'cycle.end': 'cycles ended', 'checklist.start': 'cleanings started', 'checklist.step': 'cleaning steps',
  'batch.load': 'batches loaded', 'batch.next': 'next cycles prepared', 'batch.pieces': 'pieces held, added or swapped', 'history.link': 'earlier cycles linked', 'admin.fix': 'admin corrections', 'job.edit': 'laser / polish jobs corrected', 'history.sheet': 'sheet cycles typed in', 'history.archive': 'older batches archived', 'batch.finish': 'batches finished', 'result.edit': 'results corrected', 'final.approve': 'Finals approved', 'final.keep': 'Finals kept for the next cycle', 'laser.issue': 'laser issues', 'polish.issue': 'polish issues', 'polish.receive': 'polish receipts', 'polish.send': 'polish lots sent', 'polish.resend': 'polish lots sent again',
  'hold.release': 'hold releases', 'hold.decide': 'held pieces decided', 'hold.handover': 'held lots handed over', 'hold.audit': 'held lots verified', 'hold.handover_cancel': 'handovers taken back', 'machine.down': 'machines marked down', 'machine.up': 'machines back up', 'maintenance.start': 'machines put in maintenance', 'maintenance.end': 'machines back from maintenance', 'recipe.change': 'recipes changed while running', 'cycle.start_time': 'start times corrected', 'maintenance.part': 'machine parts / changes logged', 'maintenance.log': 'maintenance work logs', 'repair.send': 'parts sent for repair', 'repair.back': 'repairs received back', 'stock.old_chocolate': 'old chocolates added', 'box.create': 'boxes made', 'box.put': 'chocolates put in boxes', 'box.take': 'chocolates taken out of boxes', 'box.edit': 'box rules changed', 'box.check': 'box checks signed', 'machine.photos': 'photos', 'final.details': 'final details',
  'owner.issue': 'issues to owner', 'utility.entry': 'utility readings', 'transfer.dept': 'transfers', 'laser.correct': 'laser corrections', 'laser.send': 'laser lots sent', 'laser.resend': 'laser lots sent again', 'laser.cancel': 'laser cancels',
  'polish.cancel': 'polish cancels', 'polish.ghanti': 'ghanti choices', 'owner.cancel': 'issue cancels', 'cylinder.issue': 'cylinder sends', 'cylinder.receive': 'cylinders received',
};
/** "readings", "laser receipts" … for an action kind */
export function kindLabel(k: string) {
  if (KIND[k]) return KIND[k];
  if (k.startsWith('laser.receive')) return 'laser receipts';
  if (k.startsWith('hold.')) return 'hold entries';
  return k.replace(/[._]/g, ' ');
}
/** the kinds of work of one person, biggest first, merged by label: "12 readings · 3 cycles ended" */
export function workSummary(kinds: Record<string, number>, max = 4) {
  const m = new Map<string, number>();
  for (const [k, n] of Object.entries(kinds)) m.set(kindLabel(k), (m.get(kindLabel(k)) ?? 0) + n);
  const list = [...m.entries()].sort((a, b) => b[1] - a[1]);
  return list.slice(0, max).map(([l, n]) => `${n} ${l}`).join(' · ') + (list.length > max ? ` · +${list.length - max} more` : '');
}
