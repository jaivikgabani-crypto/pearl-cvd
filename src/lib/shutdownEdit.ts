// 0189 (owner 28-12-2026): an Admin corrects a shut-down time before the Result. The same limits as the server (admin_override).
import { depositionHours, type Cycle } from './floor';

type C = Pick<Cycle, 'start_at' | 'shutdown_at' | 'segments'>;
/** active methane hours if the cycle had been shut down at `iso`: only the shut-down stretch moves, stops stay as they were */
export const hoursIfShutAt = (c: C, iso: string): number =>
  depositionHours({ ...c, shutdown_at: iso, segments: c.segments?.map((g) => (g.end_reason === 'shutdown' ? { ...g, end_at: iso } : g)) }) ?? 0;
/** why `iso` cannot be the shut-down time, in plain words; null = it can */
export function badShutdown(c: C, iso: string, now = Date.now()): string | null {
  const at = Date.parse(iso);
  if (at <= Date.parse(c.start_at)) return 'It must be after the methane start.';
  const resumed = (c.segments?.length ?? 0) > 1 ? Date.parse(c.segments![c.segments!.length - 1].start_at) : 0;
  if (at <= resumed) return 'It must be after the last Resume methane.';
  if (c.segments?.some((g) => g.end_reason === 'stop' && g.end_at && at <= Date.parse(g.end_at))) return 'It must be after the last pause.';
  if (at > now + 5 * 60_000) return 'The time cannot be in the future.';
  return null;
}
