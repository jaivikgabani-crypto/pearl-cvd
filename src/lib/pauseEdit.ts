// 0195 (owner 29-12-2026): an Admin corrects a Pause or Resume methane time before the Result. The same limits as the server (admin_pause_edit).
import { depositionHours, withMoved, type Cycle } from './floor';

type C = Pick<Cycle, 'start_at' | 'shutdown_at' | 'segments'>;
export type PauseKind = 'pause_at' | 'resume_at';
export interface Pause { seq: number; from: string; pausedAt: string; resumedAt: string | null }
/** every pause of the run: a methane segment ended by 'stop'; resumed = the next segment's start */
export const pausesOf = (c: Pick<Cycle, 'segments'>): Pause[] => (c.segments ?? []).flatMap((g, i, all) =>
  g.end_reason === 'stop' && g.end_at ? [{ seq: g.seq, from: g.start_at, pausedAt: g.end_at, resumedAt: all[i + 1]?.start_at ?? null }] : []);
export const hoursIfMoved = (c: C, seq: number, kind: PauseKind, iso: string, now: number): number => depositionHours(withMoved(c, seq, kind, iso), now) ?? 0;
/** why `iso` cannot be that time, in plain words; null = it can */
export function badPause(c: C, seq: number, kind: PauseKind, iso: string, now = Date.now()): string | null {
  const i = c.segments?.findIndex((g) => g.seq === seq) ?? -1;
  if (i < 0) return 'This pause is not on the run any more.';
  const seg = c.segments![i], next = c.segments![i + 1], at = Date.parse(iso);
  const shut = c.shutdown_at ? Date.parse(c.shutdown_at) : null;
  if (at > now) return 'The time cannot be in the future.';
  if (kind === 'pause_at') {
    if (at <= Date.parse(seg.start_at)) return i ? 'The pause must be after methane was resumed.' : 'The pause must be after the methane start.';
    if (next && at >= Date.parse(next.start_at)) return 'The pause must be before methane was resumed.';
  } else {
    if (!next) return 'Methane was not resumed after this pause.';
    if (at <= Date.parse(seg.end_at!)) return 'The resume must be after the pause.';
    if (next.end_at && at >= Date.parse(next.end_at)) return 'The resume must be before the next pause or the shut down.';
  }
  return shut !== null && at >= shut ? 'It must be before the shut down.' : null;
}
