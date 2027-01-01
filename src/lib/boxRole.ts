// The five vault boxes (owner 27-12-2026, 0180): what a box is for is its role, never its number. Names: Admin may change them, these are the standard ones.
export type BoxRole = 'hold_laser' | 'laser' | 'reject' | 'ok' | 'loading';
export const ROLE_NAME: Record<BoxRole, string> = { hold_laser: 'Hold for Laser', laser: 'Laser Box', reject: 'Rejection Box', ok: 'OK Box', loading: 'Loading Box' };
export const ROLE_RULE: Record<BoxRole, string> = {
  hold_laser: 'Chocolates whose cycle ended, and reserve stock, waiting for the laser', laser: 'Goes to the laser first: lots put ready ahead of time, and recalled laser issues',
  reject: 'Rejected held pieces: separated blocks and seeds only', ok: 'OK and polished held pieces: separated blocks and seeds only', loading: 'Separated blocks and seeds ready to load in a machine; facing or polish not needed' };
/** one calm colour per role (owner 28-12-2026): the strip on a card, the tinted icon and the pill. The same on every screen, both themes. */
export const ROLE_COLOR: Record<BoxRole, { strip: string; tint: string; /** its share in a bar */ bar: string }> = {
  hold_laser: { strip: 'border-l-4 !border-l-blue-500', tint: 'bg-blue-500/15 text-blue-700', bar: 'bg-blue-500' },
  laser: { strip: 'border-l-4 !border-l-amber-500', tint: 'bg-amber-500/15 text-amber-700', bar: 'bg-amber-500' },
  ok: { strip: 'border-l-4 !border-l-emerald-500', tint: 'bg-emerald-500/15 text-emerald-700', bar: 'bg-emerald-500' },
  reject: { strip: 'border-l-4 !border-l-rose-500', tint: 'bg-rose-500/15 text-rose-700', bar: 'bg-rose-500' },
  loading: { strip: 'border-l-4 !border-l-violet-500', tint: 'bg-violet-500/15 text-violet-700', bar: 'bg-violet-500' } };
/** what a block or seed is, for the box rules (0190 box_piece_state, rules 0207) */
export type PieceState = 'reject' | 'ok' | 'held' | 'needs_laser' | 'rough' | 'ready' | 'new';
const TAKES: Record<BoxRole, PieceState[]> = { hold_laser: ['needs_laser', 'rough', 'ready', 'new'], laser: ['needs_laser', 'rough', 'new'], ok: ['ok', 'rough', 'ready', 'new'], reject: ['reject'], loading: ['ok', 'needs_laser', 'rough', 'ready', 'new'] };
/** may this lot go into that box? The server says no in any case (0190); this only hides the choice. `states`: of the pieces in the lot */
export const mayHold = (b: { role?: BoxRole | null } | null | undefined, lot: { chocolate?: boolean; states?: (PieceState | null | undefined)[] }) => {
  const r = b?.role; if (!r) return true;
  if (lot.chocolate) return !piecesOnly(b);
  return (lot.states ?? []).every((s) => !s || TAKES[r].includes(s));
};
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
