// Who works here (0149). boot.people is only who may SIGN IN on this device (a Lab phone has no polish people), so a picker or a name
// lookup built on it came out empty. boot.staff is everyone active at the site: name, role and shift only, never a PIN or rights.
// boot.people stays for the two things that need a PIN on this phone: the sign-in list (PersonPicker) and signing (SignOff).
import type { Boot } from './session';

export type Staff = { id: string; name: string; role: string; owner?: boolean; shift?: import('./shift').Shift | null };
/** the site's staff; a phone that has not refreshed since 0149 still has only its own people */
export const staffOf = (boot: Boot | null | undefined): Staff[] => boot?.staff ?? boot?.people ?? [];
/** active staff who do this role's work (never the owner), A to Z; `also` = other roles allowed to stand in, listed after them */
export function staffFor(boot: Boot | null | undefined, roles: string[], also: string[] = []): Staff[] {
  const all = staffOf(boot).filter((p) => !p.owner); const by = (r: string[]) => all.filter((p) => r.includes(p.role)).sort((a, b) => a.name.localeCompare(b.name));
  return [...by(roles), ...by(also)];
}
/** the one person to pre-select: only when there is exactly one, else nobody (the user picks) */
export const onlyOne = (list: Staff[]) => (list.length === 1 ? list[0].id : '');
/** what a picker shows: the person picked if still on the list (a saved draft may name someone who left), else the only one there is */
export const pickedOr = (list: Staff[], id: string) => (list.some((p) => p.id === id) ? id : onlyOne(list));
export const staffName = (boot: Boot | null | undefined, id: string | null | undefined) => (id ? staffOf(boot).find((p) => p.id === id)?.name ?? null : null);
