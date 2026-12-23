// Laser "Enter work & send" (owner 23-12-2026, 0157): what the laser fills in per piece, the checks before the PIN, and what is saved
// (kind laser.send). The server checks the same again (laser_send); here the person is told at once, in plain words.
import type { LaserInput, LaserJob } from './laser';
import type { Side } from './polish';

/** ct, height before / after the laser, and size of one piece as typed */
export interface Part { weight: string; before: string; height: string; length: string; width: string; kind?: 'seed' | 'block' }
/** whole = the same piece came back · separate = a chocolate became its pieces · seed = mother seed taken off a block · slice = block cut into parts */
export type WorkKind = 'whole' | 'separate' | 'seed' | 'slice';
/** the pieces of a separated chocolate, by piece number */
export interface SepWork { total: string; before: Record<string, string>; height: Record<string, string>; wts: Record<number, string>; held: Record<number, string>; seeds: Record<number, Part>; cuts: Record<number, Part[]> }
export interface Work { kind: WorkKind; /** whole: 1 · seed: block, seed · slice: block, then each part */ parts: Part[]; sep: SepWork }
export interface SepCell { cell_no: number; before: number | null; seed: boolean }
export type Dest = 'polish' | 'lab';

const s = (v: number | null | undefined) => (v == null ? '' : String(v));
const num = (v: string | undefined) => (v && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
export const blankPart: Part = { weight: '', before: '', height: '', length: '', width: '' };
const has = (job: Pick<LaserJob, 'processes'>, p: string) => !!job.processes?.includes(p);
export const facing = (job: Pick<LaserJob, 'processes'>) => has(job, 'Same Ht Facing');

/** what can have happened to this piece, the most likely first (from the processes ticked at issue) */
export function workKinds(job: Pick<LaserJob, 'processes'>, i: Pick<LaserInput, 'piece_type' | 'has_seed'>): WorkKind[] {
  if (i.piece_type === 'chocolate') return has(job, 'Separate') || has(job, 'Seed Remove') ? ['separate', 'whole'] : ['whole', 'separate'];
  const all: WorkKind[] = ['whole', ...(i.has_seed === false ? [] : ['seed' as const]), 'slice'];
  const first: WorkKind = has(job, 'Seed Remove') && i.has_seed !== false ? 'seed' : has(job, 'Slice') ? 'slice' : 'whole';
  return [first, ...all.filter((k) => k !== first)];
}
export const KIND_TEXT: Record<WorkKind, string> = { whole: 'Same piece', separate: 'Separated', seed: 'Seed removed', slice: 'Sliced' };

export function startParts(kind: WorkKind, i: LaserInput, n = 2): Part[] {
  const size = { length: s(i.length), width: s(i.width) };
  if (kind === 'whole') return [{ ...blankPart, ...size, before: s(i.height) }];
  if (kind === 'seed') return [{ ...blankPart, ...size }, { ...blankPart, length: s(i.seed?.length ?? i.length), width: s(i.seed?.width ?? i.width), before: s(i.seed?.height), kind: 'seed' }];
  return Array.from({ length: n }, (_, k) => ({ ...blankPart, ...size, ...(k ? { kind: 'seed' as const } : {}) }));
}
export const emptySep: SepWork = { total: '', before: {}, height: {}, wts: {}, held: {}, seeds: {}, cuts: {} };
export const startWork = (job: Pick<LaserJob, 'processes'>, i: LaserInput): Work => { const kind = workKinds(job, i)[0]; return { kind, parts: startParts(kind, i), sep: emptySep }; };
export const partName = (w: Work, k: number, i: Pick<LaserInput, 'piece_no' | 'seed'>) => (k === 0 ? (w.kind === 'whole' || /^(B|FIN) ·/.test(i.piece_no) ? i.piece_no : `Block ${i.piece_no}`)
  : w.kind === 'seed' ? `Seed ${i.seed?.seed_no ?? ''}`.trim() : `Part ${k + 1} · new ${w.parts[k].kind === 'block' ? 'block' : 'seed'}`);

/** separated: ct is taken piece by piece only when something is cut off each one; else ONE total is enough (owner 23-12-2026) */
export const weighEach = (job: Pick<LaserJob, 'processes'>) => has(job, 'Slice') || has(job, 'Seed Remove');
export const beforeOf = (sep: SepWork, c: SepCell) => sep.before[c.cell_no] ?? s(c.before);
const going = (sep: SepWork, cells: SepCell[]) => cells.filter((c) => !sep.held[c.cell_no]);
const seedOf = (sep: SepWork, c: SepCell): Part => ({ ...blankPart, ...sep.seeds[c.cell_no] });
export const cutsOf = (sep: SepWork, n: number): Part[] => sep.cuts[n] ?? [blankPart];

/** a piece is in this lot once something was typed for it; a chocolate always goes on its own */
export const inLot = (i: Pick<LaserInput, 'piece_type'>, w: Work) => i.piece_type === 'chocolate' || w.parts.some((p) => p.weight || p.height);

export function workWeight(job: Pick<LaserJob, 'processes'>, w: Work, cells: SepCell[]): number | null {
  if (w.kind !== 'separate') { const t = w.parts.reduce((a, p) => a + (num(p.weight) ?? 0), 0); return t || null; }
  const go = going(w.sep, cells);
  if (!weighEach(job)) {
    const all = cells.length > 0 && cells.every((c) => num(w.sep.wts[c.cell_no]));
    return all ? cells.reduce((a, c) => a + num(w.sep.wts[c.cell_no])!, 0) : num(w.sep.total);
  }
  const t = cells.reduce((a, c) => a + (num(w.sep.wts[c.cell_no]) ?? 0), 0)
    + go.reduce((a, c) => a + (has(job, 'Slice') ? cutsOf(w.sep, c.cell_no).reduce((x, p) => x + (num(p.weight) ?? 0), 0) : 0) + (has(job, 'Seed Remove') && c.seed ? num(seedOf(w.sep, c).weight) ?? 0 : 0), 0);
  return t || null;
}

function partProblem(p: Pick<Part, 'weight' | 'before' | 'height'>, name: string, weigh: boolean, needBefore: boolean): string | null {
  if (weigh && !num(p.weight)) return `${name}: enter the ct.`;
  if (needBefore && !num(p.before)) return `${name}: enter the height before.`;
  if (!num(p.height)) return `${name}: enter the height after.`;
  if (num(p.before) && num(p.height)! > num(p.before)!) return `${name}: ${p.height} mm after is more than ${p.before} mm before. Measure again.`;
  return null;
}
/** the first thing still missing or wrong in one piece's work, or null */
export function workProblem(job: Pick<LaserJob, 'processes'>, i: LaserInput, w: Work, cells: SepCell[]): string | null {
  const face = facing(job), name = i.code ?? i.piece_no;
  if (w.kind !== 'separate') {
    for (let k = 0; k < w.parts.length; k++) { const e = partProblem(w.parts[k], partName(w, k, i), true, face || w.kind !== 'whole'); if (e) return e; }
  } else {
    if (!cells.length) return 'The pieces of this chocolate are not loaded yet.';
    if (!going(w.sep, cells).length) return 'Every piece is on hold: take at least one off hold.';
    for (const c of cells) {
      const n = c.cell_no;
      if (w.sep.held[n]) { if (!num(w.sep.wts[n])) return `Piece ${n} is on hold: weigh it on its own.`; continue; }
      const e = partProblem({ weight: w.sep.wts[n] ?? '', before: beforeOf(w.sep, c), height: w.sep.height[n] ?? '' }, `Piece ${n}`, weighEach(job), face); if (e) return e;
      if (has(job, 'Slice')) for (const [k, p] of cutsOf(w.sep, n).entries()) { const e2 = partProblem(p, `Piece ${n}, slice ${k + 1}`, true, true); if (e2) return e2; }
      if (has(job, 'Seed Remove') && c.seed) { const e2 = partProblem(seedOf(w.sep, c), `Seed of piece ${n}`, true, true); if (e2) return e2; }
    }
    if (!workWeight(job, w, cells)) return 'Enter the total ct of all pieces.';
    const known = cells.reduce((a, c) => a + (num(w.sep.wts[c.cell_no]) ?? 0), 0);
    if (!weighEach(job) && workWeight(job, w, cells)! < known - 0.00005) return `The total is less than the pieces weighed on their own (${known.toFixed(3)} ct).`;
  }
  const out = workWeight(job, w, cells);
  if (i.weight != null && out != null && out > Number(i.weight) + 0.00005) return `${name}: ${out.toFixed(3)} ct is more than was issued (${i.weight} ct).`;
  return null;
}

/** why this lot cannot go straight to polish, or null when it can. `faced`: the batch was faced in an earlier job */
export function whyNotPolish(job: Pick<LaserJob, 'processes'>, lot: { i: Pick<LaserInput, 'piece_type'>; w: Work; cells: SepCell[] }[], faced = false): string | null {
  if (lot.some(({ i, w }) => i.piece_type === 'chocolate' && w.kind === 'whole')) return 'A whole chocolate cannot be polished: separate it first, or send it to the Lab Office Vault.';
  if (facing(job) || faced) return null;   // both heights are asked for every piece
  const cut = (b: string | undefined, a: string | undefined) => !!num(b) && !!num(a) && num(a)! < num(b)!;
  const typed = lot.length > 0 && lot.every(({ w, cells }) => (w.kind === 'separate' ? going(w.sep, cells).every((c) => num(beforeOf(w.sep, c)) && num(w.sep.height[c.cell_no])) : w.parts.every((p) => num(p.before) && num(p.height))));
  if (!typed) return 'Enter the heights before and after first: only faced pieces can go to polish.';
  const ok = lot.every(({ w, cells }) => (w.kind === 'separate' ? going(w.sep, cells).every((c) => cut(beforeOf(w.sep, c), w.sep.height[c.cell_no])) : w.parts.every((p) => cut(p.before, p.height))));
  return ok ? null : 'Not faced: an unfaced piece cannot be polished. Send it to the Lab Office Vault.';
}

const part = (p: Part) => ({ weight: num(p.weight), before: num(p.before), height: num(p.height), length: num(p.length), width: num(p.width) });
/** one piece's work as the server takes it (see laser_send in 0157) */
export function workPayload(job: Pick<LaserJob, 'processes'>, i: LaserInput, w: Work, cells: SepCell[], ver: number): Record<string, unknown> {
  if (w.kind === 'whole') return { input_id: i.id, kind: 'whole', ...part(w.parts[0]) };
  if (w.kind === 'seed') return { input_id: i.id, kind: 'cut', mode: 'seed_removal', main: part(w.parts[0]), other: part(w.parts[1]) };
  if (w.kind === 'slice') return { input_id: i.id, kind: 'cut', mode: 'slice', main: part(w.parts[0]), slices: w.parts.slice(1).map((p) => ({ ...part(p), kind: p.kind ?? 'seed' })) };
  return { input_id: i.id, kind: 'separate', layout_version: ver, total_weight: workWeight(job, w, cells), rows: cells.map((c) => {
    const n = c.cell_no, wt = num(w.sep.wts[n]);
    if (w.sep.held[n]) return { cell_no: n, hold: true, reason: w.sep.held[n], weight: wt };
    return { cell_no: n, before: num(beforeOf(w.sep, c)), height: num(w.sep.height[n]), ...(wt ? { weight: wt } : {}),
      ...(has(job, 'Slice') ? { slices: cutsOf(w.sep, n).map(part) } : {}), ...(has(job, 'Seed Remove') && c.seed ? { seed: part(seedOf(w.sep, c)) } : {}) };
  }) };
}
/** sides that differ from the lot's own, by piece number */
export const sidesPayload = (side: Side, per: Record<number, Side>) => Object.fromEntries(Object.entries(per).filter(([, v]) => v !== side));

/** "3.10 → 2.50 mm" for one piece, "avg 3.10 → 2.50 mm" for several: what the receiver checks on the card */
export function heightText(items: { before?: number | null; after?: number | null }[]): string | null {
  const a = items.filter((x) => x.after != null); if (!a.length) return null;
  const avg = (v: number[]) => (v.reduce((x, y) => x + y, 0) / v.length).toFixed(2);
  const b = a.filter((x) => x.before != null);
  return `${a.length > 1 ? 'avg ' : ''}${b.length === a.length ? `${avg(b.map((x) => Number(x.before)))} → ` : ''}${avg(a.map((x) => Number(x.after)))} mm`;
}
