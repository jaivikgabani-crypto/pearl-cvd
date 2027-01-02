// Run Feed (owner 24-12-2026, redone 31-12-2026): the run told shift by shift. Pure helpers, drawn by components/floor/RunFeed.tsx.
//  - every human reading is its own card with only its own photos; nothing is folded into a digest or mixed with another moment
//  - the log adds milestones and high-signal events only (lib/runSignal.ts: a fault must last 5 minutes)
//  - filters: All · Readings · Alerts & defects · Changes
import { isFineWords } from './obsChips';
import { EVENTS, fmtN, ISSUES, num, type Reading, reEscape, remarkEvents, remarkIssues, usualBand, values } from './runInsight';

export type Tone = 'red' | 'amber' | 'sky' | 'quote';
export type EType = 'reading' | 'defect' | 'start' | 'shutdown' | 'recipe' | 'leak' | 'heat' | 'stage' | 'stop' | 'resume' | 'result' | 'clean' | 'edit' | 'milestone' | 'episode' | 'load';
export type Delta = { k: string; from: number; to: number; /** the new value against this machine's usual range */ out?: 'high' | 'low' | null; band?: string };
export type DefectChip = { label: string; n: number | null; pieces?: number[]; serious: boolean };
export type FeedEntry<P = unknown> = { id: string; at: string; type: EType; tag?: string; by: string | null; lines: { t: string; tone?: Tone }[];
  changes: Delta[]; photos: P[]; /** nothing to look at: not in Highlights */ quiet: boolean;
  badges?: { t: string; tone: 'green' | 'red' | 'violet' | 'amber' }[]; photoLabel?: string;
  /** a fault, a trip or an alarm */ alert?: boolean;
  /** what the machine's own log says about this moment: "Plasma off" at … */ plc?: { t: string; at: string }[];
  /** the log's own start and end of what the card tells */ span?: { from: string; to: string }; /** the log's own before → after of what moved (temp, fp, pres) */ moves?: { k: string; from: number; to: number }[]; /** the recipe LabVIEW named then */ recipes?: string[];
  defects?: DefectChip[]; /** machine events written (plasma, arcing …) */ events?: string[];
  /** go: "continue running", the usual answer; else something somebody must do */ plan?: { t: string; go: boolean } | null;
  /** values that just left the usual range */ crossed?: Delta[]; vals?: { temp: number | null; power: number | null }; /** everything typed in the reading, in the order of the form */ params?: { k: string; v: number }[];
  /** the one line of a reading: temperature, power, pressure, each with its change since the reading before */ metrics?: Metric[] };
export type Metric = { k: 'temp' | 'power' | 'chamber'; v: number; d: number | null };
const METRIC: { k: Metric['k']; unit: string }[] = [{ k: 'temp', unit: '°C' }, { k: 'power', unit: 'W' }, { k: 'chamber', unit: 'Torr' }];
type Values = { k: string; v: number }[] | undefined;
export function readingMetrics(now: Values, before: Values): Metric[] {
  const at = (l: Values, k: string) => l?.find((x) => x.k === k)?.v ?? null;
  return METRIC.flatMap(({ k }) => { const v = at(now, k), was = at(before, k); return v === null ? [] : [{ k, v, d: was === null || was === v ? null : Math.round((v - was) * 100) / 100 }]; });
}
/** "893 °C (+3)" */
export const metricText = (m: Metric) => `${fmtN(m.v)} ${METRIC.find((x) => x.k === m.k)!.unit}${m.d === null ? '' : ` (${m.d > 0 ? '+' : ''}${fmtN(m.d)})`}`;
/** the chips under a reading: a set point and its actual are one, "Chamber 98 / 100" (actual of set); reflected power is "Refl" */
export function paramChips(params: { k: string; v: number }[], label: (k: string) => string, unit: (k: string) => string): { keys: string[]; text: string }[] {
  const at = new Map(params.map((p) => [p.k, p.v])); const done = new Set<string>();
  return params.flatMap((p) => {
    const k = p.k.replace(/_set$/, ''); if (done.has(k)) return []; done.add(k);
    const set = at.get(`${k}_set`), act = at.get(k); const u = unit(k) ? ` ${unit(k)}` : '';
    if (set === undefined) return [{ keys: [k], text: `${k === 'ref_power' ? 'Refl' : label(k)} ${fmtN(act!)}${u}` }];
    return [{ keys: [k, `${k}_set`], text: `${label(k).replace(/ act\.$/, '')} ${act === undefined ? '—' : fmtN(act)} / ${fmtN(set)}${u}` }];
  });
}

const IST_MS = 5.5 * 3_600_000;
export type FeedShift = { key: string; kind: 'day' | 'night'; /** start of the shift, ms */ from: number };
/** the 8-to-8 shift a moment belongs to; after midnight the night still belongs to the evening it began */
export function shiftOf(iso: string | number): FeedShift {
  const t = typeof iso === 'number' ? iso : Date.parse(iso); const n = Math.floor((t + IST_MS - 8 * 3_600_000) / (12 * 3_600_000));
  const from = n * 12 * 3_600_000 + 8 * 3_600_000 - IST_MS; const kind = n % 2 === 0 ? 'day' : 'night';
  return { key: `${new Date(from + IST_MS).toISOString().slice(0, 10)}-${kind}`, kind, from };
}

/** the entries by shift, keeping their order */
export function byShiftGroup<E extends { at: string }>(list: E[]): (FeedShift & { e: E[] })[] {
  const out: (FeedShift & { e: E[] })[] = [];
  for (const e of list) { const s = shiftOf(e.at); const g = out.at(-1); if (g?.key === s.key) g.e.push(e); else out.push({ ...s, e: [e] }); }
  return out;
}

const OKAY = /^(ok(ay)?|fine|normal|good|all (ok(ay)?|good|fine)|stable|clean|pcs ok|no (issue|problem|change)s?|(plasma|gas) stable|pieces clean)[.! ]*$/i;   // the same words as obs_is_okay() (0167)
/** a word that says nothing is wrong ("Okay", "pcs ok") */
export const isOkay = (t?: unknown) => typeof t !== 'string' || !t.trim() || t.split(' · ').every((p) => OKAY.test(p.trim()) || isFineWords(p));

/** a written remark as chips (defects, machine events) and the words that are left over */
export function splitRemark(remark?: string | null): { defects: DefectChip[]; events: string[]; rest: string | null } {
  if (!remark) return { defects: [], events: [], rest: null };
  const defects = remarkIssues(remark).map((x) => ({ label: x.label, n: x.pcs, serious: !!ISSUES.find((i) => i.key === x.key)?.serious }));
  const events = remarkEvents(remark).map((e) => e.label);
  const made = (p: string) => OKAY.test(p) || ISSUES.some((i) => new RegExp(`^\\d+ pcs? ${reEscape(i.word)}$`, 'i').test(p)) || EVENTS.some((e) => e.label.toLowerCase() === p.toLowerCase());
  const rest = remark.split(' · ').map((p) => p.trim()).filter((p) => p && !made(p)).join(' · ');
  return { defects, events, rest: rest || null };
}

/** a free-text observation: the defects it names as chips ("no dots" names none); the words themselves always stay */
export function observed(text?: unknown): Pick<ReturnType<typeof splitRemark>, 'defects' | 'events'> {
  const t = typeof text === 'string' ? text.replace(/\b(no|not|without|nil|zero)\b[^,.&·;+]*/gi, '') : ''; const { defects, events } = splitRemark(t); return { defects, events };
}
/** chips of the same defect once, with the larger count */
export function mergeDefects(...lists: DefectChip[][]): DefectChip[] {
  const m = new Map<string, DefectChip>(); for (const d of lists.flat()) { const o = m.get(d.label); if (!o || (d.n ?? 0) > (o.n ?? 0)) m.set(d.label, d); } return [...m.values()];
}

/** this machine's usual range per value: high / low when a value is outside it by at least one step */
export function bandOf(hist: Reading[]) {
  const memo = new Map<string, ReturnType<typeof usualBand>>();
  return (k: string, v: number | null, step = 1): Pick<Delta, 'out' | 'band'> => {
    if (!memo.has(k)) memo.set(k, usualBand(values(hist, k))); const b = memo.get(k);
    if (!b || v === null) return { out: null };
    return { out: v - b.hi >= step ? 'high' : b.lo - v >= step ? 'low' : null, band: `${fmtN(b.lo)}–${fmtN(b.hi)}` };
  };
}

export type FeedFilter = 'all' | 'readings' | 'alerts' | 'changes';
export const FILTERS: { k: FeedFilter; label: string }[] = [{ k: 'all', label: 'All' }, { k: 'readings', label: 'Readings' }, { k: 'alerts', label: 'Alerts & defects' }, { k: 'changes', label: 'Changes' }];
export const hasDefect = (e: FeedEntry) => e.type === 'defect' || !!e.defects?.length;
/** something went wrong, defects aside */
export const isFault = (e: FeedEntry) => !!e.alert || e.type === 'stop' || !!e.events?.length || (e.type === 'leak' && !!e.badges?.some((b) => b.tone === 'red'));
export const isAlert = (e: FeedEntry) => isFault(e) || hasDefect(e);
/** somebody (or the log) moved a setting, the recipe or a value, or corrected a record */
export const isChange = (e: FeedEntry) => e.changes.length > 0 || e.type === 'recipe' || e.type === 'edit' || !!e.moves?.length;
const TEST: Record<FeedFilter, (e: FeedEntry) => boolean> = { all: () => true, readings: (e) => e.type === 'reading', alerts: isAlert, changes: isChange };
/** the cards a filter shows, keeping their order */
export const filtered = <P>(list: FeedEntry<P>[], f: FeedFilter): FeedEntry<P>[] => (f === 'all' ? list : list.filter(TEST[f]));
/** the launcher's three counts: cards with a change, cards with a fault, cards with a defect */
export const feedCounts = (list: FeedEntry[]) => ({ edits: list.filter(isChange).length, alerts: list.filter(isFault).length, defects: list.filter(hasDefect).length });

/** a number typed or read, or null */
export const val = (r: Reading, k: string) => num(r[k]);

/** who may read every run of a machine: the CVD floor, Admin and Owner (27-12-2026); reading only, the server lets them read the runs already */
export const mayRunFeed = (role: string | null | undefined, owner: boolean): boolean => owner || role === 'operator' || role === 'supervisor' || role === 'admin';
