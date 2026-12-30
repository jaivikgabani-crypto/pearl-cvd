// The "What do you see?" chips (0202, owner 30-12-2026): rows the Admin / Owner manage (Admin → Observations). Pure: the list this phone holds
// now, with the chips the app was built with until it has read one (offline, first open, tests). Loading and saving: lib/useObsChips.ts.
import type { IssueKey } from './runInsight';

export type ChipGroup = 'pieces' | 'plasma' | 'machine';
export type ChipTone = 'ok' | 'amber' | 'red';
export type ObsChip = { key: string; grp: ChipGroup; label: string; tone: ChipTone; defect: IssueKey | null; sort_order: number; active: boolean; /** the newer version of this chip */ replaced_by: string | null };
export const GROUPS: { grp: ChipGroup; name: string }[] = [{ grp: 'pieces', name: 'Pieces' }, { grp: 'plasma', name: 'Plasma' }, { grp: 'machine', name: 'Machine' }];
export const TONES: { tone: ChipTone; name: string }[] = [{ tone: 'ok', name: 'Fine (green)' }, { tone: 'amber', name: 'Watch (amber)' }, { tone: 'red', name: 'Alert (red)' }];

const chip = (grp: ChipGroup, sort_order: number, key: string, label: string, tone: ChipTone = 'amber', defect: IssueKey | null = null): ObsChip => ({ key, grp, label, tone, defect, sort_order, active: true, replaced_by: null });
/** the same rows as the seed of 0202 */
export const DEFAULT_CHIPS: ObsChip[] = [
  chip('pieces', 10, 'pieces_ok', 'Clean', 'ok'), chip('pieces', 20, 'dots', 'Minor dots', 'amber', 'dots'), chip('pieces', 30, 'cloud', 'Cloudy', 'amber', 'cloud'), chip('pieces', 40, 'inclusion', 'Inclusion', 'amber', 'inclusion'),
  chip('pieces', 50, 'grit', 'Grit'), chip('pieces', 60, 'heat', 'Reddish / overheat', 'red', 'heat'), chip('pieces', 70, 'crack', 'Crack seen', 'red', 'crack'), chip('pieces', 80, 'move', 'Piece shifted', 'red', 'move'),
  chip('pieces', 90, 'uneven', 'Uneven growth'), chip('pieces', 100, 'poly', 'Edge poly', 'amber', 'poly'),
  chip('plasma', 10, 'plasma_ok', 'Stable', 'ok'), chip('plasma', 20, 'plasma_unstable', 'Unstable'), chip('plasma', 30, 'plasma_rp', 'High RP / arcing', 'red'), chip('plasma', 40, 'plasma_edge', 'Edge hot'), chip('plasma', 50, 'plasma_dim', 'Dim'),
  chip('machine', 10, 'gas_ok', 'Gas stable', 'ok'), chip('machine', 20, 'temp_up', 'Temp rising'), chip('machine', 30, 'power_down', 'Power stepped down'), chip('machine', 40, 'watch_vac', 'Vacuum / chiller watch'),
];

const at = (g: ChipGroup) => GROUPS.findIndex((x) => x.grp === g);
/** Pieces, Plasma, Machine; inside a group by the set order */
export const sortChips = (l: ObsChip[]) => [...l].sort((a, b) => at(a.grp) - at(b.grp) || a.sort_order - b.sort_order || a.label.localeCompare(b.label));

let list = DEFAULT_CHIPS; let byKey = new Map(list.map((c) => [c.key, c]));
/** every chip, switched off and replaced ones too: a saved reading is read with the chip it ticked */
export const allChips = () => list;
export const chipOf = (key: string) => byKey.get(key);
export const activeChips = () => list.filter((c) => c.active);
/** an empty answer never wipes the list: chips are not deleted, so none at all means "not read" */
export function setChips(rows: ObsChip[]): boolean {
  if (!rows.length) return false;
  const next = sortChips(rows); if (JSON.stringify(next) === JSON.stringify(list)) return false;
  list = next; byKey = new Map(list.map((c) => [c.key, c])); return true;
}

/** the words a tick is saved as, on their own: "Plasma dim", "Pieces clean", "Grit" (obs_is_okay() in 0202 builds the same) */
export function chipWords(c: ObsChip): string {
  if (c.grp === 'plasma' && !/plasma|RP/i.test(c.label)) return `Plasma ${c.label.toLowerCase()}`;
  return c.grp === 'pieces' && c.tone === 'ok' && !/piece/i.test(c.label) ? `Pieces ${c.label.toLowerCase()}` : c.label;
}
/** is this one word of a saved observation a "fine" tick? */
export const isFineWords = (t: string) => list.some((c) => c.tone === 'ok' && chipWords(c).toLowerCase() === t.trim().toLowerCase());
