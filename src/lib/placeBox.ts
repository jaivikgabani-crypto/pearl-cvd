// A lot into a vault box, or "keep it out", with the Admin's PIN (box.place, 0180).
import { act } from './floor';
import { madeGroups } from './newNumbers';
import { announce } from './saved';

export type PlaceLot = { type: 'chocolate' | 'packet' | 'block' | 'seed' | /** a lot just received back, all of it */ 'handover'; id: string };
type Placed = { placed: number; skipped: { no: string; why: string }[]; /** new packets of its loose pieces: their label is still to print */ made?: { id: string; no: string }[] };
/** `box`: null = keep it out to issue or batch now */
export async function placeLots(lots: PlaceLot[], box: { id: string; name: string } | null, admin: string, personId: string, /** why it leaves a box for no box (0190) */ reason?: string): Promise<Placed | null> {
  let r: Placed | null = null;
  await act('box.place', { lots, box_id: box?.id ?? null, signed_by: admin, ...(reason ? { reason } : {}) }, personId, undefined, null, { onResult: (x) => { r = x as typeof r; } });
  const a = r as Placed | null;
  announce({ level: 'big', title: box ? `${a?.placed ?? lots.length} lot${(a?.placed ?? lots.length) === 1 ? '' : 's'} in ${box.name}` : 'Kept out of the boxes', made: madeGroups(a), sub: a?.skipped?.length ? `${a.skipped.length} left out: ${a.skipped[0].why}` : 'Signed by the Admin', state: 'confirmed' });
  return a;
}
