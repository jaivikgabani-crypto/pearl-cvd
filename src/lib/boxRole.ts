// The five vault boxes (owner 27-12-2026, 0180): what a box is for is its role, never its number. Names: Admin may change them, these are the standard ones.
export type BoxRole = 'hold_laser' | 'laser' | 'reject' | 'ok' | 'loading';
export const ROLE_NAME: Record<BoxRole, string> = { hold_laser: 'Hold for Laser', laser: 'Laser Box', reject: 'Rejection Box', ok: 'OK Box', loading: 'Loading Box' };
export const ROLE_RULE: Record<BoxRole, string> = {
  hold_laser: 'Chocolates whose cycle ended, and reserve stock, waiting for the laser', laser: 'Goes to the laser first: lots put ready ahead of time, and recalled laser issues',
  reject: 'Rejected held pieces: separated blocks and seeds only', ok: 'OK and polished held pieces: separated blocks and seeds only', loading: 'Polished blocks and seeds, ready to load in a machine' };
type B = { box_no: string; name?: string | null; role?: BoxRole | null };
/** the name a person reads first; a box without one is its number */
export const boxTitle = (b: B) => b.name?.trim() || (b.role ? ROLE_NAME[b.role] : b.box_no);
/** Rejection, OK and Loading take separated blocks and seeds only, never a whole chocolate */
export const piecesOnly = (b: { role?: BoxRole | null } | null | undefined) => b?.role === 'reject' || b?.role === 'ok' || b?.role === 'loading';
// what the server said about each box, by its number: a list that carries only BOX-1 (a piece's place, the laser list) says its name too
const known = new Map<string, B>();
export const rememberBoxes = (list: (B & { purpose?: string })[] | null | undefined) => { for (const b of list ?? []) if (b.purpose !== 'packet') known.set(b.box_no, { box_no: b.box_no, name: b.name ?? known.get(b.box_no)?.name, role: b.role ?? null }); };
export const knownBox = (no: string): B => known.get(no) ?? { box_no: no };
export const roleOf = (no: string | null | undefined) => (no ? known.get(no)?.role ?? null : null);
/** the order on every list: as the lots move through the lab */
const ORDER: (BoxRole | null | undefined)[] = ['hold_laser', 'laser', 'ok', 'reject', 'loading'];
export const byRole = (a: B, b: B) => (ORDER.indexOf(a.role) + 9) % 9 - (ORDER.indexOf(b.role) + 9) % 9 || a.box_no.localeCompare(b.box_no, undefined, { numeric: true });
