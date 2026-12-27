// THE laser rules (owner 27-12-2026, PR #156): what each process does, what goes together, which heights are typed, what may go to polish. Every laser
// screen, the height table, the packets that come out and the polish gate read them here; no screen keeps its own list. In words: CLAUDE.md, "Laser".
//   Side DLC    whole chocolate → whole chocolate without DLC → Lab Office Vault
//   Separate    whole chocolate → rough blocks, one height each → Lab Office Vault (unfaced)
//   Facing      flattens → height before and after, always → may go to polish
//   Seed Remove block → block + its mother seed, a packet each, both heights of both
//   Slice       block → seeds, both heights of each
export const DLC = 'Side DLC', SEPARATE = 'Separate', FACING = 'Same Ht Facing', SEED_REMOVE = 'Seed Remove', SLICE = 'Slice';
/** what the laser can be asked to do, in the order it is done. The words are saved in the jobs and printed on the tag: never change them */
export const LASER_PROCESSES = [DLC, SEPARATE, SLICE, FACING, SEED_REMOVE];
export type Procs = readonly string[] | null | undefined;
export const doing = (p: Procs, x: string) => !!p?.includes(x);
export const inOrder = (p: readonly string[]) => [...LASER_PROCESSES.filter((x) => p.includes(x)), ...p.filter((x) => !LASER_PROCESSES.includes(x))];

// ── issue ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface Preset { id: string; name: string; of: 'chocolate' | 'block'; procs: string[] }
export const PRESETS: Preset[] = [
  { id: 'face', name: 'Side DLC + Separate + Facing', of: 'chocolate', procs: [DLC, SEPARATE, FACING] },
  { id: 'seed', name: 'Side DLC + Separate + Facing + Seed Remove', of: 'chocolate', procs: [DLC, SEPARATE, FACING, SEED_REMOVE] },
  { id: 'slice', name: 'Slicing + Facing', of: 'block', procs: [SLICE, FACING] },
];
export type PieceType = 'chocolate' | 'block' | 'seed';
/** what must be done with it: a chocolate that is sliced loses its side DLC and is separated first. `done`: work this lot had since its last cycle */
export function needed(p: readonly string[], types: readonly PieceType[], done: readonly string[] = []): string[] {
  return p.includes(SLICE) && types.includes('chocolate') ? [DLC, SEPARATE].filter((x) => x === SEPARATE || !done.includes(x)) : [];
}
/** the processes of the job: what was ticked and what goes with it */
export const withNeeded = (p: readonly string[], types: readonly PieceType[], done: readonly string[] = []) => inOrder([...new Set([...p, ...needed(p, types, done)])]);
/** the preset that is ticked now, if any */
export const presetOf = (p: readonly string[], types: readonly PieceType[], done: readonly string[] = []): string | null =>
  PRESETS.find((x) => { const a = withNeeded(x.procs, types, done); return a.length === p.length && a.every((y) => p.includes(y)); })?.id ?? null;
/** a preset for a chocolate is of no use when only loose pieces are picked, slicing not for seeds */
export const presetFits = (x: Preset, types: readonly PieceType[]) => !types.length || (x.of === 'chocolate' ? types.includes('chocolate') : types.some((t) => t !== 'seed'));

/** which targets a job has. `face`: the height after facing (of the slices when it is sliced), `seed`: what is to be left of the mother seed */
export const aimsFor = (p: Procs) => ({ face: doing(p, FACING) || doing(p, SLICE), seed: doing(p, SEED_REMOVE), slices: doing(p, SLICE) });
export interface AimedJob { processes?: Procs; target_um?: number | null; sr_target_um?: number | null; slices_per?: number | null }
/** the targets of a saved job. Before 0183 a job had one height: with Seed Remove and nothing else to aim at (or the same number twice) it is the seed's */
export function aimsOf(j: AimedJob): { face: number | null; seed: number | null; slices: number | null } {
  const on = aimsFor(j.processes), um = j.target_um ?? null, sr = j.sr_target_um ?? null;
  const seed = on.seed ? sr ?? (on.face ? null : um) : null;
  return { face: on.face && !(seed != null && um === seed && !on.slices) ? um : null, seed, slices: on.slices ? j.slices_per ?? null : null };
}
export const FACE_WORD = 'Required post-facing height', SEED_WORD = 'Target seed height', SLICES_WORD = 'Expected slices per block';

/** what facing is aimed at when the issuer types nothing: the average of the picked pieces, µm */
export function faceDefault(mm: readonly (number | null | undefined)[]): { um: number; low: number } | null {
  const h = mm.map(Number).filter((x) => x > 0); if (!h.length) return null;
  return { um: Math.round((h.reduce((a, x) => a + x, 0) / h.length) * 1000), low: Math.round(Math.min(...h) * 1000) };
}
/** the average is for facing the pieces themselves; slices are much thinner than their block, their height is always typed */
export const facesPieces = (p: Procs) => doing(p, FACING) && !doing(p, SLICE);
/** pieces that are lower than the target already: facing cannot bring them there */
export const tooLow = (mm: readonly (number | null | undefined)[], um: number | null) => (um ? mm.filter((x) => Number(x) > 0 && Math.round(Number(x) * 1000) < um).length : 0);

/** what stops an issue, or null */
export function issueProblem(p: readonly string[], types: readonly PieceType[], aim: { face: number | null; slices: number | null }): string | null {
  if (!p.length) return 'Choose the process: a group, or tick the work one by one.';
  if (types.includes('seed') && p.some((x) => x !== FACING)) return 'A seed can only be faced: take the seeds off this list, or choose only Same Ht Facing.';
  const on = aimsFor(p);
  if (on.slices && !aim.slices) return `${SLICES_WORD}: how many do you expect?`;
  if (on.face && !aim.face) return `${FACE_WORD}: enter it in µm.`;
  return null;
}

// ── the work at the laser ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** 'one' = a height; 'two' = before facing, after facing and what came off, both needed. A job without a list (before 05-12-2026) was for facing */
export const heightCols = (p: Procs): 'one' | 'two' => (p?.length && !doing(p, FACING) && !doing(p, SEED_REMOVE) && !doing(p, SLICE) ? 'one' : 'two');
export const PRE = 'Pre-facing', POST = 'Post-facing';
/** a chocolate that nothing takes apart comes back whole. 'ask' = Seed Remove or facing without Separate: the laser says what came back */
export const comesBack = (p: Procs): 'whole' | 'pieces' | 'ask' => (doing(p, SEPARATE) || doing(p, SLICE) ? 'pieces' : heightCols(p) === 'one' ? 'whole' : 'ask');

/** the heights of one piece that came out. `cut`: it is lower because slices were cut from it, which is no facing */
export interface FaceLine { b: number | null; a: number | null; cut?: boolean }
/** Faced: before and after are both there, and Facing was issued or height really came off. The server asks the same (laser_send_go, 0183) */
export const isFaced = (p: Procs, l: FaceLine) => !!l.b && !!l.a && l.a <= l.b && (doing(p, FACING) || (!l.cut && l.a < l.b));
export const UNFACED = 'Not faced: an unfaced piece cannot be polished. Send it to the Lab Office Vault.';
export const WHOLE_NO_POLISH = 'A whole chocolate cannot be polished: separate it first, or send it to the Lab Office Vault.';
/** why these cannot go to polish, or null. `before`: faced in an earlier job already */
export function polishStop(p: Procs, lines: readonly FaceLine[], before = false): string | null {
  if (!lines.length || before) return null;
  if (heightCols(p) === 'one') return UNFACED;
  if (lines.some((l) => !l.b || !l.a)) return 'Enter the heights before and after first: only faced pieces can go to polish.';
  return lines.every((l) => isFaced(p, l)) ? null : UNFACED;
}
/** Facing was part of it */
export const facedBy = (p: Procs) => doing(p, FACING);
/** the packets that come out: blocks and seeds never share one */
export function packetsOut(p: Procs, whole = comesBack(p) === 'whole'): ('chocolate' | 'blocks' | 'seeds')[] {
  if (whole) return ['chocolate']; return doing(p, SLICE) ? ['seeds'] : doing(p, SEED_REMOVE) ? ['blocks', 'seeds'] : ['blocks'];
}
