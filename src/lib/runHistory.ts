// The whole life of a run in one list (owner 24-12-2026, 0170): cycles from Kodllin, cycles typed in from the paper sheet, and the cycles of this app,
// with the true cycle numbers, hours added up, and height and weight step by step. Pure rules, tests in tests/runHistory.test.ts.
export type Era = 'kodllin' | 'sheet' | 'live';
export type StoryCycle = { id: string; batch_id: string; batch_no: string | null; no: number; era: Era; machine: string | null; run: string | null; start: string | null; end: string | null; running: boolean; final: boolean; hours: number | null;
  pcs: number | null; h_in: number | null; h_out: number | null; w_in: number | null; w_out: number | null; chocolate: string | null; mkb?: number | null; out: string | null; note?: string | null; /** who typed it in from the sheet */ by?: string | null;
  /** 0174: old stock whose cycle number nobody checked */ unsure?: boolean; /** the sheet showed only the date */ start_day?: boolean; end_day?: boolean;
  /** a piece's own page: its place on the holder; avg = the batch's average, this piece was not measured */ cell?: number; avg?: boolean };
export type HBatch = { batch_id: string; batch_no: string | null; machine: string | null; run: string | null; kodllin: boolean; code: string | null; pieces: number | null; status: string };
export type HLink = HBatch & { id: string; of: string; note: string | null; at: string; by?: string | null };
export type Story = { batch?: HBatch; links: HLink[]; next: HBatch[]; cycles: StoryCycle[] };
export type Candidate = HBatch & { score: number; same_run: boolean; same_machine: boolean; fits: boolean; lo: number; hi: number; n: number; start: string | null; end: string | null; hours: number | null; h_out: number | null; w_out: number | null; used_by: string | null; /** 0174: on how many places the same piece stood there, and how many are that or were cut from one there */ same?: number; line?: number };

export const ERA: Record<Era, { label: string; tone: 'violet' | 'amber' | 'blue'; bar: string }> = {
  kodllin: { label: 'Kodllin', tone: 'violet', bar: 'bg-violet-500' }, sheet: { label: 'Paper sheet', tone: 'amber', bar: 'bg-amber-500' }, live: { label: 'This app', tone: 'blue', bar: 'bg-sky-500' } };

const n = (v: number | null | undefined) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
export type CycleRow = { kind: 'cycle'; c: StoryCycle; /** hours of the whole run up to and with this cycle */ sum: number | null; grown: number | null; rate: number | null; gain: number | null; /** the same cycle number stands in two batches */ twin: boolean };
export type GapRow = { kind: 'gap'; from: number; to: number };
export type Life = { rows: (CycleRow | GapRow)[]; last: number; count: number; hours: number; unknownHours: number; missing: number[]; eras: { era: Era; hours: number; nos: number[] }[];
  h: [number, number] | null; w: [number, number] | null; /** mm grown: each cycle's own growth added up (facing and polish between two cycles take height off, so last − first is too little) */ grown: { mm: number; known: number; of: number } | null };

export function life(cycles: StoryCycle[] | null | undefined): Life {
  const cs = [...(cycles ?? [])].sort((a, b) => a.no - b.no || String(a.start ?? '').localeCompare(String(b.start ?? '')));
  const rows: Life['rows'] = []; const missing: number[] = []; const perNo = new Map<number, number>(); const eras: Life['eras'] = [];
  let sum = 0; let prevNo = Math.min(0, cs[0]?.no ?? 0); let prevW: number | null = null;
  const seen = new Set(cs.map((c) => c.no)); const twins = new Set(cs.map((c) => c.no).filter((x, i, a) => a.indexOf(x) !== i));
  for (const c of cs) {
    if (c.no > prevNo + 1) { rows.push({ kind: 'gap', from: prevNo + 1, to: c.no - 1 }); for (let k = prevNo + 1; k < c.no; k++) missing.push(k); }
    const h = n(c.hours) ?? 0; const had = perNo.get(c.no) ?? 0;   // two batches with the same cycle number ran side by side: the longer one counts once
    if (h > had) { sum += h - had; perNo.set(c.no, h); }
    const hin = n(c.h_in), hout = n(c.h_out); const grown = hin != null && hout != null && hout > 0 ? Math.round((hout - hin) * 100) / 100 : null;
    const wout = n(c.w_out), win = n(c.w_in) ?? prevW;
    rows.push({ kind: 'cycle', c, sum: sum > 0 ? Math.round(sum * 10) / 10 : null, grown, rate: grown != null && h > 0 && !c.running ? Math.round(grown * 100000 / h) / 100 : null,
      gain: wout != null && win != null && wout > win ? Math.round((wout - win) * 100) / 100 : null, twin: twins.has(c.no) });
    const e = eras[eras.length - 1]; if (e?.era === c.era) { e.hours += h; if (!e.nos.includes(c.no)) e.nos.push(c.no); } else eras.push({ era: c.era, hours: h, nos: [c.no] });
    prevNo = Math.max(prevNo, c.no); if (wout != null) prevW = wout;
  }
  const g = new Map<number, number>(); for (const r of rows) if (r.kind === 'cycle' && r.grown != null && !r.c.running) g.set(r.c.no, Math.max(g.get(r.c.no) ?? -Infinity, r.grown));
  const of = new Set(cs.filter((c) => !c.running).map((c) => c.no)).size + missing.length;
  const hs = cs.flatMap((c) => [n(c.h_in), n(c.h_out)]).filter((x): x is number => x != null && x > 0); const ws = cs.flatMap((c) => [n(c.w_in), n(c.w_out)]).filter((x): x is number => x != null && x > 0);
  return { rows, last: cs.length ? Math.max(...cs.map((c) => c.no)) : 0, count: seen.size, hours: Math.round(sum * 10) / 10, unknownHours: cs.filter((c) => !n(c.hours)).length, missing, eras,
    h: hs.length > 1 ? [hs[0], hs[hs.length - 1]] : null, w: ws.length > 1 ? [ws[0], ws[ws.length - 1]] : null,
    grown: g.size ? { mm: Math.round([...g.values()].reduce((a, x) => a + x, 0) * 100) / 100, known: g.size, of } : null };
}
/** 1, 2, 3, 5 → "1–3, 5" */
export function ranges(nos: number[]): string {
  const a = [...new Set(nos)].sort((x, y) => x - y); const out: string[] = [];
  for (let i = 0; i < a.length; i++) { let j = i; while (a[j + 1] === a[j] + 1) j++; out.push(j > i ? `${a[i]}–${a[j]}` : `${a[i]}`); i = j; }
  return out.join(', ');
}
export const cyclesText = (nos: number[]) => `cycle${new Set(nos).size === 1 ? '' : 's'} ${ranges(nos)}`;
export const hoursText = (h: number | null | undefined) => (h == null || !Number(h) ? '—' : `${Math.round(Number(h)).toLocaleString('en-IN')} h`);
/** why a batch is offered as the earlier history */
export function why(c: Candidate, pieces?: number | null): { t: string; strong: boolean } {
  const bits = [c.line ? piecesText({ same: c.same ?? 0, line: c.line }, pieces ?? 0) : null, c.same_run && c.same_machine ? 'same machine and run' : c.same_run ? 'same run name, other machine' : c.same_machine ? 'same machine' : null, !c.line && pieces && c.pieces === pieces ? `also ${pieces} pieces` : null, c.fits ? null : 'cycle numbers overlap'].filter(Boolean);
  return { t: bits.join(' · '), strong: c.fits && (pieces && c.line ? (c.same ?? 0) >= pieces * 0.5 : c.same_run && c.same_machine) };
}
/** "28 of 28 the same pieces", "24 of 24 cut from its pieces"; '' = nothing in common */
export function piecesText(c: { same: number; line: number }, of: number): string {
  const n = of ? ` of ${of}` : ''; if (!c.line) return ''; if (c.same >= c.line) return `${c.same}${n} the same pieces`;
  return c.same ? `${c.line}${n} the same or cut from them (${c.same} the same)` : `${c.line}${n} cut from its pieces`;
}

// ───── which older batches hold the missing cycles, and a look before linking (0174) ─────
type Same = { same: number; line: number; /** the places on this batch's holder whose piece came from there */ cells: number[]; by_name: boolean };
export type Cand = HBatch & Same & { nos: number[]; start: string | null; end: string | null };
export type MatchCand = HBatch & Same & { note: string | null; used_by: string | null; cycles: StoryCycle[] };
export type Match = { batch: HBatch & { note: string | null; cells: number }; cycles: StoryCycle[]; linked: string[]; /** places whose piece is known from any older batch; 0 = registered again in this app, nothing to compare */ seen: number; cands: MatchCand[] };
export type Need = { have: number[]; missing: number[]; pieces: number | null; seen: number };
export const asCand = (c: MatchCand): Cand => ({ ...c, nos: [...new Set(c.cycles.map((x) => x.no))], start: c.cycles[0]?.start ?? null, end: c.cycles.at(-1)?.end ?? c.cycles.at(-1)?.start ?? null });
const apart = (a: number[], b: number[]) => a.length > 0 && b.length > 0 && !a.some((x) => b.includes(x));   // two batches that were mixed: other places on the holder
/** The set of older batches that fills the missing numbers, newest first. Pieces decide; a machine and run name alone only when the pieces cannot be compared (names repeat: SEP01-26
 *  stands on two batches). Never two batches with the same cycle number, unless their pieces are on different places of the holder. */
export function pickSet(need: Need, cands: Cand[]): Cand[] {
  const of = need.pieces ?? 0; const out: Cand[] = []; const have = new Set(need.have);
  const t = (x: string | null) => (x ? +new Date(x) : NaN);
  for (;;) {
    const lowest = have.size ? Math.min(...[...have].filter((x) => x > 0), Infinity) : Infinity;
    const score = (c: Cand): number => {
      if (out.includes(c) || !c.nos.some((x) => need.missing.includes(x))) return 0;
      const both = c.nos.filter((x) => have.has(x));   // a number that is there already: only right for a batch that was mixed from two
      if (both.some((x) => need.have.includes(x) || !out.filter((p) => p.nos.includes(x)).every((p) => apart(p.cells ?? [], c.cells ?? [])))) return 0;
      if (out.some((p) => (Math.max(...c.nos) < Math.min(...p.nos) && t(c.start) > t(p.start)) || (Math.min(...c.nos) > Math.max(...p.nos) && t(c.start) < t(p.start)))) return 0;
      const next = Math.max(...c.nos) === lowest - 1; const same = of ? c.same / of : 0, line = of ? c.line / of : 0;
      const sure = same >= 0.3 || (line >= 0.8 && (next || c.by_name)) || (!need.seen && c.by_name && (!of || !c.pieces || Math.abs(c.pieces - of) <= Math.max(2, of * 0.3)));
      return sure ? 1 + same * 100 + line * 20 + (c.by_name ? 15 : 0) + (next ? 10 : 0) + (of && c.pieces === of ? 5 : 0) : 0;
    };
    const best = cands.map((c) => ({ c, s: score(c) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || t(b.c.end) - t(a.c.end))[0];
    if (!best) break; out.push(best.c); for (const x of best.c.nos) have.add(x);
  }
  return out.sort((a, b) => Math.min(...a.nos) - Math.min(...b.nos));
}
/** ok = fits · look = a person has to look · bad = most likely the wrong batch · info */
export type Check = { k: string; tone: 'ok' | 'look' | 'bad' | 'info'; t: string };
export type ViewRow = { no: number; c: StoryCycle | null; /** the ticked batch it comes from; null = this batch */ from: MatchCand | null; /** mm between the end before and this start */ step: number | null; twin: boolean };
export type Preview = { rows: ViewRow[]; fills: number[]; left: number[]; checks: Check[]; level: 'ok' | 'look' | 'bad' };
const round2 = (v: number) => Math.round(v * 100) / 100; const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(2)}`;
/** after facing and polish a run starts lower than it ended (228 steps on the floor: usually 0.17 mm, almost never over 1.2); it cannot start higher */
export const STEP_UP = 0.15, STEP_DOWN = 1.2;
export function preview(m: Match, picked: MatchCand[], name: (b: { batch_no: string | null; machine: string | null; run: string | null }) => string): Preview {
  const own = m.cycles; const of = m.batch.cells || m.batch.pieces || 0; const checks: Check[] = [];
  const all = [...own.map((c) => ({ c, from: null as MatchCand | null })), ...picked.flatMap((p) => p.cycles.map((c) => ({ c, from: p })))].sort((a, b) => a.c.no - b.c.no || String(a.c.start ?? '').localeCompare(String(b.c.start ?? '')));
  const nos = [...new Set(all.map((x) => x.c.no))]; const top = nos.length ? Math.max(...nos) : 0; const had = life(own).missing; const left = had.filter((x) => !nos.includes(x)); const fills = had.filter((x) => nos.includes(x));
  const twin = (no: number) => all.filter((x) => x.c.no === no).length > 1; const rows: ViewRow[] = [];
  for (let no = Math.min(1, ...nos); no <= top; no++) {
    const here = all.filter((x) => x.c.no === no); if (!here.length) { if (no > 0) rows.push({ no, c: null, from: null, step: null, twin: false }); continue; }
    for (const x of here) { const before = all.filter((y) => y.c.no === no - 1); const b = before.length === 1 && here.length === 1 ? before[0] : null;
      rows.push({ no, c: x.c, from: x.from, twin: here.length > 1, step: b?.c.h_out && x.c.h_in ? round2(Number(x.c.h_in) - Number(b.c.h_out)) : null }); }
  }
  // 1 · the pieces
  const cells = new Set(picked.flatMap((p) => p.cells ?? [])); const none = picked.filter((p) => !p.line);
  if (picked.length) {
    if (!m.seen && !cells.size) checks.push({ k: 'pieces', tone: 'look', t: 'The pieces cannot be compared: they were registered again in this app. Compare the run name, dates and heights.' });
    else if (none.length) for (const p of none) checks.push({ k: 'pieces', tone: 'bad', t: `None of the ${of || ''} pieces was in ${name(p)}. They are known from another batch.`.replace('  ', ' ') });
    else checks.push({ k: 'pieces', tone: cells.size >= of * 0.9 ? 'ok' : 'look', t: cells.size >= of ? `All ${of} pieces are found there${picked.every((p) => p.same === p.line) ? '' : ', the same ones or what they were cut from'}.` : `${cells.size} of ${of} pieces are found there.` });
  }
  // 2 · a number that stands in two batches
  for (const no of nos.filter(twin)) { const xs = all.filter((x) => x.c.no === no); const mixed = xs.every((x) => x.from) && xs.every((x, i) => xs.slice(i + 1).every((y) => apart(x.from!.cells ?? [], y.from!.cells ?? [])));
    checks.push(mixed ? { k: `no${no}`, tone: 'info', t: `Cycle ${no} ran in ${xs.map((x) => name(x.from!)).join(' and ')}: their pieces were put together later.` } : { k: `no${no}`, tone: 'bad', t: `Cycle ${no} stands in ${xs.map((x) => (x.from ? name(x.from) : 'this batch')).join(' and in ')}.` }); }
  // 3 · the dates run like the numbers
  const seq = all.filter((x) => x.c.start); let wrong = 0;
  for (let i = 1; i < seq.length; i++) { const a = seq[i - 1], b = seq[i]; if (a.c.no === b.c.no || a.from === b.from) continue; const end = +new Date(a.c.end ?? a.c.start!), st = +new Date(b.c.start!);
    if (st < +new Date(a.c.start!)) { wrong++; checks.push({ k: `d${b.c.no}`, tone: 'bad', t: `Cycle ${b.c.no} began before cycle ${a.c.no}.` }); } else if (st < end - 3_600_000) { wrong++; checks.push({ k: `d${b.c.no}`, tone: 'look', t: `Cycle ${b.c.no} began before cycle ${a.c.no} ended.` }); } }
  if (picked.length && !wrong) checks.push({ k: 'dates', tone: 'ok', t: 'The dates follow the cycle numbers.' });
  // 4 · height where one batch goes over into the next
  for (const r of rows) { if (r.step == null || !r.c) continue; const b = rows.find((x) => x.no === r.no - 1)!; if (b.from === r.from) continue; const t = `Cycle ${b.no} ended at ${Number(b.c!.h_out).toFixed(2)} mm, cycle ${r.no} began at ${Number(r.c.h_in).toFixed(2)} mm (${signed(r.step)})`;
    checks.push(r.step > STEP_UP ? { k: `h${r.no}`, tone: 'look', t: `${t}. It cannot start higher: check.` } : r.step < -STEP_DOWN ? { k: `h${r.no}`, tone: 'look', t: `${t}. That is a lot for facing and polish: check.` } : { k: `h${r.no}`, tone: 'ok', t: `${t}${r.step < 0 ? ', as usual after facing and polish' : ''}.` }); }
  // 5 · weight, only when it is the same number of pieces
  for (const r of rows) { const b = rows.find((x) => x.no === r.no - 1); if (!r.c || !b?.c || b.from === r.from || r.twin || b.twin) continue; const w0 = n(b.c.w_out), w1 = n(r.c.w_in); if (w0 && w1 && b.c.pcs === r.c.pcs && w1 > w0 * 1.03) checks.push({ k: `w${r.no}`, tone: 'look', t: `Cycle ${r.no} began ${(w1 - w0).toFixed(1)} ct heavier than cycle ${b.no} ended: check.` }); }
  for (const p of picked) if (p.used_by) checks.push({ k: `u${p.batch_id}`, tone: 'look', t: `${name(p)} is already the history of another batch.` });
  if (picked.length && !fills.length) checks.push({ k: 'fills', tone: 'bad', t: 'None of the missing cycles is in there.' });
  if (left.length) checks.push({ k: 'left', tone: 'info', t: `Still missing after this: ${cyclesText(left)}. Add ${left.length === 1 ? 'it' : 'them'} from the paper sheet.` });
  return { rows, fills, left, checks, level: checks.some((c) => c.tone === 'bad') ? 'bad' : checks.some((c) => c.tone === 'look') ? 'look' : 'ok' };
}

// ───── cycles typed in from the paper sheet (0171) ─────
export type SheetRow = { no: number; machine: string; run: string; /** IST: "2026-11-10T08:30", or only the day "2026-11-10" when the sheet shows no time */ start: string; end: string; hours: string; /** the hours were typed, not worked out from start and end */ own?: boolean; pieces: string; hIn: string; hOut: string; wIn: string; wOut: string; note: string; touched?: boolean };
const str = (v: number | null | undefined) => (v == null ? '' : String(Number(v)));
export const emptySheet = (no: number, o: Partial<SheetRow> = {}): SheetRow => ({ no, machine: '', run: '', start: '', end: '', hours: '', pieces: '', hIn: '', hOut: '', wIn: '', wOut: '', note: '', ...o });
export const sheetRow = (c: StoryCycle, box: (iso: string) => string): SheetRow => ({ no: c.no, machine: c.machine ?? '', run: c.run ?? '', start: c.start ? box(c.start).slice(0, c.start_day ? 10 : 16) : '', end: c.end ? box(c.end).slice(0, c.end_day ? 10 : 16) : '', hours: str(c.hours), own: c.hours != null, pieces: str(c.pcs), hIn: str(c.h_in), hOut: str(c.h_out), wIn: str(c.w_in), wOut: str(c.w_out), note: c.note ?? '' });
/** start or end changed: the run hours follow, until somebody types them */
export function nextSheet(r: SheetRow, o: Partial<SheetRow>): Partial<SheetRow> {
  const s = o.start ?? r.start, e = o.end ?? r.end; if (r.own) return o; if (s.length < 16 || e.length < 16) return r.hours ? { ...o, hours: '' } : o;   // without both times nobody knows the hours
  const h = (Date.parse(`${e}:00Z`) - Date.parse(`${s}:00Z`)) / 3_600_000; return { ...o, hours: h > 0 ? String(Math.round(h * 100) / 100) : '' };
}
const dmy = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: '2-digit' });
type Around = { no: number; start: string | null; end: string | null };
/** start and end as moments. A day without a time counts as noon, moved inside that day when the cycle before ended or the next one began on it; the day itself never changes */
export function sheetTimes(r: Pick<SheetRow, 'no' | 'start' | 'end'>, others: Around[], iso: (v: string) => string | null, now = Date.now()): { s: string | null; e: string | null } {
  const t = (x: string | null | undefined) => (x ? +new Date(x) : NaN); const lows = others.filter((o) => o.no < r.no).map((o) => t(o.end ?? o.start)).filter(Number.isFinite), highs = others.filter((o) => o.no > r.no).map((o) => t(o.start)).filter(Number.isFinite);
  const at = (v: string, lo: number, hi: number) => { if (!v) return null; if (v.length >= 16) return iso(v); const d0 = t(iso(`${v}T00:00`)); if (!Number.isFinite(d0)) return null; const d1 = d0 + 86_340_000; const top = Math.min(hi, now, d1); let x = d0 + 43_200_000;
    if (x <= lo && lo < d1) x = lo + 60_000; if (x > top && top > d0) x = Math.max(d0, top - 60_000); return new Date(x).toISOString(); };
  const hi = highs.length ? Math.min(...highs) : Infinity; const eDay = r.end.length === 10 && r.end === r.start.slice(0, 10);   // began and ended on one day: leave room for the end
  const s = at(r.start, lows.length ? Math.max(...lows) : -Infinity, eDay ? hi - 120_000 : hi); return { s, e: at(r.end, s ? t(s) : -Infinity, hi) };
}
/** the cycles beside this number, with what they say: shown next to the empty boxes */
export function beside(no: number, all: StoryCycle[]): { before: StoryCycle | null; after: StoryCycle | null } {
  const a = [...all].sort((x, y) => x.no - y.no); return { before: a.filter((c) => c.no < no).at(-1) ?? null, after: a.find((c) => c.no > no) ?? null };
}
/** what is wrong with a typed cycle, in plain words; the server checks the same */
export function sheetProblem(r: SheetRow, others: Around[], iso: (v: string) => string | null, now = Date.now()): string | null {
  const { s, e } = sheetTimes(r, others, iso, now); if (!s) return `Cycle ${r.no}: enter the start date.`;
  if (+new Date(s) > now || (e && +new Date(e) > now)) return `Cycle ${r.no} is in the future: check the dates.`;
  if (e && e <= s) return `Cycle ${r.no} ends before it starts.`;
  if (r.hours && !(Number(r.hours) > 0)) return `Cycle ${r.no}: check the run hours.`;
  if (e && Number(r.hours) > (+new Date(e) - +new Date(s)) / 3_600_000 + 1) return `Cycle ${r.no}: ${r.hours} h do not fit between its start and end.`;
  for (const [k, v] of [['height', r.hIn], ['height', r.hOut], ['weight', r.wIn], ['weight', r.wOut], ['pieces', r.pieces]] as const) if (v && !(Number(v) > 0)) return `Cycle ${r.no}: check the ${k}.`;
  const t = (x: string) => +new Date(x); const clash = others.filter((o) => o.start && (o.no > r.no ? t(o.start) < t(e ?? s) : o.no < r.no && t(o.end ?? o.start) > t(s))).sort((a, b) => Math.abs(a.no - r.no) - Math.abs(b.no - r.no))[0];
  return clash ? `Cycle ${r.no} does not fit: cycle ${clash.no} ran from ${dmy(clash.start!)}${clash.end ? ` to ${dmy(clash.end)}` : ''}.` : null;
}
const num = (v: string) => (v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
export const sheetPayload = (r: SheetRow, iso: (v: string) => string | null, others: Around[] = [], now = Date.now()) => { const { s, e } = sheetTimes(r, others, iso, now); return { no: r.no, run_no: r.run.trim() || null, start_at: s, end_at: e, start_day: r.start.length === 10, end_day: r.end.length === 10, hours: num(r.hours), pieces: num(r.pieces), h_in: num(r.hIn), h_out: num(r.hOut), w_in: num(r.wIn), w_out: num(r.wOut), note: r.note.trim() || null }; };

// ───── the workbench: which batches still miss earlier cycles ─────
export type BenchRow = HBatch & { now: string | null; live: boolean; late: boolean; first: number | null; last: number | null; start: string | null; end: string | null; hours: number | null; h_out: number | null; have: number[]; missing: number[]; sheet: number[];
  links: (HBatch & { lo: number; hi: number })[]; next: HBatch[]; tab: 'todo' | 'open' | 'linked' | 'archived'; /** 0174 */ archive?: { reason: string; at: string; by: string | null }; unsure?: boolean; note?: string; twin?: { batch_id: string; batch_no: string | null; machine: string | null; run: string | null; kodllin: boolean }; seen?: number; cands?: Cand[];
  /** still growing in Kodllin, but its pieces stand in a later batch */ went?: { batch_id: string; batch_no: string | null; machine: string | null; run: string | null; same: number }[]; match: (HBatch & { lo: number; hi: number; n: number; hours: number | null; h_out: number | null; start: string | null; end: string | null })[] | null };
export const BENCH_TABS = [['todo', 'Needs backlog'], ['open', 'Open in Kodllin'], ['linked', 'Linked'], ['archived', 'Archived']] as const;
/** old stock with nothing missing on paper, but nobody checked that its cycle 1 is cycle 1 */
export const isUnsure = (r: BenchRow) => !!r.unsure && r.tab !== 'archived' && !r.missing.length && !r.links.length && !r.next.length;
export function bench(rows: BenchRow[], f: { machine?: string; from?: string; to?: string; q?: string; /** batches the server found for this search (a piece number …) */ ids?: string[] } = {}, match: (q: string, text: string) => boolean = (q, t) => t.toLowerCase().includes(q.toLowerCase())) {
  const day = (iso: string | null) => (iso ? new Date(+new Date(iso) + 19_800_000).toISOString().slice(0, 10) : ''); const began = rows.filter((r) => r.live && r.late && !r.archive);
  const shown = rows.filter((r) => (!f.machine || r.machine === f.machine || r.now === f.machine) && (!f.from || day(r.start) >= f.from) && (!f.to || (!!r.start && day(r.start) <= f.to)) && (!f.q?.trim() || !!f.ids?.some((x) => x === r.batch_id || r.links.some((l) => l.batch_id === x)) || match(f.q.trim(), [r.batch_no, r.machine, r.run, r.code, r.twin?.batch_no, r.archive?.reason, ...r.links.map((l) => l.batch_no)].filter(Boolean).join(' '))));
  return { total: began.length, done: began.filter((r) => !r.missing.length).length, missing: began.reduce((s, r) => s + r.missing.length, 0), machines: [...new Set(rows.flatMap((r) => [r.machine, r.now]).filter((x): x is string => !!x))].sort(),
    unsure: shown.filter(isUnsure), by: { todo: shown.filter((r) => r.tab === 'todo'), open: shown.filter((r) => r.tab === 'open'), linked: shown.filter((r) => r.tab === 'linked' && !isUnsure(r)), archived: shown.filter((r) => r.tab === 'archived') } };
}
