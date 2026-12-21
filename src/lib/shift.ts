// Shift roster (0148, owner 21-12-2026): Day 08:00–20:00 and Night 20:00–08:00, factory time (Asia/Kolkata, UTC+5:30, no DST).
// people.shift = 'day' | 'night' | 'both' | 'off' (on leave); set by an Admin on Admin → People (person_set_shift, logged).
export type Shift = 'day' | 'night' | 'both' | 'off';
export const SHIFTS: Shift[] = ['day', 'night', 'both', 'off'];
export const SHIFT_LABEL: Record<Shift, string> = { day: 'Day', night: 'Night', both: 'Both', off: 'Off / leave' };
const IST_MS = 5.5 * 3_600_000;

/** the shift running now: Day 08:00–19:59 IST, else Night */
export function currentShift(now: Date | number = Date.now()): 'day' | 'night' {
  const h = new Date(+now + IST_MS).getUTCHours();
  return h >= 8 && h < 20 ? 'day' : 'night';
}
/** on the shift running now (no shift recorded = treated as both, as before 0148) */
export const onShift = (p: { shift?: Shift | null }, s: 'day' | 'night' = currentShift()) => { const x = p.shift ?? 'both'; return x === s || x === 'both'; };
export const onLeave = (p: { shift?: Shift | null }) => p.shift === 'off';
/** the current shift first, then the rest; on leave last; the original order kept inside each group */
export function byShift<T extends { shift?: Shift | null }>(list: T[], s: 'day' | 'night' = currentShift()): T[] {
  const rank = (p: T) => (onShift(p, s) ? 0 : onLeave(p) ? 2 : 1);
  return list.map((p, i) => [p, i] as const).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([p]) => p);
}
