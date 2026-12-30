// Run Feed (owner 24-12-2026): the run told shift by shift. Pure helpers, drawn by components/floor/RunFeed.tsx.
//  - signal only (owner 29-12-2026): a steady reading ("Okay", plan "continue", no change or a small trim, nothing newly outside the usual) is folded into
//    its shift's digest (lib/runSignal.ts); every other entry is a card. Filters: Key events · Alerts only · Notes & photos
//  - arc: the run's milestones in order, neighbours of the same kind in the same shift counted on one dot
import { isFineWords } from './obsChips';
import { EVENTS, fmtN, ISSUES, num, type Reading, remarkEvents, remarkIssues, usualBand, values } from './runInsight';

export type Tone = 'red' | 'amber' | 'sky' | 'quote';
export type EType = 'reading' | 'defect' | 'start' | 'shutdown' | 'recipe' | 'leak' | 'heat' | 'stage' | 'stop' | 'resume' | 'result' | 'clean' | 'edit' | 'milestone' | 'episode' | 'digest';
export type Delta = { k: string; from: number; to: number; /** the new value against this machine's usual range */ out?: 'high' | 'low' | null; band?: string };
export type DefectChip = { label: string; n: number | null; pieces?: number[]; serious: boolean };
export type FeedEntry<P = unknown> = { id: string; at: string; type: EType; tag?: string; by: string | null; lines: { t: string; tone?: Tone }[];
  changes: Delta[]; photos: P[]; /** nothing to look at: not in Highlights */ quiet: boolean;
  badges?: { t: string; tone: 'green' | 'red' | 'violet' | 'amber' }[]; photoLabel?: string;
  /** a fault, a trip or an alarm */ alert?: boolean; /** a shift digest: the steady readings folded into it */ folded?: FeedEntry<P>[];
  /** what the machine's own log says about this moment: "Plasma off" at … */ plc?: { t: string; at: string }[];
  /** the log's own start and end of what the card tells (a digest: its shift) */ span?: { from: string; to: string }; /** the log's own before → after of what moved (temp, fp, pres) */ moves?: { k: string; from: number; to: number }[]; /** the recipe LabVIEW named then */ recipes?: string[];
  /** a shift digest: the observations, plans and defect reports people wrote in that shift */ notes?: FeedEntry<P>[];
  defects?: DefectChip[]; /** machine events written (plasma, arcing …) */ events?: string[];
  /** go: "continue running", the usual answer; else something somebody must do */ plan?: { t: string; go: boolean } | null;
  /** values that just left the usual range */ crossed?: Delta[]; vals?: { temp: number | null; power: number | null }; /** everything typed in the reading, in the order of the form */ params?: { k: string; v: number }[] };

/** a change that counts on the story bar and in Highlights (owner 25-12-2026): more than 10 % of the old value, or turned on / off (from or to 0) */
export const BIG_CHANGE = 0.1;
export const bigChange = (d: Pick<Delta, 'from' | 'to'>) => (d.from === 0) !== (d.to === 0) || Math.abs(d.to - d.from) > Math.abs(d.from) * BIG_CHANGE + 1e-9;
/** a reading with small trims and nothing else to look at: in All, not in Highlights */
export const minorTrim = (e: FeedEntry) => e.type === 'reading' && e.changes.length > 0 && !e.changes.some(bigChange) && !e.lines.length && !e.crossed?.length && !e.defects?.length && !e.events?.length && (!e.plan || e.plan.go);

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
  const made = (p: string) => OKAY.test(p) || ISSUES.some((i) => new RegExp(`^\\d+ pcs? ${i.word}$`, 'i').test(p)) || EVENTS.some((e) => e.label.toLowerCase() === p.toLowerCase());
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

export type FeedFilter = 'key' | 'alerts' | 'notes';
export const FILTERS: { k: FeedFilter; label: string }[] = [{ k: 'key', label: 'Key events' }, { k: 'alerts', label: 'Alerts only' }, { k: 'notes', label: 'Notes & photos' }];
export const isAlert = (e: FeedEntry) => !!e.alert || e.type === 'stop' || e.type === 'defect' || !!e.defects?.length || !!e.events?.length || (e.type === 'leak' && !!e.badges?.some((b) => b.tone === 'red'));
const written = (e: FeedEntry) => e.photos.length > 0 || e.lines.some((l) => l.tone === 'quote');
/** the cards a filter shows, keeping their order; in Notes & photos a digest gives back the readings that carry one */
export function filtered<P>(list: FeedEntry<P>[], f: FeedFilter): FeedEntry<P>[] {
  if (f === 'key') return list;
  if (f === 'alerts') return list.filter(isAlert);
  return list.flatMap((e) => (e.type === 'digest' ? [...(e.folded ?? [])].sort((a, b) => b.at.localeCompare(a.at)).filter(written) : written(e) ? [e] : []));
}

/** low–high of the values given, or the one value ("905–912", "3200") */
export function span(xs: (number | null | undefined)[]): string | null {
  const v = xs.filter((x): x is number => typeof x === 'number'); if (!v.length) return null;
  const lo = Math.min(...v), hi = Math.max(...v); return fmtN(lo) === fmtN(hi) ? fmtN(lo) : `${fmtN(lo)}–${fmtN(hi)}`;
}

/** what happened in one shift, for the pills in its header */
export function shiftSummary(e: FeedEntry[]) {
  const rd = e.filter((x) => x.type === 'reading'); const df = e.flatMap((x) => x.defects ?? []);
  const seen = mergeDefects(df);
  return { readings: rd.length, temp: span(rd.map((x) => x.vals?.temp)), changes: e.reduce((n, x) => n + x.changes.length + (x.type === 'recipe' ? 1 : 0), 0),
    defects: seen.sort((a, b) => Number(b.serious) - Number(a.serious)), photos: e.reduce((n, x) => n + x.photos.length, 0), stops: e.filter((x) => x.type === 'stop').length,
    people: [...new Set(e.map((x) => x.by).filter((x): x is string => !!x))] };
}

export type ArcKind = 'start' | 'defect' | 'change' | 'recipe' | 'plan' | 'stop' | 'resume' | 'leak' | 'escalation' | 'heat' | 'shutdown' | 'result';
export type Milestone = { id: string; at: string; kind: ArcKind; n: number; bad: boolean; /** share of the run's length since the milestone before, 0–1 */ gap: number };
const kindOf = (e: FeedEntry): ArcKind | null =>
  e.type === 'start' || e.type === 'recipe' || e.type === 'stop' || e.type === 'resume' || e.type === 'heat' || e.type === 'shutdown' || e.type === 'result' ? e.type
    : e.type === 'leak' ? (e.badges?.some((b) => b.tone === 'red') ? 'leak' : null) : e.type === 'stage' ? (e.tag === 'Escalation' ? 'escalation' : null)
      : e.defects?.length || e.events?.length ? 'defect' : e.changes.some(bigChange) ? 'change' : e.plan && !e.plan.go ? 'plan' : null;
/** the milestones of the run, oldest first */
export function storyArc(entries: FeedEntry[]): Milestone[] {
  const out: (Milestone & { s: string })[] = [];
  for (const e of [...entries].sort((a, b) => a.at.localeCompare(b.at))) {
    const kind = kindOf(e); if (!kind) continue; const s = shiftOf(e.at).key; const g = out.at(-1);
    const bad = kind === 'stop' || kind === 'leak' || !!e.defects?.some((d) => d.serious);
    if (g && g.kind === kind && g.s === s && (kind === 'defect' || kind === 'change' || kind === 'plan')) { g.n++; g.bad ||= bad; g.id = e.id; g.at = e.at; } else out.push({ id: e.id, at: e.at, kind, n: 1, bad, gap: 0, s });
  }
  const t = out.map((m) => Date.parse(m.at)); const all = Math.max(1, (t.at(-1) ?? 0) - (t[0] ?? 0));
  return out.map((m, i) => ({ id: m.id, at: m.at, kind: m.kind, n: m.n, bad: m.bad, gap: i ? (t[i] - t[i - 1]) / all : 0 }));
}
/** under which dots the date is written (owner 26-12-2026): the first of each factory day, and the last one, so the bar scrolled to its end always shows a date */
export function dateShown(arc: { at: string }[]): boolean[] {
  const day = (iso: string) => Math.floor((Date.parse(iso) + IST_MS) / 86_400_000);
  return arc.map((m, i) => !i || i === arc.length - 1 || day(m.at) !== day(arc[i - 1].at));
}
/** a number typed or read, or null */
export const val = (r: Reading, k: string) => num(r[k]);

/** who may read every run of a machine: the CVD floor, Admin and Owner (27-12-2026); reading only, the server lets them read the runs already */
export const mayRunFeed = (role: string | null | undefined, owner: boolean): boolean => owner || role === 'operator' || role === 'supervisor' || role === 'admin';
