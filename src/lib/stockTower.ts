// The strip on top of /stock and its one-tap views (0172, owner 24-12-2026): every number is the length of the list it opens.
export type PieceTab = 'seed' | 'block' | 'chocolate';
export type Tile = 'ok' | 'machines' | 'hold' | 'away' | 'final';
export type View = 'polish7' | 'old60' | 'held14' | 'nospec' | 'stuck';
export interface Tower { tiles: Partial<Record<Tile, Partial<Record<PieceTab, { n: number; ct: number }>>>> | null; views: Partial<Record<View, Partial<Record<PieceTab, number>>>>; laser: number; polish: number; running: number; machines: number; at: string }
export const TILES: [Tile, string, string][] = [['ok', 'Free stock (in lab)', 'stock'], ['machines', 'On machines', 'machines'], ['hold', 'On hold', 'hold'], ['away', 'Laser & polish', 'laser'], ['final', 'Final', 'final']];
export const VIEWS: [View, string][] = [['polish7', 'Back from polish, 7 days'], ['old60', 'Idle over 60 days'], ['held14', 'Held over 14 days'], ['nospec', 'No weight or height'], ['stuck', 'Stuck']];
const TABS: PieceTab[] = ['seed', 'block', 'chocolate'];

/** the list a tile opens on a tab: the status filter and the view (null = there is no such list, e.g. a chocolate is never on hold) */
export function listOf(tile: Tile, tab: PieceTab): { status: string; view: string } | null {
  const ch = tab === 'chocolate';
  if (tile === 'ok') return { status: 'available', view: '' }; if (tile === 'machines') return { status: ch ? 'in_machine' : 'in_batch', view: '' };
  if (tile === 'hold') return ch ? null : { status: 'on_hold', view: '' }; if (tile === 'final') return { status: ch ? 'completed' : 'finished', view: '' };
  return { status: 'all', view: 'away' };
}
export const tileOf = (tab: PieceTab, status: string, view: string): Tile | null => TILES.map(([t]) => t).find((t) => { const l = listOf(t, tab); return !!l && l.status === status && l.view === view; }) ?? null;
/** pieces (seeds + blocks), chocolates and carats of a tile */
export function tileSum(t: Tower | null, tile: Tile) {
  const x = t?.tiles?.[tile]; const ct = TABS.reduce((s, k) => s + Number(x?.[k]?.ct ?? 0), 0);
  return { pcs: (x?.seed?.n ?? 0) + (x?.block?.n ?? 0), ch: x?.chocolate?.n ?? 0, ct };
}
export const tabCount = (t: Tower | null, tile: Tile, tab: PieceTab) => t?.tiles?.[tile]?.[tab]?.n ?? 0;
export const viewCount = (t: Tower | null, v: View, tab: PieceTab) => t?.views?.[v]?.[tab] ?? 0;
export const viewTotal = (t: Tower | null, v: View) => TABS.reduce((s, k) => s + viewCount(t, v, k), 0);
/** stay on the tab when it has some; otherwise the tab with the most */
export const bestTab = (tab: PieceTab, count: (k: PieceTab) => number): PieceTab => (count(tab) > 0 ? tab : TABS.reduce((a, k) => (count(k) > count(a) ? k : a), tab));

export interface MolyRow { id: string; moly_no: string; kind: string | null; diameter: number | null; thickness: number | null; button: string | null; code: string | null; status: string; why: string | null; /** marked in use, but no waiting or growing batch has it */ free: boolean;
  batch_id: string | null; batch_no: string | null; machine: string | null; run: string | null; growing: boolean | null; cycles: number; hours: number | null; last_at: string | null; last_machine: string | null }
export type MolyState = 'free' | 'batch' | 'marked' | 'out';
export const MOLY_STATES: [MolyState, string][] = [['free', 'Free'], ['batch', 'On a batch'], ['marked', 'Marked in use'], ['out', 'Out of use']];
export const molyState = (m: Pick<MolyRow, 'status' | 'free'>): MolyState => (m.status === 'available' ? 'free' : m.status !== 'in_use' ? 'out' : m.free ? 'marked' : 'batch');
/** by Ø, largest first; the most used moly on top, so a worn one is seen first */
export function molyGroups(rows: MolyRow[], diam: (m: MolyRow) => number | null) {
  const by = new Map<number, MolyRow[]>(); for (const m of rows) { const d = diam(m) ?? 0; by.set(d, [...(by.get(d) ?? []), m]); }
  return [...by].sort((a, b) => b[0] - a[0]).map(([d, list]) => ({ d, list: [...list].sort((a, b) => b.cycles - a.cycles || a.moly_no.localeCompare(b.moly_no, 'en', { numeric: true })), n: (s: MolyState) => list.filter((m) => molyState(m) === s).length }));
}
/** "134/217": free molies of all that can still be used (scrapped ones are gone) */
export const molyCount = (by: Record<string, number>) => `${by.available ?? 0}/${Object.entries(by).reduce((a, [k, n]) => a + (k === 'scrapped' ? 0 : n), 0)}`;
