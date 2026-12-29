// Admin corrections (0172, owner 24-12-2026): the words of the log, before → after, and what a correction changes. One place for the correction
// sheets, the digest the owner reads (/overrides) and the owner's screen.
import { batchCode } from './peCode';
import { targetText } from './seedHeight';

export interface Fix { id: string; kind: string; field: string | null; old: unknown; new: unknown; reason: string; at: string; machine: string | null; cycle_no: number | null; run_no: string | null; by: string | null;
  /** 0172 */ type?: string | null; id_of?: string | null; no?: string | null; pcs?: number | null }
export const FIX_LABEL: Record<string, string> = { start_at: 'Start time changed', shutdown_at: 'Shut-down time changed', pause_at: 'Pause time changed', resume_at: 'Resume time changed', skip_step: 'Step skipped', backlog: 'Backlog mode', polish_unfaced: 'Unfaced pieces to polish',
  handover_receipt: 'Receipt accepted for a missing receiver', result_edit: 'Result corrected', final_approval: 'Final approval', laser_entry: 'Entered for the laser', polish_entry: 'Entered for polish',
  fix_pieces: 'Pieces corrected', fix_moly: 'Molies corrected', fix_batch_name: 'Batch name corrected', fix_batch_moly: 'Molies of a batch corrected', fix_cycle_no: 'Cycle numbers corrected',
  cancel_start: 'Start cancelled', cancel_batch: 'Batch cancelled', cancel_laser: 'Laser issue cancelled', cancel_polish: 'Polish issue cancelled' };
/** a correction of an open laser / polish job (0175) is logged beside the entries made for them, with the field "job_details" */
const JOB = 'job_details';
export const fixLabel = (kind: string, field?: string | null) => (field === JOB ? (kind === 'polish_entry' ? 'Polish job corrected' : 'Laser job corrected') : FIX_LABEL[kind] ?? kind.replace(/_/g, ' '));
export const FIX_GROUPS = [['cancel', 'Cancelled', ['cancel_start', 'cancel_batch', 'cancel_laser', 'cancel_polish']], ['pieces', 'Pieces, molies & jobs', ['fix_pieces', 'fix_moly', 'fix_batch_moly']],
  ['time', 'Times & names', ['start_at', 'shutdown_at', 'pause_at', 'resume_at', 'backlog', 'fix_batch_name', 'fix_cycle_no']], ['result', 'Results', ['result_edit', 'final_approval']],
  ['step', 'Steps skipped', ['skip_step', 'polish_unfaced', 'handover_receipt', 'laser_entry', 'polish_entry']]] as const;
export type FixGroup = (typeof FIX_GROUPS)[number][0];
export const groupOf = (kind: string, field?: string | null): FixGroup => field === JOB ? 'pieces' : FIX_GROUPS.find(([, , ks]) => (ks as readonly string[]).includes(kind))?.[0] ?? 'step';
/** how loud it is in the digest: a cancelled start or batch is what the owner wants to see first */
export const fixTone = (kind: string, field?: string | null) => (groupOf(kind, field) === 'cancel' ? 'red' : groupOf(kind, field) === 'step' ? 'amber' : 'blue') as 'red' | 'amber' | 'blue';

export const STATUS_WORD: Record<string, string> = { available: 'in stock', in_batch: 'in batch', in_machine: 'on a machine', at_laser: 'at laser', at_polish: 'at polish', finished: 'final', issued: 'issued', consumed: 'used up', scrapped: 'scrapped', completed: 'final', in_use: 'in use' };
const UNIT: Record<string, string> = { weight: ' ct', length: ' mm', width: ' mm', height: ' mm' };
const NAME: Record<string, string> = { status: '', weight: 'weight', length: 'length', width: 'width', height: 'height', colour: 'colour', stress: 'stress' };
const num = (v: unknown) => String(Number(Number(v).toFixed(3)));
const said = (k: string, v: unknown, moly = false) => (v == null ? '—' : k === 'status' ? (moly && v === 'available' ? 'free' : moly && v === 'scrapped' ? 'out of use' : STATUS_WORD[String(v)] ?? String(v)) : UNIT[k] ? `${num(v)}${UNIT[k]}` : String(v));
type Item = Record<string, unknown> & { no?: string };

/** what one piece (or many alike) went from and to: "in batch → in stock · weight 1.5 ct → 1.55 ct" */
export function itemChange(o: Item, n: Item, moly = false): string {
  return Object.keys(n).filter((k) => k !== 'no').map((k) => `${NAME[k] ? `${NAME[k]} ` : ''}${said(k, o[k], moly)} → ${said(k, n[k], moly)}`).join(' · ');
}
/** pieces changed in the same way are one line */
export function pieceGroups(o: unknown, n: unknown, moly = false): { text: string; nos: string[] }[] {
  const olds = Array.isArray(o) ? (o as Item[]) : []; const news = Array.isArray(n) ? (n as Item[]) : []; const by = new Map<string, string[]>();
  news.forEach((x, i) => { const t = itemChange(olds[i] ?? {}, x, moly); by.set(t, [...(by.get(t) ?? []), String(x.no ?? '')]); });
  return [...by].map(([text, nos]) => ({ text, nos }));
}
const run = (a: number[]) => (a.length ? (a.length === 1 ? `cycle ${a[0]}` : `cycles ${Math.min(...a)}–${Math.max(...a)}`) : 'no cycle');
const back = (n: unknown) => { const v = (n as Record<string, unknown> | null)?.['back in stock']; return v == null ? null : `${v} piece${Number(v) === 1 ? '' : 's'} back in stock`; };
/** before → after of the batch-level corrections, in one line */
const JOB_NAME: Record<string, string> = { processes: 'processes', sr_target_um: 'seed height', target_um: 'target height', slices_per: 'slices per block', side: 'side', notes: 'remarks' };
const jobSaid = (k: string, v: unknown) => (v == null || v === '' ? '—' : k === 'processes' ? (v as string[]).join(' + ') || '—' : k === 'sr_target_um' || k === 'target_um' ? targetText(Number(v)) : k === 'side' ? (v === 'both' ? 'both sides' : `${String(v)} side`) : `“${String(v)}”`);
export function fixText(r: Pick<Fix, 'kind' | 'old' | 'new'> & { field?: string | null }, when: (iso: string) => string): string | null {
  const o = (r.old ?? {}) as Record<string, unknown>; const n = (r.new ?? {}) as Record<string, unknown>; const name = (x: Record<string, unknown>) => (x.run ? batchCode(x.machine as string, x.run as string) : 'no name');
  if (r.field === JOB) return Object.keys(JOB_NAME).filter((k) => k in o || k in n).map((k) => `${JOB_NAME[k]} ${jobSaid(k, o[k])} → ${jobSaid(k, n[k])}`).join(' · ');
  switch (r.kind) {
    case 'fix_batch_name': return `${name(o)} → ${name(n)}`;
    case 'fix_batch_moly': return `${((o.molies as string[] | null) ?? ['none']).join(', ')} → ${((n.molies as string[] | null) ?? ['none']).join(', ')}${o.holder !== n.holder ? ` · holder Ø ${o.holder ?? '—'} → ${n.holder ?? '—'}` : ''}`;
    case 'fix_cycle_no': return `${run((o.cycles as number[]) ?? [])} → ${run((n.cycles as number[]) ?? [])}`;
    case 'cancel_start': return [`${o.machine ?? '—'}`, o.cycle != null && `cycle ${o.cycle}`, o.start_at && `started ${when(String(o.start_at))}`, n.machine_is === 'needs cleaning' ? 'machine needs cleaning' : 'machine ready again'].filter(Boolean).join(' · ');
    case 'cancel_batch': return [o.run ? name(o) : null, back(n)].filter(Boolean).join(' · ');
    case 'cancel_laser': case 'cancel_polish': return [o.issued ? `issued ${when(String(o.issued))}` : null, back(n)].filter(Boolean).join(' · ');
    default: return null;
  }
}
const DAY = 864e5;
/** the owner's digest: this week against the week before, by kind of correction, and the days newest first (factory days, IST) */
export function digest(rows: Fix[], now = Date.now(), group: FixGroup | '' = '') {
  const age = (r: Fix) => now - Date.parse(r.at); const week = rows.filter((r) => age(r) < 7 * DAY); const before = rows.filter((r) => age(r) >= 7 * DAY && age(r) < 14 * DAY).length;
  const counts = Object.fromEntries(FIX_GROUPS.map(([g]) => [g, week.filter((r) => groupOf(r.kind, r.field) === g).length])) as Record<FixGroup, number>;
  const days = new Map<string, Fix[]>(); for (const r of rows) { if (group && groupOf(r.kind, r.field) !== group) continue; const d = new Date(Date.parse(r.at) + 19_800_000).toISOString().slice(0, 10); days.set(d, [...(days.get(d) ?? []), r]); }
  return { week: week.length, before, counts, days: [...days].sort((a, b) => b[0].localeCompare(a[0])).map(([d, list]) => ({ day: d, list: list.sort((a, b) => b.at.localeCompare(a.at)) })) };
}

/** what may be typed for one piece; empty = leave as it is */
export interface PieceForm { status: string; weight: string; length: string; width: string; height: string; color: string }
export interface FixRow { id: string; no: string; status: string; weight?: number | null; length?: number | null; width?: number | null; height?: number | null; color?: string | null }
export const pieceForm = (r?: FixRow | null): PieceForm => ({ status: '', weight: r?.weight != null ? num(r.weight) : '', length: r?.length != null ? num(r.length) : '', width: r?.width != null ? num(r.width) : '', height: r?.height != null ? num(r.height) : '', color: '' });
/** the payload's `set`, and what is wrong in plain words. Sizes only for one piece; an emptied box changes nothing */
export function pieceSet(rows: FixRow[], f: PieceForm): { set: Record<string, unknown>; error: string | null } {
  const set: Record<string, unknown> = {}; const one = rows.length === 1 ? rows[0] : null;
  if (f.status && rows.some((r) => r.status !== f.status)) set.status = f.status;
  if (f.color) set.color_id = f.color;
  const LIM = { weight: [0.001, 5000], length: [0.1, 250], width: [0.1, 250], height: [0.01, 100] } as const;
  for (const k of ['weight', 'length', 'width', 'height'] as const) {
    if (!one || !f[k].trim()) continue; const v = Number(f[k]); if (!Number.isFinite(v) || v < LIM[k][0] || v > LIM[k][1]) return { set, error: `The ${k} cannot be right.` };
    if (one[k] == null || num(one[k]) !== num(v)) set[k] = v;
  }
  return { set, error: Object.keys(set).length ? null : 'Nothing is changed yet.' };
}
