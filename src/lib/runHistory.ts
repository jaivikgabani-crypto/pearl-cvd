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
  h: [number, number] | null; w: [number, number] | null };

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
  const hs = cs.flatMap((c) => [n(c.h_in), n(c.h_out)]).filter((x): x is number => x != null && x > 0); const ws = cs.flatMap((c) => [n(c.w_in), n(c.w_out)]).filter((x): x is number => x != null && x > 0);
  return { rows, last: cs.length ? Math.max(...cs.map((c) => c.no)) : 0, count: seen.size, hours: Math.round(sum * 10) / 10, unknownHours: cs.filter((c) => !n(c.hours)).length, missing, eras,
    h: hs.length > 1 ? [hs[0], hs[hs.length - 1]] : null, w: ws.length > 1 ? [ws[0], ws[ws.length - 1]] : null };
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
