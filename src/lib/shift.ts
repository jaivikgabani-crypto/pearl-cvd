// Shift roster (0148, owner 21-12-2026): Day 08:00–20:00 and Night 20:00–08:00, factory time (Asia/Kolkata, UTC+5:30, no DST).
// people.shift = 'day' | 'night' | 'both' | 'off' (on leave); set by the Owner on Admin → People (person_set_shift, logged; 0213; an Admin only while there is no Owner).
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
export const SHIFT_HOURS: Record<'day' | 'night', string> = { day: '08:00–20:00', night: '20:00–08:00' };

/** "Who are you?" on a shared phone (floor 21-12-2026): only the people on the shift running now (both included, leave and the other
 *  shift left out). A search looks through everyone the device allows; "Show all staff" covers swaps and early arrivals; when nobody is on
 *  the roster for this shift the whole list shows by itself, so nobody is ever locked out. */
export function pickerPeople<T extends { name: string; shift?: Shift | null }>(people: T[], s: 'day' | 'night', o: { q?: string; showAll?: boolean } = {}) {
  const q = (o.q ?? '').trim().toLowerCase();
  const mine = people.filter((p) => onShift(p, s));
  const fallback = mine.length === 0 && people.length > 0;
  const all = !!o.showAll || fallback || !!q;
  const list = (all ? byShift(people, s) : mine).filter((p) => !q || p.name.toLowerCase().includes(q));
  return { list, fallback, hidden: people.length - mine.length, all };
}
