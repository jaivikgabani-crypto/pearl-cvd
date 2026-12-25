// The whole life of a run in one list (owner 24-12-2026, 0170): cycles from Kodllin, cycles typed in from the paper sheet, and the cycles of this app,
// with the true cycle numbers, hours added up, and height and weight step by step. Pure rules, tests in tests/runHistory.test.ts.
export type Era = 'kodllin' | 'sheet' | 'live';
export type StoryCycle = { id: string; batch_id: string; batch_no: string | null; no: number; era: Era; machine: string | null; run: string | null; start: string | null; end: string | null; running: boolean; final: boolean; hours: number | null;
  pcs: number | null; h_in: number | null; h_out: number | null; w_in: number | null; w_out: number | null; chocolate: string | null; mkb?: number | null; out: string | null; note?: string | null; /** who typed it in from the sheet */ by?: string | null;
  /** a piece's own page: its place on the holder; avg = the batch's average, this piece was not measured */ cell?: number; avg?: boolean };
export type HBatch = { batch_id: string; batch_no: string | null; machine: string | null; run: string | null; kodllin: boolean; code: string | null; pieces: number | null; status: string };
export type HLink = HBatch & { id: string; of: string; note: string | null; at: string; by?: string | null };
export type Story = { batch?: HBatch; links: HLink[]; next: HBatch[]; cycles: StoryCycle[] };
export type Candidate = HBatch & { score: number; same_run: boolean; same_machine: boolean; fits: boolean; lo: number; hi: number; n: number; start: string | null; end: string | null; hours: number | null; h_out: number | null; w_out: number | null; used_by: string | null };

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
  const bits = [c.same_run && c.same_machine ? 'same machine and run' : c.same_run ? 'same run name, other machine' : c.same_machine ? 'same machine' : null, pieces && c.pieces === pieces ? `same ${pieces} pieces` : null, c.fits ? null : 'cycle numbers overlap'].filter(Boolean);
  return { t: bits.join(' · '), strong: c.same_run && c.same_machine && c.fits };
}

// ───── cycles typed in from the paper sheet (0171) ─────
export type SheetRow = { no: number; machine: string; run: string; /** IST wall time of a datetime-local box */ start: string; end: string; hours: string; /** the hours were typed, not worked out from start and end */ own?: boolean; pieces: string; hIn: string; hOut: string; wIn: string; wOut: string; note: string; touched?: boolean };
const str = (v: number | null | undefined) => (v == null ? '' : String(Number(v)));
export const emptySheet = (no: number, o: Partial<SheetRow> = {}): SheetRow => ({ no, machine: '', run: '', start: '', end: '', hours: '', pieces: '', hIn: '', hOut: '', wIn: '', wOut: '', note: '', ...o });
export const sheetRow = (c: StoryCycle, box: (iso: string) => string): SheetRow => ({ no: c.no, machine: c.machine ?? '', run: c.run ?? '', start: c.start ? box(c.start) : '', end: c.end ? box(c.end) : '', hours: str(c.hours), own: c.hours != null, pieces: str(c.pcs), hIn: str(c.h_in), hOut: str(c.h_out), wIn: str(c.w_in), wOut: str(c.w_out), note: c.note ?? '' });
/** start or end changed: the run hours follow, until somebody types them */
export function nextSheet(r: SheetRow, o: Partial<SheetRow>): Partial<SheetRow> {
  const s = o.start ?? r.start, e = o.end ?? r.end; if (r.own || !s || !e) return o;
  const h = (Date.parse(`${e}:00Z`) - Date.parse(`${s}:00Z`)) / 3_600_000; return { ...o, hours: h > 0 ? String(Math.round(h * 100) / 100) : '' };
}
const dmy = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: '2-digit' });
/** what is wrong with a typed cycle, in plain words; the server checks the same */
export function sheetProblem(r: SheetRow, others: { no: number; start: string | null; end: string | null }[], iso: (v: string) => string | null, now = Date.now()): string | null {
  const s = iso(r.start), e = iso(r.end); if (!s) return `Cycle ${r.no}: enter the start date and time.`;
  if (+new Date(s) > now || (e && +new Date(e) > now)) return `Cycle ${r.no} is in the future: check the dates.`;
  if (e && e <= s) return `Cycle ${r.no} ends before it starts.`;
  if (r.hours && !(Number(r.hours) > 0)) return `Cycle ${r.no}: check the run hours.`;
  if (e && Number(r.hours) > (+new Date(e) - +new Date(s)) / 3_600_000 + 1) return `Cycle ${r.no}: ${r.hours} h do not fit between its start and end.`;
  for (const [k, v] of [['height', r.hIn], ['height', r.hOut], ['weight', r.wIn], ['weight', r.wOut], ['pieces', r.pieces]] as const) if (v && !(Number(v) > 0)) return `Cycle ${r.no}: check the ${k}.`;
  const t = (x: string) => +new Date(x); const clash = others.filter((o) => o.start && (o.no > r.no ? t(o.start) < t(e ?? s) : o.no < r.no && t(o.end ?? o.start) > t(s))).sort((a, b) => Math.abs(a.no - r.no) - Math.abs(b.no - r.no))[0];
  return clash ? `Cycle ${r.no} does not fit: cycle ${clash.no} ran from ${dmy(clash.start!)}${clash.end ? ` to ${dmy(clash.end)}` : ''}.` : null;
}
const num = (v: string) => (v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
export const sheetPayload = (r: SheetRow, iso: (v: string) => string | null) => ({ no: r.no, run_no: r.run.trim() || null, start_at: iso(r.start), end_at: iso(r.end), hours: num(r.hours), pieces: num(r.pieces), h_in: num(r.hIn), h_out: num(r.hOut), w_in: num(r.wIn), w_out: num(r.wOut), note: r.note.trim() || null });

// ───── the workbench: which batches still miss earlier cycles ─────
export type BenchRow = HBatch & { now: string | null; live: boolean; late: boolean; first: number | null; last: number | null; start: string | null; end: string | null; hours: number | null; h_out: number | null; have: number[]; missing: number[]; sheet: number[];
  links: (HBatch & { lo: number; hi: number })[]; next: HBatch[]; tab: 'todo' | 'linked' | 'archived'; match: (HBatch & { lo: number; hi: number; n: number; hours: number | null; h_out: number | null; start: string | null; end: string | null })[] | null };
export const BENCH_TABS = [['todo', 'Needs backlog'], ['linked', 'Linked'], ['archived', 'Archived']] as const;
export function bench(rows: BenchRow[], f: { machine?: string; from?: string; to?: string; q?: string } = {}, match: (q: string, text: string) => boolean = (q, t) => t.toLowerCase().includes(q.toLowerCase())) {
  const day = (iso: string | null) => (iso ? new Date(+new Date(iso) + 19_800_000).toISOString().slice(0, 10) : ''); const began = rows.filter((r) => r.live && r.late);
  const shown = rows.filter((r) => (!f.machine || r.machine === f.machine || r.now === f.machine) && (!f.from || day(r.start) >= f.from) && (!f.to || (!!r.start && day(r.start) <= f.to)) && (!f.q?.trim() || match(f.q.trim(), [r.batch_no, r.machine, r.run, r.code, ...r.links.map((l) => l.batch_no)].filter(Boolean).join(' '))));
  return { total: began.length, done: began.filter((r) => !r.missing.length).length, missing: began.reduce((s, r) => s + r.missing.length, 0), machines: [...new Set(rows.flatMap((r) => [r.machine, r.now]).filter((x): x is string => !!x))].sort(),
    by: { todo: shown.filter((r) => r.tab === 'todo'), linked: shown.filter((r) => r.tab === 'linked'), archived: shown.filter((r) => r.tab === 'archived') } };
}
