// Receive at the laser (22-12-2026, 0150): ONE main way in per piece, from what it is and what it was issued for; every other way that can
// really happen sits behind one quiet link. Before, a block issued for Slice showed two cards that looked alike (Quick receive + cut).
import type { LaserInput, LaserJob } from './laser';

/** cut = slices / seed off, one block at a time · separate = a chocolate's pieces become blocks · quick = count + ct + group photo ·
 *  table = ct and size per piece, one PIN · ask = no process was recorded: the person says what came back */
export type RecvWay = 'cut' | 'separate' | 'quick' | 'table' | 'ask';
export interface RecvPlan { main: RecvWay; /** the exception, behind a quiet link */ other: RecvWay | null }

/** `alike` = how many pending pieces of the lot go the same way (several faced blocks are quicker in one table) */
export function receivePlan(job: Pick<LaserJob, 'processes'>, piece: Pick<LaserInput, 'piece_type'>, alike = 1): RecvPlan {
  const procs = job.processes ?? [];
  if (!procs.length) return { main: 'ask', other: null };
  if (piece.piece_type === 'chocolate') return procs.includes('Separate') ? { main: 'separate', other: 'table' } : { main: 'quick', other: 'separate' };
  if (piece.piece_type === 'block' && (procs.includes('Slice') || procs.includes('Seed Remove'))) return { main: 'cut', other: 'table' };   // the server refuses quick here (0150)
  return alike > 1 ? { main: 'table', other: 'quick' } : { main: 'quick', other: 'table' };
}
/** the ways a person can pick when no process was recorded */
export const askWays = (piece: Pick<LaserInput, 'piece_type'>): (keyof typeof ASK_TEXT)[] => (piece.piece_type === 'chocolate' ? ['separate', 'quick'] : ['quick', 'cut']);

/** the lot's pieces grouped by their main way, in the order they are shown */
export function receiveGroups(job: Pick<LaserJob, 'processes'>, pending: LaserInput[]): { main: RecvWay; other: RecvWay | null; pieces: LaserInput[] }[] {
  const out = new Map<string, { main: RecvWay; other: RecvWay | null; pieces: LaserInput[] }>();
  const alike = pending.filter((p) => ['quick', 'table'].includes(receivePlan(job, p).main) && p.piece_type !== 'chocolate').length;
  for (const p of pending) {
    const plan = receivePlan(job, p, alike); const k = `${p.piece_type}|${plan.main}`;
    const g = out.get(k) ?? { ...plan, pieces: [] }; g.pieces.push(p); out.set(k, g);
  }
  return [...out.values()];
}

/** the words on a big card, by what was asked for */
export function wayText(way: RecvWay, job: Pick<LaserJob, 'processes'>, piece: Pick<LaserInput, 'piece_type' | 'has_seed'>): { title: string; hint: string } {
  const p = job.processes ?? []; const seedOff = p.includes('Seed Remove') && piece.has_seed !== false;
  switch (way) {
    case 'cut': return seedOff && p.includes('Slice') ? { title: 'Enter slices / removed seed', hint: 'Weigh the block and each piece cut from it' }
      : seedOff ? { title: 'Enter removed seed', hint: 'Weigh the block and its seed' }
      : { title: 'Enter slices', hint: 'Weigh the block and each slice · slices become new seeds' };
    case 'separate': return { title: 'Enter separated pieces', hint: 'Height and ct per piece · each seed becomes a new block' };
    case 'quick': return { title: 'Receive', hint: 'Count + total ct + one group photo' };
    case 'table': return { title: 'Enter ct and size', hint: 'Per piece, one PIN' };
    case 'ask': return { title: 'Receive', hint: 'No process was noted at issue: say what came back' };
  }
}
/** the answers to "What came back?" */
export const ASK_TEXT: Record<Exclude<RecvWay, 'ask' | 'table'>, string> = { separate: 'Separated into pieces', quick: 'The same piece (faced, side DLC)', cut: 'Cut into slices, or seed removed' };
/** the quiet link to the exception */
export function otherText(main: RecvWay, other: RecvWay): string {
  if (main === 'cut') return 'Not cut? Came back as it was';
  if (main === 'separate') return 'Not separated? Came back whole';
  if (other === 'separate') return 'Came back separated into pieces?';
  return other === 'quick' ? 'Only count and total ct?' : 'Enter ct and size per piece?';
}
