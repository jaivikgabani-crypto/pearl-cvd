// The pre-growth relay (owner 21-12-2026): operator A signs a step, operator B arrives later and must see at a glance who did what and
// what is next. Worked out from the floor snapshot only (m.prep rows carry the signer's name since 0130), so the Machines board,
// Lab Today, the batch picker and the checklist rail all read the same progress without another query.
import type { Batch, LeakRow, Machine, StageRow } from './floor';
import { FAILED, leakFailure } from './leakRules';
import { after, cleaningProgress, lastOf, sopDuplicate } from './sop';

/** the 4 steps of the progress rail on Start cycle */
export const RAIL = ['Prep', 'Leak', 'O₂ plasma', 'Start'] as const;
export type RailStep = 1 | 2 | 3 | 4;
/** minutes without a signed step before a prepping machine is flagged amber */
export const STALL_MIN = 30;

export const STAGE_NAME: Record<string, string> = { chamber_load: 'Chamber load', condition_check: 'Condition check', change_moly: 'Rework · change moly',
  change_pieces: 'Rework · change pieces', interchange: 'Rework · interchange', o2_treatment: 'O₂ treatment', h2_run: 'H₂ run', oring: 'O-ring clean',
  plasma_on: 'Plasma on', plasma_off: 'Plasma off', maintenance_transfer: 'Sent to maintenance', chamber_open: 'Chamber open', backside_clean: 'Back-side cleaning',
  submit_vault: 'Submitted to vault', submit_laser: 'Submitted to laser' };

export type Signed = { by: string | null; at: string; /** the task signed, e.g. "Chamber load" (Left off: …) */ what?: string };
export interface PrepProgress { rail: RailStep; label: string; done: number; total: number; next: string; last: Signed | null }

/** where a batch is in pre-growth from its signed SOP rows (stage 1 counts the cleaning as done: the machine is available) */
export function prepOf(st: StageRow[], lt: LeakRow[]): PrepProgress {
  const last = latest([...st, ...lt]);
  const load = st.some((s) => s.stage === 'chamber_load'); const check = lastOf(st.filter((s) => s.stage === 'condition_check'));
  if (!load || check?.result !== 'pass') {
    const done = 1 + (load ? 1 : 0);
    return { rail: 1, label: `Prep ${done}/3`, done, total: 3, last,
      next: !load ? 'Chamber load' : check?.result === 'fail' ? 'Rework, then re-check' : 'Condition check' };
  }
  const leaks = after(lt.filter((t) => t.phase === 'pre'), check.at).sort((a, b) => a.at.localeCompare(b.at));
  if (!leaks.length) return { rail: 2, label: 'Leak 0/1', done: 0, total: 1, last, next: 'Pre-leak test' };
  // a failed test does not stop the prep (owner 28-12-2026); it stays said
  const failed = leakFailure(leaks, 'pre') ? ` · ${FAILED}` : '';
  const o2 = after(st.filter((s) => s.stage === 'o2_treatment'), leaks[0].at).length;
  if (o2 < 2) return { rail: 3, label: `O₂ ${o2}/2${failed}`, done: o2, total: 2, last, next: `O₂ round ${o2 + 1}` };
  return { rail: 4, label: `Ready to start${failed}`, done: 1, total: 1, last, next: 'Start methane' };
}

type AnyRow = { by?: string | null; at: string; stage?: string; phase?: string; result?: string | null };
const rowName = (r: AnyRow) => (r.stage ? `${STAGE_NAME[r.stage] ?? r.stage}${r.stage === 'condition_check' && r.result ? ` ${r.result === 'pass' ? 'Pass' : 'Fail'}` : ''}`
  : `${r.phase === 'post' ? 'Post' : 'Pre'}-leak ${r.result === 'pass' ? 'Pass' : FAILED}`);
const latest = (rows: AnyRow[]): Signed | null => { const r = lastOf(rows); return r ? { by: r.by ?? null, at: r.at, what: rowName(r) } : null; };

/** after Mark Shut down (owner 21-12-2026, End cycle rail): post-leak → chamber open photo → back-side cleaning → result */
export function postOf(c: { shutdown_at?: string | null; stages?: StageRow[]; leak_tests?: LeakRow[] }): PrepProgress & { rail: RailStep } {
  const st = c.stages ?? []; const lt = (c.leak_tests ?? []).filter((t) => t.phase === 'post');
  const leak = lt.length > 0; const open = st.some((s) => s.stage === 'chamber_open'); const clean = st.some((s) => s.stage === 'backside_clean');
  const done = (leak ? 1 : 0) + (open ? 1 : 0) + (clean ? 1 : 0);
  const last = latest([...st.filter((s) => !c.shutdown_at || s.at >= c.shutdown_at), ...lt]) ?? (c.shutdown_at ? { by: null, at: c.shutdown_at, what: 'Shut down' } : null);
  const failed = leakFailure(lt, 'post') ? ` · ${FAILED}` : '';
  const next = !leak ? 'Post-leak test' : !open ? 'Chamber open photo' : !clean ? 'Back-side cleaning' : 'Result entry';
  return { rail: !leak || !open ? 2 : !clean ? 3 : 4, label: `Post-cycle ${done}/3${failed}`, done, total: 3, last, next };
}

/** the relay of a machine in prep (cleaning → loaded), else null: progress, next task, last signer and how long it has been quiet */
export function machinePrep(m: Pick<Machine, 'state' | 'since' | 'prep' | 'batch' | 'checklist_done'>, steps?: { step_no: number; title: string }[], now = Date.now()):
  (PrepProgress & { idleMin: number; stalled: boolean }) | null {
  let p: PrepProgress;
  if (m.state === 'prep_needed' || m.state === 'cleaning') {
    const c = cleaningProgress(steps, m.state === 'cleaning' ? m.checklist_done : []);
    const left = (steps ?? []).find((x) => !sopDuplicate(x.title) && !(m.state === 'cleaning' && m.checklist_done.includes(x.step_no)));
    p = { rail: 1, label: c.total ? `Cleaning ${c.done}/${c.total}` : 'Cleaning', done: c.done, total: c.total, last: null, next: left?.title ?? 'Machine cleaning' };
  } else if (m.state === 'available' || m.state === 'loaded') {
    const bid = m.batch?.id; const mine = <T extends { batch_id?: string | null }>(rows: T[] | undefined) => (rows ?? []).filter((r) => !bid || !r.batch_id || r.batch_id === bid);
    const st = mine(m.prep?.stages), lt = mine(m.prep?.leak_tests);
    if (!st.length && !lt.length && !m.batch) return null;   // a free machine nobody has started on
    p = prepOf(st, lt);
  } else return null;
  const from = Math.max(p.last ? Date.parse(p.last.at) : 0, m.since ? Date.parse(m.since) : 0);
  const idleMin = from ? Math.max(0, (now - from) / 60_000) : 0;
  // a machine still waiting for its cleaning is a queue, not a stalled relay: only prep someone has begun turns amber
  return { ...p, idleMin, stalled: m.state !== 'prep_needed' && idleMin > STALL_MIN };
}

/** "12m ago", "3h ago", "2d ago" */
export const agoShort = (iso: string | null | undefined, now = Date.now()) => {
  if (!iso) return ''; const min = (now - Date.parse(iso)) / 60_000;
  return min < 1 ? 'just now' : min < 60 ? `${Math.round(min)}m ago` : min < 48 * 60 ? `${Math.round(min / 60)}h ago` : `${Math.round(min / 1440)}d ago`; };

/** "Prep 1/3 · Next: Chamber load · Last: Rajesh 12m ago" */
export const relayText = (p: PrepProgress, now = Date.now()) =>
  [p.label, `Next: ${p.next}`, p.last ? `Last: ${[p.last.by, agoShort(p.last.at, now)].filter(Boolean).join(' ')}` : null].filter(Boolean).join(' · ');

const IST_MS = 5.5 * 3_600_000;
/** the start of the 8-to-8 shift running now (08:00 or 20:00 IST) */
export function shiftStart(now = Date.now()): number {
  const ist = new Date(now + IST_MS); const h = ist.getUTCHours();
  const base = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST_MS;   // 00:00 IST today
  return h >= 20 ? base + 20 * 3_600_000 : h >= 8 ? base + 8 * 3_600_000 : base - 4 * 3_600_000;
}

export type ActivityItem = { by: string; at: string; code: string; what: string };
/** every signed floor task since `since`, from the snapshot (prep rows before a cycle, the running cycle's own rows) */
export function snapshotActivity(ms: Pick<Machine, 'code' | 'prep' | 'cycle'>[], since: number): ActivityItem[] {
  const out: ActivityItem[] = [];
  for (const m of ms) {
    const st = [...(m.prep?.stages ?? []), ...(m.cycle?.stages ?? [])]; const lt = [...(m.prep?.leak_tests ?? []), ...(m.cycle?.leak_tests ?? [])];
    for (const s of st) if (s.by && Date.parse(s.at) >= since) out.push({ by: s.by, at: s.at, code: m.code,
      what: `${STAGE_NAME[s.stage] ?? s.stage}${s.stage === 'condition_check' && s.result ? ` ${s.result === 'pass' ? 'Pass' : 'Fail'}` : ''}` });
    for (const t of lt) if (t.by && Date.parse(t.at) >= since) out.push({ by: t.by, at: t.at, code: m.code, what: `${t.phase === 'pre' ? 'Pre' : 'Post'}-leak ${t.result === 'pass' ? 'Pass' : FAILED}` });
  }
  return out;
}
/** one row per person: how many tasks, the last one, and the list (newest first); the busiest first */
export function byOperator(items: ActivityItem[]) {
  const g = new Map<string, ActivityItem[]>();
  for (const x of items) { const k = x.by.trim(); g.set(k, [...(g.get(k) ?? []), x]); }
  return [...g].map(([by, xs]) => ({ by, items: xs.sort((a, b) => b.at.localeCompare(a.at)), last: xs.reduce((a, x) => (x.at > a ? x.at : a), '') }))
    .sort((a, b) => b.items.length - a.items.length || b.last.localeCompare(a.last));
}

/** line 2 of a batch card in "Which batch goes in PExx?" (owner 21-12-2026): "34 pcs · 297.69 ct · 4d ago", plus where it was or what was
 *  done since only when that is news (another machine, polished / lasered); "Cycle N next" is the C-pill, a laser / polish hold the amber pill */
export function pickerLine(b: Pick<Batch, 'total_pieces' | 'weight_now' | 'total_weight' | 'last_cycle' | 'loaded_at' | 'cycles_done' | 'route'>, code: string, now = Date.now()) {
  const ct = Number(b.weight_now ?? b.total_weight ?? 0);
  const done = (b.route?.steps ?? []).filter((x) => x.back_at).at(-1);
  const since = b.route?.at === 'lab' || !b.route ? (done ? (done.dept === 'polish' ? 'polished' : done.mode === 'separate' ? 'separated' : 'lasered') : null) : null;
  const when = b.last_cycle?.end_at ? agoShort(b.last_cycle.end_at, now) : b.loaded_at ? `made ${agoShort(b.loaded_at, now)}` : null;
  return [`${b.total_pieces} pcs`, ct > 0 ? `${ct.toFixed(2)} ct` : null, when, b.last_cycle?.machine && b.last_cycle.machine !== code ? `last on ${b.last_cycle.machine}` : null, since]
    .filter(Boolean).join(' · ');
}

/** the sign button never truncates (owner 22-12-2026): "Sign Chamber load · PIN", or "Sign · PIN" when the name is long (the card's title says it) */
export const signText = (t: { label: string; short?: string }) => { const x = `Sign ${t.short ?? t.label} · PIN`; return x.length <= 26 ? x : 'Sign · PIN'; };
