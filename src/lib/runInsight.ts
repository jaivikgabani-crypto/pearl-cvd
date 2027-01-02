// Run insight for the owner's machine page (owner 14-12-2026: "study how CVD diamond is grown, what parameters and things matter
// and what analysis the owner should see to have a complete picture of the growing in the machine and the run").
// What matters in MPCVD single-crystal growth, and how it is read here from the floor's own data:
//  - substrate (piece) temperature: the main driver of growth rate and quality; drifts up as pieces grow towards the plasma,
//    so operators lower power. Read: temp / moly temp against this machine's usual range, and how much it moved in the run.
//  - microwave power and reflected power (RP): power sets plasma size/density; high RP means a badly matched / unstable plasma.
//  - pressure (chamber, plenum): with power sets the plasma; a change moves temperature and growth.
//  - gases: H2 carrier, CH4 (growth rate vs quality), N2 (speeds growth, colours the stone), O2/Ar. CH4/H2 % is the recipe's core.
//  - piece health seen through the window: dots, inclusions, cracks, pieces moving, dull/reddish colour, overheating.
//  - outcome: growth rate (µm/h) and run length; how earlier runs on this machine ended (crack, overheat, power, chiller …).
// The bands are this machine's own history (10th–90th percentile of its earlier readings), never fixed numbers the owner did not set.

export type Reading = Record<string, unknown> & { id: string; taken_at: string; remark?: string | null; created_by?: string | null };
export const num = (v: unknown) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

/** the process parameters the owner reads, in order, with unit and how big a move counts as a real change */
export const PARAMS: { key: string; label: string; unit: string; step: number }[] = [
  { key: 'temp', label: 'Piece temp', unit: '°C', step: 5 },
  { key: 'moly_temp', label: 'Moly temp', unit: '°C', step: 5 },
  { key: 'power', label: 'Power', unit: 'W', step: 50 },
  { key: 'ref_power', label: 'Reflected power', unit: 'W', step: 5 },
  { key: 'chamber', label: 'Chamber pressure', unit: '', step: 1 },
  { key: 'plenum', label: 'Plenum', unit: '', step: 1 },
  { key: 'm_torr', label: 'Pressure', unit: 'mTorr', step: 2 },
  { key: 'h2', label: 'H2', unit: 'sccm', step: 1 },
  { key: 'ch4', label: 'CH4', unit: 'sccm', step: 0.5 },
  { key: 'n2', label: 'N2', unit: 'sccm', step: 0.1 },
  { key: 'o2', label: 'O2', unit: 'sccm', step: 0.1 },
  { key: 'ar', label: 'Ar', unit: 'sccm', step: 1 },
];

export const values = (rows: Reading[], key: string) => rows.map((r) => num(r[key])).filter((x): x is number => x !== null);

export function quantile(sorted: number[], q: number) {
  if (!sorted.length) return null;
  const i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

/** this machine's usual range for a parameter: 10th–90th percentile of its earlier readings (needs 5+) */
export function usualBand(history: number[]) {
  if (history.length < 5) return null;
  const s = [...history].sort((a, b) => a - b);
  return { lo: quantile(s, 0.1)!, hi: quantile(s, 0.9)!, mid: quantile(s, 0.5)! };
}

/** high / low when a value is outside this machine's usual band by at least one step (a smaller move is noise). Reflected power is a ceiling only:
 *  0 W and anything under the usual is a well-matched plasma, never a problem (02-01-2027) */
export function outOfBand(key: string, v: number, band: { lo: number; hi: number }, step: number): 'high' | 'low' | null {
  if (v - band.hi >= step) return key === 'ref_power' && v <= 0 ? null : 'high';
  return key !== 'ref_power' && band.lo - v >= step ? 'low' : null;
}

export type ParamRow = { key: string; label: string; unit: string; now: number | null; start: number | null; lo: number | null; hi: number | null;
  changes: number; band: ReturnType<typeof usualBand>; out: 'high' | 'low' | null; series: number[] };

/** per parameter: now, at start, low/high in the run, how many times it was changed, and whether now is outside the usual band */
export function paramRows(run: Reading[], history: Reading[]): ParamRow[] {
  return PARAMS.map((p) => {
    const series = values(run, p.key);
    let changes = 0; for (let i = 1; i < series.length; i++) if (Math.abs(series[i] - series[i - 1]) >= p.step) changes++;
    const band = usualBand(values(history, p.key));
    const now = series.at(-1) ?? null;
    const out: ParamRow['out'] = band && now !== null ? outOfBand(p.key, now, band, p.step) : null;
    return { ...p, now, start: series[0] ?? null, lo: series.length ? Math.min(...series) : null, hi: series.length ? Math.max(...series) : null, changes, band, out, series };
  }).filter((r) => r.series.length > 0);
}

/** CH4 as a % of H2: the core of the recipe (more CH4 grows faster but risks poly / dark stones) */
export const ch4Pct = (r?: Reading | null) => { const c = num(r?.ch4), h = num(r?.h2); return c !== null && h ? (c / h) * 100 : null; };
/** reflected power as a % of forward power: a well-matched plasma keeps this small */
export const rpPct = (r?: Reading | null) => { const rp = num(r?.ref_power), p = num(r?.power); return rp !== null && p ? (rp / p) * 100 : null; };

// piece health from the operator's remark ("5 pcs dots & 2 pcs crack", "pcs move", "uneven heat" …). `word` is what the reading
// form's Pieces check writes ("5 pcs dots · 1 pcs crack"), so old free-text remarks and new checks read the same way.
// serious = the owner should look now (a crack spreads, moved or overheating pieces burn); the rest are watched for growth.
// The list is the Admin's (0208, Admin → Defect types; lib/useDefectTypes.ts puts it here). These eight are built in, for a phone
// that has read nothing yet. A renamed or re-marked type is a new row of the same `family`: old reports keep their words.
export type Issue = { key: string; family: string; label: string; word: string; serious: boolean; re: RegExp; sort_order: number; active: boolean; replaced_by: string | null };
const BUILT: [key: string, label: string, word: string, serious: boolean, re: RegExp][] = [
  ['dots', 'Dots', 'dots', false, /\bdots?\b|grit/],
  ['inclusion', 'Inclusion', 'inclusion', false, /inclusion/],
  ['cloud', 'Cloud', 'cloud', false, /cloud/],
  ['crack', 'Crack', 'crack', true, /crack|break|broken/],
  ['poly', 'Poly / rim', 'poly', false, /\bpoly|\brim\b/],
  ['move', 'Pieces moved', 'moved', true, /\bmov(e|ed|ing)\b/],
  ['heat', 'Over heat', 'over heat', true, /over ?heat|uneven heat|\bhot\b/],
  ['colour', 'Dull / brown', 'dull', false, /dull|red+ish|brown|black/],
];
export const reEscape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export type DefectRow = { key: string; family: string; label: string; serious: boolean; sort_order: number; active: boolean; replaced_by: string | null };
const issueOf = (r: DefectRow): Issue => {
  const b = BUILT.find((x) => x[0] === r.family);
  // a built-in under its own name keeps its short word ("2 pcs moved"); any other name is written as it is
  const word = b && r.label === b[1] ? b[2] : r.label.toLowerCase();
  return { ...r, word, re: b ? b[4] : new RegExp(`(^|[^a-z])${reEscape(word)}($|[^a-z])`) };
};
export const DEFAULT_DEFECTS: DefectRow[] = BUILT.map(([key, label, , serious], i) => ({ key, family: key, label, serious, sort_order: (i + 1) * 10, active: true, replaced_by: null }));
/** every type, hidden and replaced ones too, in the set order. Changed in place by setDefectTypes(). */
export const ISSUES: Issue[] = DEFAULT_DEFECTS.map(issueOf);
/** an empty answer never wipes the list: types are not deleted */
export function setDefectTypes(rows: DefectRow[]): boolean {
  if (!rows.length) return false;
  const next = [...rows].sort((a, b) => a.sort_order - b.sort_order || a.label.localeCompare(b.label)).map(issueOf);
  const say = (l: Issue[]) => JSON.stringify(l.map((x) => [x.key, x.label, x.serious, x.sort_order, x.active, x.replaced_by]));
  if (say(next) === say(ISSUES)) return false;
  ISSUES.splice(0, ISSUES.length, ...next); return true;
}
/** the newest version of a type (a chip or an old remark may still name the old one) */
export const headKey = (key: string) => ISSUES.find((i) => i.key === key)?.replaced_by ?? key;
/** what the picker offers: switched on, newest version */
export const offeredIssues = () => ISSUES.filter((i) => i.active && !i.replaced_by);

// machine and plasma events the floor sees (from the closure reasons the factory already uses: ASD, anode overvoltage, chiller, CDA …)
export const EVENTS = [
  { key: 'plasma', label: 'Plasma unstable', re: /plasma (unstable|flicker|shift)|flicker/ },
  { key: 'arc', label: 'Arcing', re: /\barc(ing)?\b/ },
  { key: 'trip', label: 'Power trip / ASD', re: /\btrip|\basd\b|shut ?down|over ?voltage|over ?current|power cut/ },
  { key: 'chiller', label: 'Chiller / water', re: /chiller|water/ },
  { key: 'gas', label: 'Gas / vacuum / CDA', re: /\bgas\b|vacuum|leak|\bcda\b/ },
] as const;
/** the machine events named in a remark */
export const remarkEvents = (remark?: string | null) => (remark ? EVENTS.filter((e) => e.re.test(remark.toLowerCase())) : []);
/** the remark a Pieces check writes: "pcs ok", or "5 pcs dots · 1 pcs crack · plasma unstable", then the operator's own words */
export function checkRemark(o: { ok: boolean; issues: Partial<Record<string, number>>; events: string[]; note?: string }) {
  const parts = o.ok ? ['pcs ok'] : ISSUES.filter((i) => (o.issues[i.key] ?? 0) > 0).map((i) => `${o.issues[i.key]} pcs ${i.word}`);
  for (const e of EVENTS) if (o.events.includes(e.key)) parts.push(e.label.toLowerCase());
  if (o.note?.trim()) parts.push(o.note.trim());
  return parts.join(' · ') || null;
}
export type IssueKey = string;

/** issues named in one remark, with the piece count written before each (null = count not written) */
export function remarkIssues(remark?: string | null): { key: IssueKey; label: string; pcs: number | null }[] {
  if (!remark) return [];
  const out: { key: IssueKey; label: string; pcs: number | null }[] = [];
  const heads = ISSUES.filter((i) => !i.replaced_by);
  const add = (it: Issue, pcs: number | null, label = it.label) => { if (!out.some((o) => o.key === it.key)) out.push({ key: it.key, label, pcs }); };
  // a name may hold "/" ("Poly / rim"): taken out whole before the remark is split at the signs
  for (const whole of remark.toLowerCase().split(/[&,;+·]| and /)) {
    // what a Pieces check writes: "2 pcs <word>", of this or an older name of the type
    const said = whole.trim().match(/^(\d+) pcs? (.+)$/); const exact = said && ISSUES.find((i) => i.word === said[2]);
    if (exact) { add(heads.find((h) => h.key === headKey(exact.key)) ?? exact, Number(said![1])); continue; }
    for (const part of whole.split('/')) for (const it of heads) {
      if (!it.re.test(part)) continue;
      if (it.family === 'dots' && /original|orignal|\borg\b/.test(part) && !/new/.test(part)) { add(it, pcsIn(part), `${it.label} (from seed)`); continue; }
      add(it, pcsIn(part));
    }
  }
  return out;
}
const pcsIn = (s: string) => { const m = s.match(/(\d+)\s*(pcs|pc'?s|pc|pieces?)?/); return m ? Number(m[1]) : null; };

/** every defect of the running cycle for the board tile (22-12-2026): the latest defect report + the cycle's defect remarks (0149), so a newer
 *  clean reading never hides an older Crack. Serious = the red ones; a remark that says there is none ("no crack") does not count. */
export function cycleDefects(c: { latest_defect?: { defects: Record<string, number>; events: string[]; note: string | null } | null; defect_remarks?: { remark: string }[] } | null | undefined,
  lastRemark?: string | null): { serious: string[]; routine: string[] } {
  const s = new Set<string>(), r = new Set<string>(); const ld = c?.latest_defect;
  for (const i of ISSUES) if ((ld?.defects?.[i.key] ?? 0) > 0) (i.serious ? s : r).add(i.label);
  for (const e of EVENTS) if (ld?.events?.includes(e.key)) (e.key === 'arc' || e.key === 'trip' ? s : r).add(e.label);
  for (const raw of [ld?.note, ...(c?.defect_remarks ?? []).map((x) => x.remark), lastRemark]) {
    const t = (raw ?? '').toLowerCase().replace(/\b(no|not|without)\s+(new |more |any )?[a-z]+/g, ' ');
    for (const x of remarkIssues(t)) (ISSUES.find((i) => i.key === x.key)!.serious ? s : r).add(x.label);
    if (EVENTS.find((e) => e.key === 'arc')!.re.test(t)) s.add('Arcing');
  }
  return { serious: [...s], routine: [...r] };
}

/** the piece-health picture of a run: the latest count per issue and whether it grew since it was first written */
export function pieceHealth(run: Reading[]) {
  const seen = new Map<IssueKey, { label: string; first: number | null; last: number | null; at: string; firstAt: string; times: number }>();
  for (const r of run) for (const i of remarkIssues(r.remark)) {
    const s = seen.get(i.key);
    if (!s) seen.set(i.key, { label: i.label, first: i.pcs, last: i.pcs, at: r.taken_at, firstAt: r.taken_at, times: 1 });
    else { s.last = i.pcs ?? s.last; s.at = r.taken_at; s.times++; }
  }
  return [...seen.entries()].map(([key, s]) => ({ key, ...s, serious: ISSUES.find((i) => i.key === key)!.serious, growing: s.first !== null && s.last !== null && s.last > s.first }));
}

/** machine events written in the run (plasma, arcing, trips, chiller, gas), newest first */
export function machineEvents(run: Reading[]) {
  return run.flatMap((r) => remarkEvents(r.remark).map((e) => ({ key: e.key, label: e.label, at: r.taken_at, by: r.created_by ?? null }))).reverse();
}

/** how well the run is being logged: readings per hour, the longest gap, the parameters never written */
export function logging(run: Reading[], startIso: string | null | undefined, nowMs: number) {
  const t = run.map((r) => new Date(r.taken_at).getTime()).sort((a, b) => a - b);
  const start = startIso ? new Date(startIso).getTime() : t[0] ?? nowMs;
  const pts = [start, ...t, nowMs]; let gap = 0, gapAt: number | null = null;
  for (let i = 1; i < pts.length; i++) if (pts[i] - pts[i - 1] > gap) { gap = pts[i] - pts[i - 1]; gapAt = pts[i - 1]; }
  const hours = Math.max(0, (nowMs - start) / 3_600_000);
  // the values on the operator's reading form (owner 02-12-2026: the gas recipe is not shown to operators except H2, so CH4 is not asked)
  const missing = PARAMS.filter((p) => ['temp', 'power', 'ref_power', 'chamber', 'plenum', 'h2'].includes(p.key) && !run.some((r) => num(r[p.key]) !== null)).map((p) => p.label);
  return { count: run.length, hours, every: run.length ? hours / run.length : null, longestGapH: gap / 3_600_000, gapFrom: gapAt ? new Date(gapAt).toISOString() : null, missing };
}

// "usual growth" (owner 25-12-2026: it read 1975.8 µm/h): only finished cycles that can say something about the machine count. Under 10 h, or over 40 µm an hour,
// a height or an hour was written wrong (the factory grows 3 to 12). The middle one, never the average: one bad cycle cannot move it.
export const RATE_MIN_H = 10, RATE_MAX = 40, RATE_FEWEST = 3;
type RateRow = { avg_growth_rate?: unknown; run_hours?: unknown };
/** a cycle's growth in µm an hour, or null when it does not count */
export const goodRate = (c: RateRow) => { const r = num(c.avg_growth_rate), h = num(c.run_hours); return r !== null && r > 0.5 && r <= RATE_MAX && h !== null && h >= RATE_MIN_H ? r : null; };
/** the middle growth of the newest runs that count (newest first in); null when fewer than 3 do */
export function usualGrowth(runs: RateRow[], last = 10): { rate: number; n: number } | null {
  const v = runs.map(goodRate).filter((x): x is number => x !== null).slice(0, last);
  return v.length >= RATE_FEWEST ? { rate: quantile([...v].sort((a, b) => a - b), 0.5)!, n: v.length } : null;
}

/** where the run is heading, from this machine's own finished runs: typical length and growth rate */
export function projection(o: { hours: number | null; startIso?: string | null; pastHours: number[]; pastRates: number[]; startHeight?: number | null }) {
  const sh = [...o.pastHours].sort((a, b) => a - b), sr = [...o.pastRates].sort((a, b) => a - b);
  const typical = quantile(sh, 0.5), rate = quantile(sr, 0.5);
  const grown = o.hours !== null && rate !== null ? (o.hours * rate) / 1000 : null;             // mm so far at the usual rate
  const endAt = o.startIso && typical ? new Date(new Date(o.startIso).getTime() + typical * 3_600_000).toISOString() : null;
  const pct = o.hours !== null && typical ? Math.min(100, (o.hours / typical) * 100) : null;
  const atEnd = typical && rate !== null ? (typical * rate) / 1000 : null;
  return { typical, rate, grown, endAt, pct, heightNow: o.startHeight != null && grown !== null ? o.startHeight + grown : null,
    heightEnd: o.startHeight != null && atEnd !== null ? o.startHeight + atEnd : null };
}

export type Verdict = { level: 'good' | 'watch' | 'problem'; reasons: string[] };

/** one plain-language verdict for a running machine, with the reasons behind it (most serious first) */
export function verdict(o: { running: boolean; lastGapH: number | null; rows: ParamRow[]; health: ReturnType<typeof pieceHealth>; rp: number | null; events?: ReturnType<typeof machineEvents> }): Verdict {
  const problem: string[] = [], watch: string[] = [];
  for (const h of o.health) {
    const n = h.last !== null ? `${h.last} pcs` : 'pieces';
    if (h.serious) problem.push(`${h.label}: ${n} (last written ${fmtAgo(h.at)})`);
    else if (h.growing) watch.push(`${h.label} rising: ${h.first} → ${h.last} pcs`);
  }
  const recent = (o.events ?? []).filter((e, i, all) => Date.now() - new Date(e.at).getTime() < 24 * 3_600_000 && all.findIndex((x) => x.key === e.key) === i);
  for (const e of recent.slice(0, 2)) watch.push(`${e.label} written ${fmtAgo(e.at)}`);
  if (o.running && (o.lastGapH === null || o.lastGapH > 6)) watch.push(o.lastGapH === null ? 'No reading in this run yet' : `No reading for ${Math.round(o.lastGapH)} h`);
  if (o.rp !== null && o.rp > 2) watch.push(`Reflected power is ${o.rp.toFixed(1)}% of power`);
  for (const r of o.rows) if (r.out && r.band) (r.key === 'temp' || r.key === 'moly_temp' ? problem : watch)
    .push(`${r.label} ${r.now}${r.unit ? ` ${r.unit}` : ''} is ${r.out === 'high' ? 'above' : 'below'} this machine's usual ${fmtN(r.band.lo)}–${fmtN(r.band.hi)}`);
  if (problem.length) return { level: 'problem', reasons: [...problem, ...watch] };
  if (watch.length) return { level: 'watch', reasons: watch };
  return { level: 'good', reasons: o.running ? ['Parameters in this machine\'s usual range, no piece problems written'] : [] };
}
export const fmtN = (v: number) => (Math.abs(v) >= 100 ? Math.round(v).toString() : Number(v.toFixed(2)).toString());
const fmtAgo = (iso: string) => { const h = (Date.now() - new Date(iso).getTime()) / 3_600_000; return h < 1 ? 'just now' : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`; };

// the floor's plan, written with a reading or a defect report (owner 14-12-2026: "shut after X hours or continue running etc.")
export const PLANS = [
  { key: 'continue', label: 'Continue running' },
  { key: 'shut_after', label: 'Shut after … h' },
  { key: 'shut_now', label: 'Shut now' },
  { key: 'change_param', label: 'Change a parameter' },
  { key: 'call_supervisor', label: 'Call Shift Incharge' },
  { key: 'watch_pieces', label: 'Watch the pieces' },
  { key: 'maintenance', label: 'Maintenance check' },
] as const;
/** "Shut after 12 h (around 15 Dec, 2:00 am)" from a plan written at `atIso` */
export function planText(plan?: string | null, hours?: unknown, atIso?: string | null) {
  if (!plan) return null;
  const h = num(hours);
  if (plan === 'shut_after') {
    const by = h !== null && atIso ? new Date(new Date(atIso).getTime() + h * 3_600_000).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' }) : null;
    return `Shut after ${h ?? '?'} h${by ? ` (around ${by})` : ''}`;
  }
  return PLANS.find((p) => p.key === plan)?.label ?? plan;
}
/** a defect report read like a reading's remark, so the run page counts both the same way */
export function reportAsReading(d: { id: string; at: string; defects?: Record<string, number> | null; events?: string[] | null; note?: string | null; person_id?: string | null; plan?: string | null; plan_hours?: unknown; plans?: unknown }): Reading {
  return { id: d.id, taken_at: d.at, created_by: d.person_id ?? null, remark: checkRemark({ ok: false, issues: d.defects ?? {}, events: d.events ?? [], note: d.note ?? '' }),
    plan: d.plan ?? null, plan_hours: d.plan_hours ?? null, plans: d.plans ?? null, report: true };
}
