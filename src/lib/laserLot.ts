// The laser's height table (owner 27-12-2026, 0179): one lot = one chocolate, the pieces of it that are still here, or the loose blocks / seeds of a
// job. Every height is typed in µm; blocks and seeds are weighed together, each once. Saved as the work kind 'lot' of laser.send; the server
// (laser_lot) checks the same again, here the person is told at once.
import type { LaserInput, LaserJob } from './laser';
import { comesBack, DLC, doing, FACING, heightCols, polishStop, POST, PRE, SEED_REMOVE, SLICE } from './laserRules';
import type { Dest } from './laserSend';
import type { PhotoRef } from './photos';

export interface Slice { b?: string; a?: string; w?: string }
/** one line as typed: before / after in µm, its own ct (only when asked or wanted) */
export interface LotRow { b?: string; a?: string; w?: string; /** why it is held */ hold?: string; /** nothing was cut off this one */ uncut?: boolean; seed?: Slice; slices?: Slice[]; /** the main block remains */ remains?: boolean; /** a whole chocolate whose size changed, mm */ len?: string; wid?: string }
export type Kind = 'blocks' | 'seeds';
export interface LotForm { rows: Record<string, LotRow>; /** the pieces sent now; null = all */ some: string[] | null; total: { blocks?: string; seeds?: string }; photos: { blocks?: PhotoRef[]; seeds?: PhotoRef[] }; go: { blocks?: Dest; seeds?: Dest }; approver: string; /** a chocolate: it came back whole. undefined = as issued */ whole?: boolean }
export const emptyLot: LotForm = { rows: {}, some: null, total: {}, photos: {}, go: {}, approver: '' };
export interface LotPiece { key: string; /** how the server knows it */ ref: { cell_no: number } | { input_id: string }; /** Sr # */ sr: number; no: string | null; type: 'block' | 'seed'; /** height as known, mm */ before: number | null; /** its mother seed is still on */ seed: boolean; seedBefore?: number | null; /** a piece of a batch: may be held */ inBatch: boolean }
type Job = Pick<LaserJob, 'processes'> & { slices_per?: number | null };

/** below this a typed height is mm (4.5), above it µm (4500): no piece is 30 mm high, none is 30 µm */
export const MM_BELOW = 30;
/** "4.5" → 4500, "4500" → 4500; null = no height. `strict`: as typed, never turned into µm (polish: 3.24 is a mistake to point out) */
export function parseUm(t: string | null | undefined, strict = false): number | null { const v = Number((t ?? '').replace(',', '.')); if (!t?.trim() || !Number.isFinite(v) || v <= 0) return null; return strict ? v : Math.round(v < MM_BELOW ? v * 1000 : v); }
export const umText = (mm: number | null | undefined) => (mm == null || !(Number(mm) > 0) ? '' : String(Math.round(Number(mm) * 1000)));
/** what the box shows after it is left: always µm */
export const tidyUm = (t: string) => { const v = parseUm(t); return v == null ? t.trim() : String(v); };
const mm = (um: number | null) => (um == null ? null : um / 1000);
const ct = (t: string | undefined) => { const v = Number(t); return t && Number.isFinite(v) && v > 0 ? v : null; };
export const has = (job: Job, p: string) => doing(job.processes, p);
/** one height each: nothing is faced, cut off or sliced */
export const oneCol = (job: Job) => heightCols(job.processes) === 'one';

/** the pieces of a chocolate (cells) or of the inputs, in order */
export const lotOfCells = (cells: { cell_no: number; before: number | null; seed: boolean; no?: string | null }[]): LotPiece[] =>
  cells.map((c) => ({ key: `c${c.cell_no}`, ref: { cell_no: c.cell_no }, sr: c.cell_no, no: c.no ?? null, type: 'block', before: c.before, seed: c.seed, inBatch: true }));
/** `all`: every line of the job, so a piece keeps its Sr # when others are gone */
export const lotOfInputs = (list: LaserInput[], all: LaserInput[] = list): LotPiece[] => list.map((i) => ({ key: i.part_of && i.cell_no != null ? `c${i.cell_no}` : i.id, ref: { input_id: i.id }, sr: i.cell_no ?? all.filter((x) => x.piece_type !== 'chocolate' && !x.part_of).findIndex((x) => x.id === i.id) + 1, no: i.piece_no,
  type: (i.piece_type as string) === 'seed' ? 'seed' : 'block', before: i.height, seed: i.piece_type === 'block' && !!i.has_seed, seedBefore: i.seed?.height, inBatch: !!i.part_of }));
/** a chocolate that comes back whole is one line; only its facing counts */
export const wholeLot = (i: LaserInput): LotPiece[] => [{ key: 'whole', ref: { input_id: i.id }, sr: 1, no: i.piece_no, type: 'block', before: i.height, seed: false, inBatch: false }];
export const wholeJob = (job: Job): Job => ({ processes: [has(job, FACING) ? FACING : DLC] });
/** what the rules say; where they ask (facing or Seed Remove without Separate) the laser's answer, separated by itself only for Seed Remove */
export const isWhole = (job: Job, f: LotForm) => { const r = comesBack(job.processes); return r === 'ask' ? f.whole ?? !has(job, SEED_REMOVE) : r === 'whole'; };
/** where a lot is kept in the draft of its job. A chocolate whose numbers were moved starts afresh */
export const lotKey = (list: LaserInput[], ver = 0) => (list[0]?.piece_type === 'chocolate' ? `${list[0].id}:${ver}` : list[0]?.part_of ?? 'pieces');
/** the lots of a job: each chocolate, what is left of each separated one, and the loose pieces together */
export function lotsOf(pending: LaserInput[]): LaserInput[][] {
  const by = new Map<string, LaserInput[]>(); for (const i of pending) { const k = i.piece_type === 'chocolate' ? i.id : i.part_of ?? 'pieces'; by.set(k, [...(by.get(k) ?? []), i]); }
  return [...by].sort(([a], [b]) => Number(a === 'pieces') - Number(b === 'pieces')).map(([, l]) => [...l].sort((a, b) => (a.cell_no ?? 0) - (b.cell_no ?? 0)));
}

/** has a height been typed for this piece? (a height only filled in from the floor is not one) */
export const heightSaved = (r: LotRow | undefined) => !!r && [r, r.seed, ...(r.slices ?? [])].some((x) => !!(x?.b?.trim() || x?.a?.trim()));
export const rowOf = (f: LotForm, p: LotPiece): LotRow => f.rows[p.key] ?? {};
export const slicing = (job: Job, p: LotPiece, r: LotRow) => p.type === 'block' && has(job, SLICE) && !r.uncut;
export const seedOff = (job: Job, p: LotPiece, r: LotRow) => p.type === 'block' && p.seed && has(job, SEED_REMOVE) && !r.uncut;
/** the height before, known from the floor. Not where the seed comes off: the known height is with the seed, so it would look faced */
export const beforeText = (job: Job, p: LotPiece, r: LotRow) => r.b ?? (seedOff(job, p, r) && !slicing(job, p, r) ? '' : umText(p.before));
export const slicesOf = (job: Job, r: LotRow): Slice[] => r.slices ?? Array.from({ length: Math.max(1, job.slices_per ?? 1) }, () => ({}));
/** nothing of the block is left: it became seeds */
export const converted = (job: Job, p: LotPiece, r: LotRow) => slicing(job, p, r) && !r.remains;
export const nowIn = (f: LotForm, list: LotPiece[]) => (f.some ? list.filter((p) => f.some!.includes(p.key)) : list);

/** µm of the block used by its slices (each as cut, before facing) and by the block that stays */
export function kerf(job: Job, p: LotPiece, r: LotRow): { used: number; of: number | null; left: number | null } {
  const used = slicesOf(job, r).reduce((a, s) => a + Math.max(parseUm(s.b) ?? 0, parseUm(s.a) ?? 0), 0) + (r.remains ? parseUm(r.a) ?? 0 : 0); const of = parseUm(beforeText(job, p, r));
  return { used, of, left: of == null ? null : of - used };
}

interface Line { kind: Kind; b: number | null; a: number | null; w: number | null; /** one height is all it has */ one: boolean; /** lower because slices came off */ cut?: boolean; name: string }
/** every piece that comes out of the lot, as one line with its heights */
export function outLines(job: Job, f: LotForm, list: LotPiece[]): Line[] {
  const one = oneCol(job);
  return nowIn(f, list).flatMap((p) => { const r = rowOf(f, p); if (r.hold) return []; const n = pieceName(p); const out: Line[] = [];
    if (!converted(job, p, r)) out.push({ kind: p.type === 'seed' ? 'seeds' : 'blocks', b: one ? null : parseUm(beforeText(job, p, r)), a: parseUm(r.a), w: ct(r.w), one, cut: slicing(job, p, r), name: n });
    if (seedOff(job, p, r)) out.push({ kind: 'seeds', b: parseUm(r.seed?.b), a: parseUm(r.seed?.a), w: ct(r.seed?.w), one: false, name: `Seed of ${n.toLowerCase()}` });
    if (slicing(job, p, r)) slicesOf(job, r).forEach((s, k) => out.push({ kind: 'seeds', b: parseUm(s.b), a: parseUm(s.a), w: ct(s.w), one: false, name: `${n}, slice ${k + 1}` }));
    return out; });
}
export const pieceName = (p: LotPiece) => `${p.type === 'seed' ? 'Seed' : 'Piece'} ${p.sr}`;
export const heldOf = (f: LotForm, list: LotPiece[]) => nowIn(f, list).filter((p) => rowOf(f, p).hold);
/** ct of one kind: the pieces' own when each has one, else the total typed */
export function kindCt(lines: Line[], kind: Kind, f: LotForm): number | null { const l = lines.filter((x) => x.kind === kind); if (!l.length) return 0;
  return l.every((x) => x.w) ? l.reduce((a, x) => a + x.w!, 0) : ct(f.total[kind]); }
export function lotCt(job: Job, f: LotForm, list: LotPiece[]): number | null { const l = outLines(job, f, list); const b = kindCt(l, 'blocks', f), s = kindCt(l, 'seeds', f);
  return b == null || s == null ? null : b + s + heldOf(f, list).reduce((a, p) => a + (ct(rowOf(f, p).w) ?? 0), 0); }

/** a height that cannot be one, checked against the height it should be near (same limits as height_unit in 0179) */
export const unitMistake = (um: number | null, near?: number | null) => um != null && (um < 50 || um > 25_000 || (!!near && near > 0 && (um > near * 5 || um < near / 5)));

const WORD: Record<Kind, string> = { blocks: 'blocks', seeds: 'seeds' };
/** the first thing still missing or wrong, or null. `issued`: ct this lot may weigh */
export function lotProblem(job: Job, f: LotForm, list: LotPiece[], issued?: number | null): string | null {
  const now = nowIn(f, list); if (!now.length) return 'Choose the pieces that go now.';
  const lines = outLines(job, f, list); if (!lines.length) return 'Every piece is on hold: take at least one off hold.';
  for (const p of now) { const r = rowOf(f, p), n = pieceName(p); const b = oneCol(job) ? null : parseUm(beforeText(job, p, r));
    if (r.hold) { if (!ct(r.w)) return `${n} is on hold: weigh it on its own.`; continue; }
    if (unitMistake(b, (p.before ?? 0) * 1000)) return `${n}: ${b} µm before cannot be right. Check the unit.`;
    if (slicing(job, p, r) && !b) return `${n}: enter the height before slicing.`;
    if (!converted(job, p, r) && unitMistake(parseUm(r.a), b ?? (p.before ?? 0) * 1000)) return `${n}: ${parseUm(r.a)} µm${b ? ' after' : ''} cannot be right. Check the unit.`; }
  for (const l of lines) {
    if (!l.b && !l.one) return `${l.name}: enter the ${PRE.toLowerCase()} height.`;
    if (!l.a) return `${l.name}: enter ${l.one ? 'its' : `the ${POST.toLowerCase()}`} height.`;
    if (unitMistake(l.a) || unitMistake(l.b)) return `${l.name}: ${unitMistake(l.a) ? l.a : l.b} µm cannot be right. Check the unit.`;
    if (l.b && l.a > l.b) return `${l.name}: ${l.a} µm after is more than ${l.b} µm before. Measure again.`; }
  for (const p of now) { const r = rowOf(f, p); if (r.hold || !slicing(job, p, r)) continue; const k = kerf(job, p, r);
    if (k.of != null && k.used > k.of) return `${pieceName(p)}: ${k.used} µm of slices${r.remains ? ' and block' : ''} do not fit in a block of ${k.of} µm.`; }
  for (const kind of ['blocks', 'seeds'] as const) { const l = lines.filter((x) => x.kind === kind); if (!l.length) continue; const t = kindCt(lines, kind, f); if (!t) return `Weigh all ${WORD[kind]} together: enter their total ct.`;
    const own = l.reduce((a, x) => a + (x.w ?? 0), 0); if (l.some((x) => !x.w) && t <= own) return `The total of the ${WORD[kind]} is not more than the ones weighed on their own (${own.toFixed(3)} ct).`; }
  const out = lotCt(job, f, list); if (issued != null && out != null && out > Number(issued) + 0.00005) return `${out.toFixed(3)} ct is more than was issued (${Number(issued).toFixed(3)} ct).`;
  return null;
}
/** why these cannot go to polish, or null. `faced`: the batch was faced in an earlier job */
export function notFaced(job: Job, f: LotForm, list: LotPiece[], kind: Kind, faced = false): string | null {
  return polishStop(job.processes, outLines(job, f, list).filter((x) => x.kind === kind), faced && kind === 'blocks');
}

const own = (w: string | undefined) => (ct(w) ? { weight: ct(w) } : {});
const slice = (s: Slice) => ({ before: mm(parseUm(s.b)), height: mm(parseUm(s.a)), ...own(s.w) });
export const wholePayload = (job: Job, f: LotForm, i: LaserInput) => { const r = f.rows.whole ?? {}; const size = (t: string | undefined, was: number | null) => ct(t) ?? was;
  return { kind: 'whole', input_id: i.id, weight: ct(f.total.blocks), before: oneCol(wholeJob(job)) ? null : mm(parseUm(r.b ?? umText(i.height))), height: mm(parseUm(r.a)), length: size(r.len, i.length), width: size(r.wid, i.width) }; };
/** the work as laser_lot takes it (mm) */
export function lotPayload(job: Job, f: LotForm, list: LotPiece[], choc: { id: string; ver: number } | null): Record<string, unknown> {
  const lines = outLines(job, f, list);
  return { kind: 'lot', ...(choc ? { input_id: choc.id, layout_version: choc.ver } : {}), blocks_total: lines.some((l) => l.kind === 'blocks') ? kindCt(lines, 'blocks', f) : null, seeds_total: lines.some((l) => l.kind === 'seeds') ? kindCt(lines, 'seeds', f) : null,
    rows: nowIn(f, list).map((p) => { const r = rowOf(f, p); const before = oneCol(job) ? null : mm(parseUm(beforeText(job, p, r)));
      if (r.hold) return { ...p.ref, before, hold: true, reason: r.hold, weight: ct(r.w) };
      return { ...p.ref, before, ...(converted(job, p, r) ? {} : { height: mm(parseUm(r.a)), ...own(r.w) }), ...(r.uncut ? { uncut: true } : {}),
        ...(seedOff(job, p, r) ? { seed: slice(r.seed ?? {}) } : {}), ...(slicing(job, p, r) ? { slices: slicesOf(job, r).map((s) => slice(s)), main_remains: !!r.remains } : {}) }; }) };
}
/** what stays open after a part was sent: the typed heights of the rest, everything of the sent part blank */
export const restForm = (f: LotForm, sent: string[]): LotForm => ({ ...emptyLot, approver: f.approver, go: f.go, rows: Object.fromEntries(Object.entries(f.rows).filter(([k]) => !sent.includes(k))) });
