// Plans, ticked observations and the shift handover (owner 24-12-2026, 0167). Pure rules for the reading form, the board and the machine pages.
//  - "Okay" and "Continue running" are the usual answers: they hand nothing over and never show as unread
//  - a plan stays on until it is done, cancelled, replaced or the cycle stops; a later "Continue running" does not wipe it
//  - unread = something to know (an open plan, or an observation / defect of this shift or the one before) that nobody but its writer has tapped "Got it" for in the shift running now
import { checkRemark, type IssueKey, PARAMS, planText } from './runInsight';
import { type DefectChip, isOkay, shiftOf } from './runFeed';

export type ObsTag = { key: string; label: string; ok?: boolean; /** also ticks the quick defect of the same name */ defect?: IssueKey; serious?: boolean };
export const OBS: { group: string; items: ObsTag[] }[] = [
  { group: 'Pieces', items: [{ key: 'pieces_ok', label: 'Clean', ok: true }, { key: 'dots', label: 'Minor dots', defect: 'dots' }, { key: 'cloud', label: 'Cloudy', defect: 'cloud' }, { key: 'inclusion', label: 'Inclusion', defect: 'inclusion' }, { key: 'grit', label: 'Grit' },
    { key: 'heat', label: 'Reddish / overheat', defect: 'heat', serious: true }, { key: 'crack', label: 'Crack seen', defect: 'crack', serious: true }, { key: 'move', label: 'Piece shifted', defect: 'move', serious: true }, { key: 'uneven', label: 'Uneven growth' }, { key: 'poly', label: 'Edge poly', defect: 'poly' }] },
  { group: 'Plasma', items: [{ key: 'plasma_ok', label: 'Stable', ok: true }, { key: 'plasma_unstable', label: 'Unstable' }, { key: 'plasma_rp', label: 'High RP / arcing', serious: true }, { key: 'plasma_edge', label: 'Edge hot' }, { key: 'plasma_dim', label: 'Dim' }] },
  { group: 'Machine', items: [{ key: 'gas_ok', label: 'Gas stable', ok: true }, { key: 'temp_up', label: 'Temp rising' }, { key: 'power_down', label: 'Power stepped down' }, { key: 'watch_vac', label: 'Vacuum / chiller watch' }] },
];
const TAGS = new Map(OBS.flatMap((g) => g.items.map((i) => [i.key, { ...i, group: g.group }] as const)));
export const OK_TAGS = [...TAGS.values()].filter((t) => t.ok).map((t) => t.key);
/** the words of a tick on their own: "Plasma dim", "Pieces clean", "Grit" */
export const tagWords = (key: string) => { const t = TAGS.get(key); return !t ? key : t.group === 'Plasma' && !/plasma|RP/i.test(t.label) ? `Plasma ${t.label.toLowerCase()}` : t.key === 'pieces_ok' ? 'Pieces clean' : t.label; };
/** tick one: a "nothing wrong" tick and the others of its group exclude each other */
export function toggleTag(on: string[], key: string): string[] {
  if (on.includes(key)) return on.filter((k) => k !== key);
  const t = TAGS.get(key); if (!t) return on; const same = (k: string) => TAGS.get(k)?.group === t.group;
  return [...on.filter((k) => !same(k) || (!t.ok && !TAGS.get(k)?.ok)), key];
}
/** what is saved as the observation: "Okay", or "Grit · Plasma dim · <own words>" */
export function obsText(tags: string[], note = ''): string | null {
  const own = note.trim(); const all = OK_TAGS.every((k) => tags.includes(k)) && tags.length === OK_TAGS.length;
  return [...(all ? ['Okay'] : [...TAGS.keys()].filter((k) => tags.includes(k)).map(tagWords)), ...(own ? [own] : [])].join(' · ') || null;
}
/** the ticks that say something is wrong, as chips for the run feed; null when the row has no ticks (older readings) */
export function tagChips(tags: unknown): DefectChip[] | null {
  if (!Array.isArray(tags) || !tags.length) return null;
  return (tags as string[]).filter((k) => TAGS.has(k) && !TAGS.get(k)!.ok).map((k) => ({ label: tagWords(k), n: null, serious: !!TAGS.get(k)!.serious }));
}

// ── plans
export type PlanKind = 'shut' | 'param' | 'watch' | 'check';
export type PlanItem = { id: string; kind: PlanKind; due_at?: string | null; data?: { param?: string; to?: number | null; what?: string[]; cells?: number[]; cell_ids?: string[] }; note?: string | null };
export type OpenPlan = PlanItem & { at: string; by: string | null; by_id: string | null };
/** what a form holds: new plans (none = Continue running) and the open ones ticked off with it */
export type Plan = { items: PlanItem[]; close: Record<string, 'done' | 'cancelled'> };
export const NO_PLAN: Plan = { items: [], close: {} };
export const PLAN_CHIPS: { kind: PlanKind; label: string }[] = [{ kind: 'shut', label: 'Shut down' }, { kind: 'param', label: 'Adjust parameter' }, { kind: 'watch', label: 'Watch pieces' }, { kind: 'check', label: 'Maintenance check' }];
/** the values an operator may be asked to change (the gas recipe is not shown to operators except H2, owner 02-12-2026) */
export const PLAN_PARAMS = [{ key: 'power', label: 'Power', unit: 'W' }, { key: 'temp', label: 'Temp', unit: '°C' }, { key: 'chamber', label: 'Chamber', unit: '' }, { key: 'plenum', label: 'Plenum', unit: '' }, { key: 'h2', label: 'H2', unit: 'sccm' }];
export const WATCH = ['Dots', 'Crack', 'Cloud', 'Inclusion', 'Overheat', 'Moved', 'Uneven growth'];
export const CHECKS = ['Chiller / water', 'Vacuum / leak', 'Gas line', 'Plasma match / RP', 'Call Shift Incharge'];

const IST = 'Asia/Kolkata';
export const clock = (iso: string | number) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: IST, hour: '2-digit', minute: '2-digit' });
const dayKey = (t: number) => new Date(t + 5.5 * 3_600_000).toISOString().slice(0, 10);
/** "22:00", or "26 Dec, 22:00" on another day */
export const dueText = (iso: string, now = Date.now()) => (dayKey(Date.parse(iso)) === dayKey(now) ? clock(iso) : `${new Date(iso).toLocaleDateString('en-IN', { timeZone: IST, day: 'numeric', month: 'short' })}, ${clock(iso)}`);
/** the next time a wall clock in the factory shows HH:MM */
export function nextAt(hhmm: string, now = Date.now()): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm); if (!m) return null; let t = Date.parse(`${dayKey(now)}T${m[1].padStart(2, '0')}:${m[2]}:00+05:30`); if (t < now - 60_000) t += 24 * 3_600_000; return new Date(t).toISOString();
}
/** "in 2:10 h", "now", "1:05 h late" */
export function countdown(iso: string, now = Date.now()): { t: string; tone: 'red' | 'amber' | 'sky' } {
  const min = Math.round((Date.parse(iso) - now) / 60_000); const h = (x: number) => `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')} h`;
  return min < -5 ? { t: `${h(-min)} late`, tone: 'red' } : min <= 1 ? { t: 'now', tone: 'red' } : { t: `in ${h(min)}`, tone: min <= 60 ? 'amber' : 'sky' };
}
const unitOf = (k?: string) => PLAN_PARAMS.find((p) => p.key === k) ?? PARAMS.find((p) => p.key === k);
/** "Shut down at 22:00", "Power → 3200 W", "Watch dots, crack · pieces 3, 7", "Check chiller / water". now_no: cell id → its number today */
export function planLabel(p: PlanItem, now = Date.now(), nowNo?: Map<string, number>): string {
  const d = p.data ?? {}; const own = p.note?.trim() ? ` · ${p.note.trim()}` : ''; const what = (d.what ?? []).filter(Boolean);
  if (p.kind === 'shut') return `Shut down at ${p.due_at ? dueText(p.due_at, now) : '?'}${own}`;
  if (p.kind === 'param') { const u = unitOf(d.param); return u ? `${u.label} → ${d.to ?? '?'}${u.unit ? ` ${u.unit}` : ''}${own}` : `Change a parameter${own}`; }
  if (p.kind === 'check') return what.length === 1 && what[0].startsWith('Call') ? `${what[0]}${own}` : `Check ${what.join(', ').toLowerCase() || 'the machine'}${own}`;
  const nos = d.cell_ids?.length && nowNo ? d.cell_ids.map((i) => nowNo.get(i)).filter((x): x is number => x != null).sort((a, b) => a - b) : d.cells ?? [];
  return `Watch ${what.join(', ').toLowerCase() || 'the pieces'}${nos.length ? ` · piece${nos.length === 1 ? '' : 's'} ${nos.join(', ')}` : ''}${own}`;
}
/** what is still missing before it can be saved, or null */
export function planGap(items: PlanItem[], now = Date.now()): string | null {
  for (const p of items) {
    if (p.kind === 'shut' && !p.due_at) return 'When should it be shut down?';
    if (p.kind === 'shut' && Date.parse(p.due_at!) < now - 10 * 60_000) return 'The shut-down time has passed: pick a new one.';
    if (p.kind === 'param' && (!p.data?.param || !(Number(p.data?.to) > 0))) return 'Which value, and to what?';
    if (p.kind === 'watch' && !p.data?.what?.length && !p.data?.cells?.length && !p.note?.trim()) return 'What should be watched?';
    if (p.kind === 'check' && !p.data?.what?.length && !p.note?.trim()) return 'What should be checked?';
  }
  return null;
}
/** the save: the plans, and the one word older phones and older screens read */
export function planPayload(plan: Plan, atMs = Date.now()) {
  const k = (x: PlanKind) => plan.items.find((p) => p.kind === x); const shut = k('shut');
  const h = shut?.due_at ? Math.max(0, Math.round((Date.parse(shut.due_at) - atMs) / 36_000) / 100) : null;
  return { plan: shut ? (h && h > 0.1 ? 'shut_after' : 'shut_now') : k('param') ? 'change_param' : k('check') ? 'maintenance' : k('watch') ? 'watch_pieces' : 'continue', plan_hours: shut && h && h > 0.1 ? h : null,
    plans: plan.items, plans_close: Object.entries(plan.close).map(([id, how]) => ({ id, how })) };
}
/** a saved reading or report: every plan in words, or the older single one; null = no plan */
export function plansText(r: Record<string, unknown>, atIso?: string | null): string | null {
  if (Array.isArray(r.plans) && r.plans.length) return (r.plans as PlanItem[]).map((p) => planLabel(p, atIso ? Date.parse(atIso) : undefined)).join(' · ');
  return planText(r.plan as string | null, r.plan_hours, atIso);
}

// ── the handover of one machine
export type Handover = { plans: OpenPlan[]; note: null | { id: string; at: string; text: string; tags: string[] | null; by: string | null; by_id: string | null };
  report: null | { id: string; at: string; defects: Record<string, number> | null; events: string[] | null; note: string | null; by: string | null; by_id: string | null }; seen: { at: string; by: string | null; by_id: string | null }[] };
type HM = { state: string; cycle?: { shutdown_at?: string | null } | null; handover?: Handover | null };
export type HItem = { id: string; kind: 'plan' | 'note' | 'report'; at: string; by: string | null; by_id: string | null; text: string; serious: boolean; plan?: OpenPlan };
export const shiftName = (iso: string | number) => (shiftOf(iso).kind === 'day' ? 'Day' : 'Night');
/** "Ravi · Day 14:10" */
export const byLine = (x: { by: string | null; at: string }) => `${(x.by ?? 'Someone').split(' ')[0]} · ${shiftName(x.at)} ${clock(x.at)}`;
const SERIOUS = /crack|break|broken|moved|shifted|over ?heat|\barc|trip/i;

export function handoverOf(m: HM, now = Date.now(), nowNo?: Map<string, number>) {
  const h = m.state === 'operational' && !m.cycle?.shutdown_at ? m.handover : null; const items: HItem[] = []; const shift = shiftOf(now); const since = shift.from - 12 * 3_600_000;
  for (const p of h?.plans ?? []) items.push({ id: p.id, kind: 'plan', at: p.at, by: p.by, by_id: p.by_id, text: planLabel(p, now, nowNo), serious: false, plan: p });
  const rep = h?.report && Date.parse(h.report.at) >= since ? h.report : null; const note = h?.note && Date.parse(h.note.at) >= since && !isOkay(h.note.text) ? h.note : null;
  const said = rep ? checkRemark({ ok: false, issues: rep.defects ?? {}, events: rep.events ?? [], note: rep.note ?? '' }) : null;
  if (rep && said) items.push({ id: rep.id, kind: 'report', at: rep.at, by: rep.by, by_id: rep.by_id, text: said, serious: SERIOUS.test(said) });
  if (note) items.push({ id: note.id, kind: 'note', at: note.at, by: note.by, by_id: note.by_id, text: note.text, serious: SERIOUS.test(note.text) });
  const last = items.reduce<HItem | null>((a, b) => (!a || Date.parse(b.at) > Date.parse(a.at) ? b : a), null);
  // "Got it" counts from the shift running now, after the newest item, by somebody else than its writer
  const from = last ? Math.max(shift.from, Date.parse(last.at)) : 0; const seen = last ? (h?.seen ?? []).filter((s) => Date.parse(s.at) >= from && s.by_id !== last.by_id) : [];
  return { items, last, seen, shift, open: !!last && !seen.length, latest: [...items].filter((i) => i.kind !== 'plan').sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] ?? null };
}
/** the dot: there is something to know and it is not the reader's own */
export const unreadFor = (h: ReturnType<typeof handoverOf>, personId?: string | null) => h.open && h.last!.by_id !== personId;
/** "Seen by Mahesh · Day 08:12", "Not yet seen by the Day shift" */
export const seenLine = (h: ReturnType<typeof handoverOf>) => (!h.last ? null : h.seen.length ? `Seen by ${h.seen.map((s) => byLine({ by: s.by, at: s.at })).join(', ')}` : `Not yet seen by the ${h.shift.kind === 'day' ? 'Day' : 'Night'} shift`);

/** the strip on top of the board */
export function handoverSummary<M extends HM & { code: string }>(ms: M[], now: number, personId?: string | null) {
  const rows = ms.map((m) => ({ m, h: handoverOf(m, now) })); const shuts = rows.flatMap(({ m, h }) => h.items.filter((i) => i.plan?.kind === 'shut').map((i) => ({ m, due: i.plan!.due_at! }))).sort((a, b) => Date.parse(a.due) - Date.parse(b.due));
  const end = shiftOf(now).from + 12 * 3_600_000;
  return { shift: shiftOf(now).kind, unread: rows.filter((r) => unreadFor(r.h, personId)).map((r) => r.m.code), plans: rows.filter((r) => r.h.items.some((i) => i.kind === 'plan')).map((r) => r.m.code),
    seenBad: rows.filter((r) => r.h.latest).map((r) => r.m.code), next: shuts[0] ? { code: shuts[0].m.code, due: shuts[0].due } : null, shutThisShift: shuts.filter((s) => Date.parse(s.due) <= end).length };
}
export const cellNos = (cells?: { id?: string; cell_no: number }[] | null) => new Map((cells ?? []).filter((c) => c.id).map((c) => [c.id!, c.cell_no]));

